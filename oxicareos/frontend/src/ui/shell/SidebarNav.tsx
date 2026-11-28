"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as Tooltip from "@radix-ui/react-tooltip";
import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { allHrefsOf, isActive, BrandIcon, type Navigation, type NavItem } from "@/lib/navigation";
import { signOut } from "@/lib/session";
import { setSidebarCollapsed } from "./sidebar-store";
import { useIsWide } from "./use-is-wide";

/**
 * macOS-style source list. Compact (<640px): hidden (tab bar instead).
 * Medium: 76px icon rail. Expanded (≥1024px): 264px with labels, collapsible to the rail.
 * In rail mode, labels are exposed to assistive tech and shown as tooltips on hover AND
 * keyboard focus (WCAG 1.4.13 / 2.4.6).
 */
export function SidebarNav({ nav, collapsed }: { nav: Navigation; collapsed: boolean }) {
  const pathname = usePathname();
  const hrefs = allHrefsOf(nav);
  // Labels are visible on ≥1024px with the sidebar expanded: no tooltip there, or screen
  // readers would hear each label twice (Radix wires the tooltip as a description).
  const labelsVisible = useIsWide() && !collapsed;
  // Labels show only on expanded screens with the sidebar open.
  const labelCls = cn("truncate", collapsed ? "sr-only" : "sr-only lg:not-sr-only");
  // Tooltips only where labels are hidden: always in rail mode, below lg otherwise.
  const tipCls = cn(
    "z-[90] rounded-sm bg-fg px-2.5 py-1.5 text-footnote font-medium text-app shadow-2 animate-[fadeIn_120ms_both]",
    "forced-colors:border forced-colors:border-[CanvasText]",
    !collapsed && "lg:hidden",
  );

  const rowCls = (active: boolean) =>
    cn(
      "flex min-h-[44px] w-full items-center gap-3 rounded-sm px-3 text-callout font-medium transition-colors duration-[120ms] sm:min-h-[40px]",
      "justify-center",
      !collapsed && "lg:justify-start",
      active
        ? "bg-accent-tint text-accent-fg forced-colors:outline forced-colors:outline-2 forced-colors:outline-[Highlight]"
        : "text-fg hover:bg-surface-2",
    );

  const withTip = (label: string, node: React.ReactNode) =>
    labelsVisible ? (
      node
    ) : (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{node}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="right" sideOffset={8} className={tipCls}>
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
    );

  const item = (i: NavItem) => {
    const active = isActive(i, pathname, hrefs);
    const Icon = i.icon;
    return (
      <li key={i.href}>
        {withTip(
          i.label,
          <Link href={i.href} aria-current={active ? "page" : undefined} className={rowCls(active)}>
            <Icon size={19} strokeWidth={active ? 2.3 : 1.9} className={cn("shrink-0", active ? "text-accent" : "text-fg-2")} aria-hidden />
            <span className={labelCls}>{i.label}</span>
          </Link>,
        )}
      </li>
    );
  };

  return (
    <Tooltip.Provider delayDuration={300}>
      <div
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r-[0.5px] border-sep bg-surface sm:flex",
          "w-[var(--shell-rail)]",
          !collapsed && "lg:w-[var(--shell-sidebar)]",
        )}
      >
        <div className={cn("flex h-[var(--shell-toolbar)] shrink-0 items-center gap-2.5 px-4", "justify-center", !collapsed && "lg:justify-start")}>
          <span className="flex size-8 items-center justify-center rounded-[9px] bg-accent-fill text-on-accent" aria-hidden>
            <BrandIcon size={18} strokeWidth={2.4} />
          </span>
          <span className={cn("text-headline font-bold tracking-tight text-fg", labelCls)}>OxicareOS</span>
        </div>

        {/* One navigation landmark for the whole sidebar (matches the tab bar's label). */}
        <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-3 pb-3">
            {nav.sections.map((s) =>
              s.items.length ? (
                <div key={s.label} className="mt-4 first:mt-1">
                  <h2 className={cn("mb-1 px-3 text-caption font-semibold text-fg-3", collapsed ? "sr-only" : "sr-only lg:not-sr-only")}>{s.label}</h2>
                  <ul className="space-y-0.5">{s.items.map(item)}</ul>
                </div>
              ) : null,
            )}
          </div>
          {nav.footer.length > 0 && (
            <ul className="space-y-0.5 border-t-[0.5px] border-sep px-3 pt-3">{nav.footer.map(item)}</ul>
          )}
        </nav>

        <div className="space-y-0.5 px-3 pb-3 pt-0.5">
          {withTip(
            collapsed ? "Expand sidebar" : "Collapse sidebar",
            <button
              type="button"
              onClick={() => setSidebarCollapsed(!collapsed)}
              className={cn(rowCls(false), "hidden text-fg-2 lg:flex", collapsed ? "lg:justify-center" : "lg:justify-start")}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
            >
              {collapsed ? <PanelLeftOpen size={19} aria-hidden /> : <PanelLeftClose size={19} aria-hidden />}
              <span className={labelCls} aria-hidden>
                Collapse
              </span>
            </button>,
          )}
          {withTip(
            "Sign out",
            <button type="button" onClick={() => void signOut()} className={cn(rowCls(false), "text-fg-2")}>
              <LogOut size={19} aria-hidden />
              <span className={labelCls}>Sign out</span>
            </button>,
          )}
        </div>
      </div>
    </Tooltip.Provider>
  );
}
