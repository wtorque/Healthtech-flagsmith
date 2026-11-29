"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { appointmentApi, firstApiError } from "@/lib/api";
import { getSessionUser } from "@/lib/session";
import { formatDate, localDateInput } from "@/lib/utils";
import { Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard, STATUS_BADGE, StatusBadge } from "@/components/portal/common";
import { Sheet } from "@/ui";

// Day schedule from the live API. Doctors get only their own appointments (enforced server-side);
// nurses read only. New consultation requests are accepted or declined in the doctor workspace.

interface Appointment {
  id: string;
  appointmentId: string;
  type: string;
  status: string;
  scheduledAt: string;
  patient: { id: string; firstName: string; lastName: string; patientId: string };
  doctor: { specialization: string; user: { profile: { firstName: string; lastName: string } | null } };
  room?: { roomNumber: string } | null;
}

const NEXT: Record<string, { status: string; label: string }[]> = {
  SCHEDULED: [{ status: "IN_PROGRESS", label: "Start" }, { status: "NO_SHOW", label: "No show" }],
  CONFIRMED: [{ status: "IN_PROGRESS", label: "Start" }, { status: "NO_SHOW", label: "No show" }],
  IN_PROGRESS: [{ status: "COMPLETED", label: "Complete" }],
};
const CANCELLABLE = ["REQUESTED", "SCHEDULED", "CONFIRMED"];
const FILTERS = ["REQUESTED", "SCHEDULED", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "NO_SHOW"];

function CancelSheet({ appt, onClose, onDone }: { appt: Appointment; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await appointmentApi.updateStatus(appt.id, "CANCELLED", reason.trim());
      toast("success", "Appointment cancelled");
      onDone();
    } catch (err) {
      toast("error", firstApiError(err, "Could not cancel."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Cancel appointment" description={`${appt.patient.firstName} ${appt.patient.lastName} · ${formatDate(appt.scheduledAt)} ${formatDate(appt.scheduledAt, "time")}`} size="sm">
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label className="label">Reason *<input className="input" required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button type="button" variant="secondary" onClick={onClose}>Keep appointment</Button>
          <Button type="submit" variant="danger" loading={busy}>Cancel appointment</Button>
        </div>
      </form>
    </Sheet>
  );
}

export default function AppointmentsPage() {
  const toast = useToast();
  const [date, setDate] = useState(() => localDateInput());
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Appointment | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await appointmentApi.list({ page, limit: 50, date: date || undefined, status: status || undefined });
      setItems(res.data as Appointment[]);
      const p = (res as { pagination?: { total: number; totalPages: number } }).pagination;
      setTotal(p?.total ?? 0);
      setTotalPages(p?.totalPages || 1);
    } catch (e) {
      setError(firstApiError(e, "Could not load appointments."));
    }
  }, [page, date, status]);
  useEffect(() => {
    setRole(getSessionUser()?.role ?? ""); // eslint-disable-line react-hooks/set-state-in-effect -- session lives in localStorage
    void load();
  }, [load]);

  const canManage = ["ADMIN", "RECEPTIONIST", "DOCTOR"].includes(role);

  const move = async (a: Appointment, next: string) => {
    setBusy(a.id + next);
    try {
      await appointmentApi.updateStatus(a.id, next);
      await load();
    } catch (e) {
      toast("error", firstApiError(e, "Update failed."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 16 }}>
      <PageHeader
        title="Appointments"
        subtitle={role === "DOCTOR" ? "Your schedule" : "Hospital schedule"}
        actions={canManage ? <Link href="/appointments/new" className="btn btn-primary btn-sm"><Plus size={14} /> New appointment</Link> : undefined}
      />

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label className="label">Date<input className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); setPage(1); }} /></label>
        <label className="label">Status
          <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {FILTERS.map((s) => <option key={s} value={s}>{STATUS_BADGE[s]?.label ?? s}</option>)}
          </select>
        </label>
        <Button size="sm" variant="secondary" onClick={() => { setDate(localDateInput()); setPage(1); }}>Today</Button>
        <Button size="sm" variant="ghost" onClick={() => { setDate(""); setPage(1); }}>All dates</Button>
      </div>

      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : !items ? (
        <Skeleton height={300} borderRadius={16} />
      ) : items.length === 0 ? (
        <Card><EmptyState title="No appointments" description="Nothing matches this date and status." /></Card>
      ) : (
        <div className="table-wrapper">
          <table className="table">
            <caption className="sr-only">{total} appointments</caption>
            <thead>
              <tr><th>When</th><th>Patient</th><th>Doctor</th><th>Type</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id}>
                  <td style={{ fontSize: 13, whiteSpace: "nowrap" }}><strong>{formatDate(a.scheduledAt, "time")}</strong>{!date && <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>{formatDate(a.scheduledAt)}</div>}</td>
                  <td style={{ fontSize: 13 }}>
                    <Link href={`/patients/${a.patient.id}`} style={{ fontWeight: 700, color: "var(--primary)" }}>{a.patient.firstName} {a.patient.lastName}</Link>
                    <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>{a.patient.patientId}</div>
                  </td>
                  <td style={{ fontSize: 13 }}>Dr. {a.doctor.user.profile?.firstName} {a.doctor.user.profile?.lastName}<div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>{a.doctor.specialization}{a.room ? ` · ${a.room.roomNumber}` : ""}</div></td>
                  <td style={{ fontSize: 13 }}>{a.type.replace(/_/g, " ").toLowerCase()}</td>
                  <td><StatusBadge status={a.status} /></td>
                  <td>
                    {canManage && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {(NEXT[a.status] ?? []).map((n) => <Button key={n.status} size="sm" variant="secondary" loading={busy === a.id + n.status} onClick={() => void move(a, n.status)}>{n.label}</Button>)}
                        {CANCELLABLE.includes(a.status) && <Button size="sm" variant="ghost" onClick={() => setCancelling(a)}>Cancel</Button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", fontSize: 13 }}>
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {totalPages}</span>
          <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}

      {cancelling && <CancelSheet appt={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); void load(); }} />}
    </div>
  );
}
