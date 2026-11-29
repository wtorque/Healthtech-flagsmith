import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard, Users, Calendar, Stethoscope, CreditCard, Pill, FlaskConical, BedDouble, BarChart3,
  MessageSquare, FileText, History, Sparkles, ShieldCheck, ClipboardList, PackageCheck, FlaskRound,
  Settings, House, HeartPulse, CalendarClock, UserPlus, CalendarPlus, Upload,
} from "lucide-react";

/**
 * Single source of truth for navigation (docs/ui-architecture.md §7, §16.4).
 * Desktop sidebar sections and the mobile tab bar are both derived from here so they
 * cannot drift. This only decides what is SHOWN — the backend authorises every request.
 */

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Extra path prefixes that should mark this item active (e.g. a "Care" tab covering two pages). */
  matches?: string[];
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export interface Navigation {
  sections: NavSection[];
  /** Up to 4 primary tabs for compact screens; everything else goes under "More". */
  tabs: NavItem[];
  /** Items reachable from the "More" sheet on compact screens. */
  more: NavItem[];
  /** Footer links (settings, help). */
  footer: NavItem[];
  /** Task shortcuts shown first in quick find (carried over from the old navbar). */
  actions: NavItem[];
  /** Routes that exist but are not shown (e.g. flag-gated); needed for correct active states. */
  hiddenHrefs: string[];
}

export interface NavFlags {
  aiAssistant: boolean;
  /** Flagsmith `legacy_static_modules`. Undefined = show them (tests and older callers). */
  legacy?: boolean;
}

/** Old staff modules that still show sample data; hidden unless `legacy_static_modules` is ON. */
export const LEGACY_HREFS = ["/doctors", "/reports"];
export const isLegacyPath = (pathname: string) => LEGACY_HREFS.some((h) => pathname === h || pathname.startsWith(h + "/"));

