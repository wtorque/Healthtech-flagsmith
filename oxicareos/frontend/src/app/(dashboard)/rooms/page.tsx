"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRightLeft, BedDouble, Brush, LogOut, Plus, Stethoscope, Wrench, X } from "lucide-react";
import { ApiError, doctorApi, patientApi, roomApi } from "@/lib/api";
import { getSessionUser } from "@/lib/session";
import { Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard } from "@/components/portal/common";
import AddRoomModal from "@/components/modals/AddRoomModal";

// Bed management (admissions desk + nursing). Doctors do not use this page; they see their own
// inpatients under "My Inpatients". A room holds `capacity` beds: it is AVAILABLE while a bed is free,
// OCCUPIED when full, and CLEANING once its last patient leaves.

interface Doc { id: string; specialization: string; user: { profile: { firstName: string; lastName: string } | null } }
interface Room {
  id: string; roomNumber: string; type: string; status: string; floor: number; wing?: string | null; dailyRate: number; capacity: number;
  department?: { name: string } | null;
  bedsOccupied: number;
  occupants: Occupant[];
}
interface Occupant {
  id: string; admissionId: string; admittedAt: string; admissionReason: string; diagnosis?: string | null; attendingDoctor: Doc | null;
  patient: { id: string; firstName: string; lastName: string; patientId: string };
}

