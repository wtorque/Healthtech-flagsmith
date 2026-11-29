"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BedDouble, Calendar, CalendarPlus, ChevronRight, CreditCard, FlaskConical, IndianRupee, PackageCheck, Pill,
  Stethoscope, UserPlus, Users,
} from "lucide-react";
import { appointmentApi, dashboardApi, labApi, pharmacyApi, roomApi } from "@/lib/api";
import { getSessionUser, type SessionUser } from "@/lib/session";
import { formatCurrency, formatDate, localDateInput } from "@/lib/utils";
import { PageHeader, Skeleton } from "@/components/ui";
import { ErrorCard, StatusBadge } from "@/components/portal/common";
import { Card, CardHeader, buttonClasses } from "@/ui";

// Live operational overview. Every card is fetched separately and shown only to roles the
// backend allows to read that data, so one failing or forbidden source never blanks the page.

interface Stats {
  totalPatients: number;
  totalDoctors: number;
  todayAppointments: number;
  pendingAppointments: number;
  totalBeds: number;
  occupiedBeds: number;
  bedOccupancyRate: number;
  monthlyRevenue: number;
  criticalAlerts: number;
}
interface Appt {
  id: string;
  appointmentId?: string;
  scheduledAt: string;
  status: string;
  type?: string;
  patient: { id?: string; firstName: string; lastName: string; patientId: string };
  doctor?: { user?: { profile?: { firstName: string; lastName: string } | null } | null; department?: { name: string } | null } | null;
}
interface Room { id: string; status: string; capacity?: number; bedsOccupied?: number }
interface LabTest { id: string; status: string }
interface Medicine { id: string; name: string; stockQuantity: number; reorderLevel: number; unit?: string }
interface Order { id: string; status: string }

const has = (role: string, roles: string[]) => roles.includes(role);
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/** Fetches once `enabled` is true; ignores responses after unmount or a reload. */
function useLoad<T>(enabled: boolean, fetcher: () => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; error: string }>({ data: null, error: "" });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    fetcher()
      .then((data) => !stale && setState({ data, error: "" }))
      .catch((e) => !stale && setState({ data: null, error: errText(e, "Could not load this card.") }));
    return () => {
      stale = true;
    };
    // fetcher is a stable module-level call per card; re-run only on enable/retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, nonce]);
  const reload = useCallback(() => {
    setState({ data: null, error: "" });
    setNonce((n) => n + 1);
  }, []);
  return { ...state, reload };
}

function Metric({ label, value, hint, icon }: { label: string; value: React.ReactNode; hint?: string; icon: React.ReactNode }) {
  return (
    <Card as="div" className="flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-accent-tint text-accent-fg" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-title-2 font-bold tabular-nums text-fg">{value}</div>
        <div className="text-footnote text-fg-2">{label}</div>
        {hint && <div className="mt-0.5 text-caption text-fg-3">{hint}</div>}
      </div>
    </Card>
  );
}

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 text-footnote font-semibold text-accent-fg hover:underline">
      {children} <ChevronRight size={14} aria-hidden />
    </Link>
  );
}

function CountRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between border-b-[0.5px] border-sep py-2 last:border-b-0">
      <span className="text-callout text-fg-2">{label}</span>
      <span className="text-callout font-semibold tabular-nums text-fg">{value}</span>
    </div>
  );
}

const countBy = <T extends { status: string }>(list: T[], statuses: string[]) => list.filter((x) => statuses.includes(x.status)).length;