const I = {
  dashboard: { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  patients: { href: "/patients", label: "Patients", icon: Users },
  appointments: { href: "/appointments", label: "Appointments", icon: Calendar },
  doctors: { href: "/doctors", label: "Doctors & Staff", icon: Stethoscope },
  rooms: { href: "/rooms", label: "Rooms & Beds", icon: BedDouble },
  billing: { href: "/billing", label: "Billing", icon: CreditCard },
  pharmacy: { href: "/pharmacy", label: "Pharmacy", icon: Pill },
  pharmacyOrders: { href: "/pharmacy/orders", label: "Prescription Orders", icon: PackageCheck },
  lab: { href: "/lab", label: "Laboratory", icon: FlaskConical },
  chat: { href: "/chat", label: "Messages", icon: MessageSquare },
  reports: { href: "/reports", label: "Reports", icon: BarChart3 },
  experiments: { href: "/experiments", label: "Experiments", icon: FlaskRound },
  workspace: { href: "/workspace", label: "My Workspace", icon: ClipboardList },
  inpatients: { href: "/inpatients", label: "My Inpatients", icon: BedDouble },
  settings: { href: "/settings", label: "Settings", icon: Settings },
} satisfies Record<string, NavItem>;

function staffNavigation(role: string, flags: NavFlags): Navigation {
  const nav = staffNavigationAll(role);
  if (flags.legacy !== false) return nav;
  const keep = (i: NavItem) => !LEGACY_HREFS.includes(i.href);
  return {
    ...nav,
    sections: nav.sections.map((s) => ({ ...s, items: s.items.filter(keep) })).filter((s) => s.items.length > 0),
    tabs: nav.tabs.filter(keep),
    more: nav.more.filter(keep),
    hiddenHrefs: [...nav.hiddenHrefs, ...LEGACY_HREFS],
  };
}

function staffNavigationAll(role: string): Navigation {
  // Bed management belongs to the admissions desk and nursing; doctors only see their own inpatients.
  const canManageBeds = ["ADMIN", "RECEPTIONIST", "NURSE"].includes(role);
  // Mirrors the backend: appointments are clinical (desk, nursing, doctors); billing is the desk only.
  const canSeeAppointments = ["ADMIN", "RECEPTIONIST", "NURSE", "DOCTOR"].includes(role);
  const canBill = ["ADMIN", "RECEPTIONIST"].includes(role);
  const clinical: NavItem[] = [I.patients, ...(canSeeAppointments ? [I.appointments] : []), I.doctors, ...(canManageBeds ? [I.rooms] : [])];
  const canSeeLab = ["ADMIN", "LAB_TECH", "NURSE"].includes(role);
  const operations: NavItem[] = [...(canBill ? [I.billing] : []), I.pharmacy, ...(canSeeLab ? [I.lab] : []), I.chat];
  if (role === "PHARMACIST" || role === "ADMIN") operations.splice(operations.indexOf(I.pharmacy) + 1, 0, I.pharmacyOrders);
  const analytics: NavItem[] = [I.reports, ...(role === "ADMIN" ? [I.experiments] : [])];
  const overview: NavItem[] = role === "DOCTOR" ? [I.workspace, I.inpatients, I.dashboard] : [I.dashboard];

  const sections: NavSection[] = [
    { label: "Overview", items: overview },
    { label: "Clinical", items: clinical },
    { label: "Operations", items: operations },
    { label: "Analytics", items: analytics },
  ];

  const primaryByRole: Record<string, NavItem[]> = {
    DOCTOR: [I.workspace, I.inpatients, I.patients, I.chat],
    RECEPTIONIST: [I.rooms, I.patients, I.dashboard, I.chat],
    NURSE: [I.rooms, I.patients, I.lab, I.chat],
    LAB_TECH: [I.lab, I.patients, I.dashboard, I.chat],
    PHARMACIST: [I.pharmacyOrders, I.pharmacy, I.dashboard, I.chat],
    ADMIN: [I.dashboard, I.patients, I.experiments, I.appointments],
  };
  const tabs = primaryByRole[role] ?? [I.dashboard, I.patients, I.appointments, I.rooms];
  const actions: NavItem[] = [
    ...(["ADMIN", "RECEPTIONIST", "DOCTOR", "NURSE"].includes(role) ? [{ href: "/patients/new", label: "Add new patient", icon: UserPlus }] : []),
    ...(["ADMIN", "RECEPTIONIST", "DOCTOR"].includes(role) ? [{ href: "/appointments/new", label: "Schedule appointment", icon: CalendarPlus }] : []),
  ];
  return finish(sections, tabs, [I.settings], actions);
}

function patientNavigation(flags: NavFlags): Navigation {
  const home: NavItem = { href: "/portal", label: "Home", icon: House };
  const reports: NavItem = { href: "/portal/reports", label: "Reports", icon: FileText };
  const care: NavItem = { href: "/portal/appointments", label: "Care", icon: CalendarClock, matches: ["/portal/diagnostics"] };
  const appointments: NavItem = { href: "/portal/appointments", label: "Appointments", icon: Calendar };
  const diagnostics: NavItem = { href: "/portal/diagnostics", label: "Diagnostics", icon: FlaskConical };
  const medicines: NavItem = { href: "/portal/prescriptions", label: "Medicines", icon: Pill };
  const history: NavItem = { href: "/portal/history", label: "Health History", icon: History };
  const assistant: NavItem = { href: "/portal/assistant", label: "AI Assistant", icon: Sparkles };
  const privacy: NavItem = { href: "/portal/privacy", label: "Privacy & Settings", icon: ShieldCheck };

  const sections: NavSection[] = [
    { label: "My Health", items: [home, reports, appointments, diagnostics, medicines, history] },
    { label: "Support", items: [...(flags.aiAssistant ? [assistant] : []), privacy] },
  ];
  const actions: NavItem[] = [
    { href: "/portal/appointments", label: "Request a consultation", icon: CalendarPlus },
    { href: "/portal/reports", label: "Upload a previous report", icon: Upload },
  ];
  const nav = finish(sections, [home, reports, care, medicines], [], actions);
  if (!flags.aiAssistant) nav.hiddenHrefs.push(assistant.href);
  // "Care" covers appointments + diagnostics, so those don't need to repeat under More.
  nav.more = nav.more.filter((i) => i !== appointments && i !== diagnostics);
  return nav;
}

function finish(sections: NavSection[], tabs: NavItem[], footer: NavItem[], actions: NavItem[]): Navigation {
  const tabHrefs = new Set(tabs.map((t) => t.href));
  const more = [...sections.flatMap((s) => s.items), ...footer].filter(
    (item, idx, all) => !tabHrefs.has(item.href) && all.findIndex((x) => x.href === item.href) === idx,
  );
  return { sections, tabs, more, footer, actions, hiddenHrefs: [] };
}

export function navigationFor(role: string, flags: NavFlags): Navigation {
  return role === "PATIENT" ? patientNavigation(flags) : staffNavigation(role, flags);
}

/**
 * Active-state rule: exact match, or the longest matching prefix among all known items,
 * so /pharmacy/orders does not also highlight /pharmacy.
 */
export function isActive(item: NavItem, pathname: string, allHrefs: string[]): boolean {
  const candidates = [item.href, ...(item.matches ?? [])];
  return candidates.some((href) => {
    if (pathname === href) return true;
    if (!pathname.startsWith(href + "/")) return false;
    return !allHrefs.some((h) => h.length > href.length && (pathname === h || pathname.startsWith(h + "/")));
  });
}

export function allHrefsOf(nav: Navigation): string[] {
  return [
    ...new Set([
      ...[...nav.sections.flatMap((s) => s.items), ...nav.tabs, ...nav.footer].flatMap((i) => [i.href, ...(i.matches ?? [])]),
      ...nav.hiddenHrefs,
    ]),
  ];
}

export { HeartPulse as BrandIcon };