const STATUS: Record<string, { label: string; bg: string; color: string }> = {
  AVAILABLE: { label: "Available", bg: "rgba(22,163,74,0.12)", color: "#15803D" },
  OCCUPIED: { label: "Full", bg: "rgba(37,99,235,0.12)", color: "#1D4ED8" },
  CLEANING: { label: "Cleaning", bg: "rgba(14,165,233,0.14)", color: "#0369A1" },
  MAINTENANCE: { label: "Maintenance", bg: "rgba(217,119,6,0.14)", color: "#B45309" },
  RESERVED: { label: "Reserved", bg: "rgba(124,58,237,0.12)", color: "#6D28D9" },
  OUT_OF_SERVICE: { label: "Out of service", bg: "rgba(220,38,38,0.12)", color: "#B91C1C" },
};
const TYPE_LABEL = (t: string) => t.replace(/_/g, " ").toLowerCase();
const docName = (d?: Doc | null) => (d?.user.profile ? `Dr. ${d.user.profile.firstName} ${d.user.profile.lastName}` : "Not assigned");
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, padding: 24, maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{title}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
const fld: React.CSSProperties = { display: "grid", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" };

function AdmitDialog({ room, onClose, onDone }: { room: Room; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [patients, setPatients] = useState<{ id: string; patientId: string; firstName: string; lastName: string }[]>([]);
  const [doctors, setDoctors] = useState<Doc[]>([]);
  const [f, setF] = useState({ patientId: "", attendingDoctorId: "", admissionReason: "", diagnosis: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    doctorApi.list().then((r) => setDoctors(r.data as Doc[])).catch(() => setDoctors([]));
  }, []);
  useEffect(() => {
    const t = setTimeout(() => patientApi.list({ search: q || undefined, limit: 50 }).then((r) => setPatients(r.data as typeof patients)).catch(() => setPatients([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.patientId || f.admissionReason.trim().length < 3) return setError("Choose the patient and enter the admission reason.");
    setBusy(true);
    setError("");
    try {
      await roomApi.assignPatient(room.id, { patientId: f.patientId, admissionReason: f.admissionReason.trim(), diagnosis: f.diagnosis.trim() || undefined, attendingDoctorId: f.attendingDoctorId || undefined });
      toast("success", `Admitted to ${room.roomNumber}`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not admit the patient.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Admit to ${room.roomNumber}`} onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label style={fld}>Find patient<input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, patient ID or phone" /></label>
        <label style={fld}>Patient *
          <select className="input" value={f.patientId} onChange={(e) => setF({ ...f, patientId: e.target.value })} required>
            <option value="">Select a patient</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientId})</option>)}
          </select>
        </label>
        <label style={fld}>Attending doctor
          <select className="input" value={f.attendingDoctorId} onChange={(e) => setF({ ...f, attendingDoctorId: e.target.value })}>
            <option value="">Last doctor who saw the patient (default)</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{docName(d)} · {d.specialization}</option>)}
          </select>
        </label>
        <label style={fld}>Admission reason *<input className="input" value={f.admissionReason} onChange={(e) => setF({ ...f, admissionReason: e.target.value })} placeholder="e.g. IV fluids for dehydration" required /></label>
        <label style={fld}>Provisional diagnosis<input className="input" value={f.diagnosis} onChange={(e) => setF({ ...f, diagnosis: e.target.value })} /></label>
        {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Admit &amp; allot bed</Button>
        </div>
      </form>
    </Dialog>
  );
}

function TransferDialog({ room, occupant, available, onClose, onDone }: { room: Room; occupant: Occupant; available: Room[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!to) return;
    setBusy(true);
    try {
      const res = await roomApi.transfer(room.id, to, reason.trim() || undefined, occupant.id);
      toast("success", res.message ?? "Transferred");
      onDone();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Transfer failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Transfer ${occupant.patient.firstName} from ${room.roomNumber}`} onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label style={fld}>Move to *
          <select className="input" value={to} onChange={(e) => setTo(e.target.value)} required>
            <option value="">Select an available bed</option>
            {available.map((r) => <option key={r.id} value={r.id}>{r.roomNumber} · {TYPE_LABEL(r.type)} · floor {r.floor} · {r.capacity - r.bedsOccupied} free · ₹{r.dailyRate}/day</option>)}
          </select>
        </label>
        <label style={fld}>Reason<input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Step-down from ICU" /></label>
        <p style={{ fontSize: 12, color: "var(--text-tertiary)" }}>The room goes to cleaning if this was its last patient.</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={!to}>Transfer</Button>
        </div>
      </form>
    </Dialog>
  );
}

export default function RoomsPage() {
  const toast = useToast();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [error, setError] = useState("");
  const [role, setRole] = useState("");
  const [filter, setFilter] = useState<string>("ALL");
  const [admit, setAdmit] = useState<Room | null>(null);
  const [transfer, setTransfer] = useState<{ room: Room; occupant: Occupant } | null>(null);
  const [confirmDischarge, setConfirmDischarge] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setRooms((await roomApi.list()).data as Room[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load beds.");
    }
  }, []);
  useEffect(() => {
    setRole(getSessionUser()?.role ?? ""); // eslint-disable-line react-hooks/set-state-in-effect -- session lives in localStorage
    void load();
  }, [load]);

  const desk = role === "ADMIN" || role === "RECEPTIONIST"; // admit, transfer, discharge
  const housekeeping = desk || role === "NURSE"; // cleaned / maintenance

  const setStatus = async (r: Room, status: string) => {
    setBusy(r.id + status);
    try {
      const res = await roomApi.setStatus(r.id, status);
      toast("success", `${r.roomNumber}: ${res.message ?? status}`);
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(null);
    }
  };
  const discharge = async (r: Room, o: Occupant) => {
    setBusy(o.id + "D");
    try {
      const res = await roomApi.dischargePatient(r.id, "Discharged at admissions desk", o.id);
      toast("success", res.message ?? "Discharged");
      setConfirmDischarge(null);
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Discharge failed");
    } finally {
      setBusy(null);
    }
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rooms ?? []) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [rooms]);

  if (error) return <ErrorCard message={error} onRetry={load} />;
  if (!rooms) return <Skeleton height={360} borderRadius={16} />;

  const totalBeds = rooms.reduce((n, r) => n + r.capacity, 0);
  const occupiedBeds = rooms.reduce((n, r) => n + r.bedsOccupied, 0);
  const occupancy = totalBeds ? Math.round((occupiedBeds / totalBeds) * 100) : 0;
  const available = rooms.filter((r) => r.status === "AVAILABLE" && r.bedsOccupied < r.capacity);
  const visible = rooms.filter((r) => filter === "ALL" || r.status === filter);

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 16 }}>
      <PageHeader
        title="Rooms & Beds"
        subtitle={desk ? "Admissions desk: admit, transfer and discharge patients" : "Ward view: bed status and housekeeping"}
        actions={role === "ADMIN" ? <Button size="sm" onClick={() => setAdding(true)}><Plus size={14} /> Add room</Button> : undefined}
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
        <Card padding="16px"><div style={{ fontSize: 26, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{occupancy}%</div><div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Occupancy · {occupiedBeds}/{totalBeds} beds</div></Card>
        {["AVAILABLE", "OCCUPIED", "CLEANING", "MAINTENANCE"].map((s) => (
          <Card key={s} padding="16px"><div style={{ fontSize: 26, fontWeight: 800, color: STATUS[s].color, fontVariantNumeric: "tabular-nums" }}>{counts[s] ?? 0}</div><div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{STATUS[s].label}</div></Card>
        ))}
      </div>

      <div role="tablist" aria-label="Filter beds" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {["ALL", "AVAILABLE", "OCCUPIED", "CLEANING", "MAINTENANCE"].map((s) => (
          <button key={s} role="tab" aria-selected={filter === s} onClick={() => setFilter(s)} className={`btn btn-sm ${filter === s ? "btn-primary" : "btn-secondary"}`}>
            {s === "ALL" ? `All (${rooms.length})` : `${STATUS[s].label} (${counts[s] ?? 0})`}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <Card><EmptyState title="No beds in this view" description="Change the filter." /></Card>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 14 }}>
          {visible.map((r) => {
            const s = STATUS[r.status] ?? STATUS.OUT_OF_SERVICE;
            const free = r.capacity - r.bedsOccupied;
            return (
              <Card key={r.id} padding="16px">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 16, color: "var(--text-primary)", display: "flex", alignItems: "center", gap: 6 }}><BedDouble size={16} aria-hidden /> {r.roomNumber}</div>
                    <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{TYPE_LABEL(r.type)} · floor {r.floor}{r.wing ? ` · ${r.wing}` : ""} · ₹{r.dailyRate}/day</div>
                    <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{r.bedsOccupied} of {r.capacity} {r.capacity === 1 ? "bed" : "beds"} occupied</div>
                  </div>
                  <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: s.bg, color: s.color }}>{s.label}</span>
                </div>

                {r.occupants.map((o) => (
                  <div key={o.id} style={{ marginTop: 12, padding: 10, borderRadius: 10, background: "var(--surface-2)", fontSize: 13, display: "grid", gap: 2 }}>
                    <Link href={`/patients/${o.patient.id}`} style={{ fontWeight: 700, color: "var(--primary)" }}>{o.patient.firstName} {o.patient.lastName}</Link>
                    <span style={{ color: "var(--text-tertiary)", fontSize: 12 }}>{o.patient.patientId} · {o.admissionId} · day {daysSince(o.admittedAt) + 1}</span>
                    <span><Stethoscope size={12} style={{ display: "inline", marginRight: 4 }} aria-hidden />{docName(o.attendingDoctor)}</span>
                    <span style={{ color: "var(--text-secondary)" }}>{o.diagnosis ?? o.admissionReason}</span>
                    {desk && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                        <Button size="sm" variant="secondary" disabled={!available.some((x) => x.id !== r.id)} onClick={() => setTransfer({ room: r, occupant: o })} aria-label={`Transfer ${o.patient.firstName} ${o.patient.lastName}`}><ArrowRightLeft size={13} /> Transfer</Button>
                        {confirmDischarge === o.id ? (
                          <>
                            <Button size="sm" loading={busy === o.id + "D"} onClick={() => void discharge(r, o)}>Confirm discharge</Button>
                            <Button size="sm" variant="ghost" onClick={() => setConfirmDischarge(null)}>Cancel</Button>
                          </>
                        ) : (
                          <Button size="sm" variant="secondary" onClick={() => setConfirmDischarge(o.id)} aria-label={`Discharge ${o.patient.firstName} ${o.patient.lastName}`}><LogOut size={13} /> Discharge</Button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                {r.occupants.length === 0 && (
                  <p style={{ marginTop: 12, fontSize: 13, color: "var(--text-tertiary)" }}>{r.status === "CLEANING" ? "Awaiting housekeeping after discharge" : r.status === "AVAILABLE" ? "Ready for a patient" : "Not in use"}</p>
                )}

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
                  {desk && r.status === "AVAILABLE" && free > 0 && <Button size="sm" onClick={() => setAdmit(r)}><Plus size={13} /> Admit patient</Button>}
                  {housekeeping && r.status === "CLEANING" && <Button size="sm" loading={busy === r.id + "AVAILABLE"} onClick={() => void setStatus(r, "AVAILABLE")}><Brush size={13} /> Mark cleaned</Button>}
                  {housekeeping && r.status === "AVAILABLE" && r.bedsOccupied === 0 && <Button size="sm" variant="ghost" loading={busy === r.id + "MAINTENANCE"} onClick={() => void setStatus(r, "MAINTENANCE")}><Wrench size={13} /> Maintenance</Button>}
                  {housekeeping && (r.status === "MAINTENANCE" || r.status === "OUT_OF_SERVICE" || r.status === "RESERVED") && <Button size="sm" variant="secondary" loading={busy === r.id + "AVAILABLE"} onClick={() => void setStatus(r, "AVAILABLE")}>Back in service</Button>}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {admit && <AdmitDialog room={admit} onClose={() => setAdmit(null)} onDone={() => { setAdmit(null); void load(); }} />}
      {transfer && <TransferDialog room={transfer.room} occupant={transfer.occupant} available={available.filter((r) => r.id !== transfer.room.id)} onClose={() => setTransfer(null)} onDone={() => { setTransfer(null); void load(); }} />}
      {adding && <AddRoomModal onClose={() => setAdding(false)} onSuccess={load} />}
    </div>
  );
}