export default function DashboardPage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  useEffect(() => {
    setUser(getSessionUser()); // eslint-disable-line react-hooks/set-state-in-effect -- session lives in localStorage
  }, []);
  const role = user?.role ?? "";

  const seesStats = has(role, ["ADMIN", "RECEPTIONIST", "DOCTOR"]);
  const seesRevenue = has(role, ["ADMIN", "RECEPTIONIST"]);
  const seesBeds = has(role, ["ADMIN", "RECEPTIONIST", "NURSE"]);
  const seesLab = has(role, ["ADMIN", "LAB_TECH", "NURSE"]);
  const seesPharmacy = has(role, ["ADMIN", "PHARMACIST"]);

  const stats = useLoad(seesStats, async () => (await dashboardApi.getStats()).data as Stats);
  // Doctors see only their own day; the desk sees the most recent appointments hospital-wide.
  const appts = useLoad(seesStats, async () =>
    role === "DOCTOR"
      ? ((await appointmentApi.list({ date: localDateInput(), limit: 10 })).data as Appt[])
      : ((await dashboardApi.getRecentAppointments()).data as Appt[]),
  );
  const rooms = useLoad(seesBeds, async () => (await roomApi.list()).data as Room[]);
  const lab = useLoad(seesLab, async () => (await labApi.list()).data as LabTest[]);
  const lowStock = useLoad(seesPharmacy, async () => (await pharmacyApi.getLowStock()).data as Medicine[]);
  const orders = useLoad(seesPharmacy, async () => (await pharmacyApi.listOrders()).data as Order[]);

  if (!user) return <Skeleton height={360} borderRadius={16} />;

  const firstName = user.profile?.firstName;
  const s = stats.data;

  return (
    <div className="animate-fadeIn grid gap-5">
      <PageHeader
        title="Dashboard"
        subtitle={`${firstName ? `Hello, ${firstName}. ` : ""}${formatDate(new Date(), "long")}`}
        actions={
          <>
            {has(role, ["ADMIN", "RECEPTIONIST", "DOCTOR", "NURSE"]) && (
              <Link href="/patients/new" className={buttonClasses("tinted", "sm")}>
                <UserPlus size={14} aria-hidden /> Add patient
              </Link>
            )}
            {has(role, ["ADMIN", "RECEPTIONIST", "DOCTOR"]) && (
              <Link href="/appointments/new" className={buttonClasses("filled", "sm")}>
                <CalendarPlus size={14} aria-hidden /> Schedule appointment
              </Link>
            )}
          </>
        }
      />

      {seesStats &&
        (stats.error ? (
          <ErrorCard message={stats.error} onRetry={stats.reload} />
        ) : !s ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true" aria-label="Loading statistics">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={92} borderRadius={16} />)}
          </div>
        ) : (
          <section aria-label="Hospital statistics" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Metric label="Active patients" value={s.totalPatients.toLocaleString("en-IN")} icon={<Users size={18} />} />
            <Metric
              label="Appointments today"
              value={s.todayAppointments}
              hint={`${s.pendingAppointments} still scheduled`}
              icon={<Calendar size={18} />}
            />
            <Metric
              label="Bed occupancy"
              value={`${s.bedOccupancyRate}%`}
              hint={`${s.occupiedBeds} of ${s.totalBeds} beds occupied`}
              icon={<BedDouble size={18} />}
            />
            {seesRevenue ? (
              <Metric label="Collected this month" value={formatCurrency(s.monthlyRevenue)} icon={<IndianRupee size={18} />} />
            ) : (
              <Metric label="Lab tests awaiting sample" value={s.criticalAlerts} icon={<FlaskConical size={18} />} />
            )}
          </section>
        ))}

      <div className="grid gap-4 lg:grid-cols-2">
        {seesStats && (
          <Card className="lg:col-span-2">
            <CardHeader
              title={role === "DOCTOR" ? "My appointments today" : "Recent appointments"}
              action={<CardLink href={role === "DOCTOR" ? "/workspace" : "/appointments"}>{role === "DOCTOR" ? "Open workspace" : "All appointments"}</CardLink>}
            />
            {appts.error ? (
              <ErrorCard message={appts.error} onRetry={appts.reload} />
            ) : !appts.data ? (
              <Skeleton height={160} />
            ) : appts.data.length === 0 ? (
              <p className="py-6 text-center text-callout text-fg-3">
                {role === "DOCTOR" ? "No appointments booked for you today." : "No appointments yet."}
              </p>
            ) : (
              <div className="table-wrapper">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">When</th>
                      <th scope="col">Patient</th>
                      {role !== "DOCTOR" && <th scope="col">Doctor</th>}
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {appts.data.map((a) => {
                      const doc = a.doctor?.user?.profile;
                      return (
                        <tr key={a.id}>
                          <td className="whitespace-nowrap">
                            {formatDate(a.scheduledAt)} · {formatDate(a.scheduledAt, "time")}
                          </td>
                          <td>
                            {a.patient.id ? (
                              <Link href={`/patients/${a.patient.id}`} className="font-semibold text-accent-fg hover:underline">
                                {a.patient.firstName} {a.patient.lastName}
                              </Link>
                            ) : (
                              <span className="font-semibold text-fg">{a.patient.firstName} {a.patient.lastName}</span>
                            )}
                            <div className="text-caption text-fg-3">{a.patient.patientId}</div>
                          </td>
                          {role !== "DOCTOR" && (
                            <td>
                              {doc ? `Dr. ${doc.firstName} ${doc.lastName}` : "—"}
                              {a.doctor?.department?.name && <div className="text-caption text-fg-3">{a.doctor.department.name}</div>}
                            </td>
                          )}
                          <td><StatusBadge status={a.status} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {seesBeds && (
          <Card>
            <CardHeader title="Beds" action={<CardLink href="/rooms">Rooms &amp; beds</CardLink>} />
            {rooms.error ? (
              <ErrorCard message={rooms.error} onRetry={rooms.reload} />
            ) : !rooms.data ? (
              <Skeleton height={140} />
            ) : (
              <>
                <p className="mb-2 text-footnote text-fg-3">
                  {rooms.data.length
                    ? `${rooms.data.reduce((n, r) => n + (r.bedsOccupied ?? 0), 0)} of ${rooms.data.reduce((n, r) => n + (r.capacity ?? 1), 0)} beds occupied. Rooms by status:`
                    : "No rooms configured yet."}
                </p>
                <CountRow label="Available" value={countBy(rooms.data, ["AVAILABLE"])} />
                <CountRow label="Full" value={countBy(rooms.data, ["OCCUPIED"])} />
                <CountRow label="Awaiting cleaning" value={countBy(rooms.data, ["CLEANING"])} />
                <CountRow label="Maintenance / out of service" value={countBy(rooms.data, ["MAINTENANCE", "OUT_OF_SERVICE"])} />
              </>
            )}
          </Card>
        )}

        {seesLab && (
          <Card>
            <CardHeader title="Laboratory queue" action={<CardLink href="/lab">Laboratory</CardLink>} />
            {lab.error ? (
              <ErrorCard message={lab.error} onRetry={lab.reload} />
            ) : !lab.data ? (
              <Skeleton height={140} />
            ) : (
              <>
                <CountRow label="Awaiting sample" value={countBy(lab.data, ["ORDERED"])} />
                <CountRow label="Sample collected" value={countBy(lab.data, ["SAMPLE_COLLECTED"])} />
                <CountRow label="Processing" value={countBy(lab.data, ["PROCESSING"])} />
                <CountRow label="Completed (recent)" value={countBy(lab.data, ["COMPLETED"])} />
              </>
            )}
          </Card>
        )}

        {seesPharmacy && (
          <Card>
            <CardHeader title="Prescription orders" action={<CardLink href="/pharmacy/orders">Orders</CardLink>} />
            {orders.error ? (
              <ErrorCard message={orders.error} onRetry={orders.reload} />
            ) : !orders.data ? (
              <Skeleton height={120} />
            ) : (
              <>
                <CountRow label="New requests to verify" value={countBy(orders.data, ["REQUESTED"])} />
                <CountRow label="Verified, being prepared" value={countBy(orders.data, ["VERIFIED"])} />
                <CountRow label="Ready for pickup" value={countBy(orders.data, ["READY"])} />
              </>
            )}
          </Card>
        )}

        {seesPharmacy && (
          <Card>
            <CardHeader title="Low stock" action={<CardLink href="/pharmacy">Pharmacy</CardLink>} />
            {lowStock.error ? (
              <ErrorCard message={lowStock.error} onRetry={lowStock.reload} />
            ) : !lowStock.data ? (
              <Skeleton height={120} />
            ) : lowStock.data.length === 0 ? (
              <p className="py-4 text-callout text-fg-3">Every medicine is above its reorder level.</p>
            ) : (
              <>
                <p className="mb-2 text-footnote text-fg-3">{lowStock.data.length} medicine{lowStock.data.length === 1 ? "" : "s"} at or below reorder level</p>
                {lowStock.data.slice(0, 5).map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 border-b-[0.5px] border-sep py-2 last:border-b-0">
                    <span className="truncate text-callout text-fg">{m.name}</span>
                    <span className="shrink-0 text-footnote tabular-nums text-fg-2">
                      {m.stockQuantity} left · reorder at {m.reorderLevel}
                    </span>
                  </div>
                ))}
              </>
            )}
          </Card>
        )}

        <Card className={seesStats || seesBeds || seesLab || seesPharmacy ? "" : "lg:col-span-2"}>
          <CardHeader title="Shortcuts" />
          <div className="flex flex-wrap gap-2">
            {role === "DOCTOR" && <Link href="/workspace" className={buttonClasses("gray", "sm")}><Stethoscope size={14} aria-hidden /> My workspace</Link>}
            <Link href="/patients" className={buttonClasses("gray", "sm")}><Users size={14} aria-hidden /> Patients</Link>
            {has(role, ["ADMIN", "RECEPTIONIST", "NURSE", "DOCTOR"]) && <Link href="/appointments" className={buttonClasses("gray", "sm")}><Calendar size={14} aria-hidden /> Appointments</Link>}
            {seesRevenue && <Link href="/billing" className={buttonClasses("gray", "sm")}><CreditCard size={14} aria-hidden /> Billing</Link>}
            {seesLab && <Link href="/lab" className={buttonClasses("gray", "sm")}><FlaskConical size={14} aria-hidden /> Laboratory</Link>}
            <Link href="/pharmacy" className={buttonClasses("gray", "sm")}><Pill size={14} aria-hidden /> Pharmacy</Link>
            {seesPharmacy && <Link href="/pharmacy/orders" className={buttonClasses("gray", "sm")}><PackageCheck size={14} aria-hidden /> Prescription orders</Link>}
          </div>
        </Card>
      </div>
    </div>
  );
}
