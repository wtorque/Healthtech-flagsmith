"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, BedDouble, CalendarClock, FlaskConical, Lock, Pill, Repeat } from "lucide-react";
import { ApiError, patientApi, roomApi } from "@/lib/api";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard, StatusBadge, sectionTitle } from "@/components/portal/common";
import { formatDate } from "@/lib/utils";
import { getSessionUser } from "@/lib/session";

// Patient record for staff: profile, bed allotment (admit / discharge), visits incl. follow-ups,
// lab tests and prescriptions. Backend enforces staff-only access.

interface Detail {
  id: string; patientId: string; firstName: string; lastName: string; dateOfBirth: string; gender: string;
  bloodGroup?: string | null; phone: string; email?: string | null; address?: string | null; city?: string | null;
  emergencyContact?: string | null; emergencyPhone?: string | null; insuranceProvider?: string | null;
  allergies: string[]; chronicConditions: string[];
  admissions: { id: string; admissionId: string; admittedAt: string; dischargedAt?: string | null; admissionReason: string; diagnosis?: string | null; roomId: string; attendingDoctor?: { specialization: string; user: { profile: { firstName: string; lastName: string } | null } } | null; room: { roomNumber: string; type: string; floor: number; wing?: string | null } }[];
  appointments: { id: string; appointmentId: string; type: string; status: string; scheduledAt: string; symptoms?: string | null; diagnosis?: string | null; followUpDate?: string | null; notes?: string | null; doctor: { specialization: string; user: { profile: { firstName: string; lastName: string } | null } } }[];
  labTests: { id: string; testId: string; testName: string; status: string; results?: string | null; normalRange?: string | null; unit?: string | null; createdAt: string }[];
  /** Set by the API when this staff member may see demographics but not clinical details. */
  clinicalRestricted?: boolean;
  restrictedReason?: string | null;
  prescriptions: { id: string; prescriptionId: string; status: string; diagnosis?: string | null; createdAt: string; items: { id: string; dosage: string; frequency: string; duration: string; medicine: { name: string } }[] }[];
}
interface Room { id: string; roomNumber: string; type: string; status: string; floor: number; wing?: string | null; dailyRate: number }

const age = (dob: string) => Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 86_400_000));
const blood = (b?: string | null) => (b ? b.replace("_POS", "+").replace("_NEG", "−") : "—");

function AdmitForm({ patientId, onDone }: { patientId: string; onDone: () => void }) {
  const toast = useToast();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [roomId, setRoomId] = useState("");
  const [reason, setReason] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    roomApi.list().then((r) => setRooms((r.data as Room[]).filter((x) => x.status === "AVAILABLE"))).catch(() => setRooms([]));
  }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || reason.trim().length < 3) return toast("error", "Choose a bed and enter the admission reason.");
    setBusy(true);
    try {
      await roomApi.assignPatient(roomId, { patientId, admissionReason: reason.trim(), diagnosis: diagnosis.trim() || undefined });
      toast("success", "Patient admitted and bed allotted");
      onDone();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Could not admit the patient");
    } finally {
      setBusy(false);
    }
  };
  if (!rooms) return <Skeleton height={90} />;
  if (!rooms.length) return <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>No beds are available right now. <Link href="/rooms" style={{ color: "var(--primary)" }}>Open Rooms &amp; Beds</Link></p>;
  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
        <label style={{ display: "grid", gap: 4, fontSize: 12, fontWeight: 600 }}>Bed / room
          <select className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)} required>
            <option value="">Select an available bed</option>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.roomNumber} · {r.type.replace(/_/g, " ").toLowerCase()} · floor {r.floor} · ₹{r.dailyRate}/day</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 12, fontWeight: 600 }}>Admission reason
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Observation after high fever" required />
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 12, fontWeight: 600 }}>Working diagnosis (optional)
          <input className="input" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
        </label>
      </div>
      <div><Button type="submit" size="sm" loading={busy}><BedDouble size={14} /> Admit &amp; allot bed</Button></div>
    </form>
  );
}

export default function PatientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [p, setP] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [discharging, setDischarging] = useState(false);
  const [now] = useState(() => Date.now());
  // Admissions desk only (receptionist/admin) admits, transfers and discharges; others see the bed.
  const [desk, setDesk] = useState(false);
  useEffect(() => {
    setDesk(["ADMIN", "RECEPTIONIST"].includes(getSessionUser()?.role ?? "")); // eslint-disable-line react-hooks/set-state-in-effect -- session lives in localStorage
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      setP((await patientApi.get(id)).data as Detail);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the patient.");
    }
  }, [id]);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- load on mount
  }, [load]);

  if (error) return <ErrorCard message={error} onRetry={load} />;
  if (!p) return <Skeleton height={400} borderRadius={16} />;

  const restricted = Boolean(p.clinicalRestricted);
  const active = p.admissions.find((a) => !a.dischargedAt);
  const followUps = p.appointments.filter((a) => a.type === "FOLLOW_UP" && new Date(a.scheduledAt).getTime() > now - 86_400_000 && a.status !== "CANCELLED");

  const discharge = async () => {
    if (!active) return;
    setDischarging(true);
    try {
      await roomApi.dischargePatient(active.roomId, "Discharged from patient record", active.id);
      toast("success", `Discharged from ${active.room.roomNumber}; the bed goes to cleaning`);
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Discharge failed");
    } finally {
      setDischarging(false);
    }
  };

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 16 }}>
      <Link href="/patients" style={{ fontSize: 13, color: "var(--primary)", display: "inline-flex", alignItems: "center", gap: 6 }}><ArrowLeft size={14} /> All patients</Link>

      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text-primary)" }}>{p.firstName} {p.lastName}</h1>
            <p style={{ fontSize: 13, color: "var(--text-tertiary)" }}>{p.patientId} · {age(p.dateOfBirth)} y · {p.gender.toLowerCase()} · blood {blood(p.bloodGroup)}</p>
            <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 6 }}>{p.phone}{p.email ? ` · ${p.email}` : ""}{p.city ? ` · ${p.city}` : ""}</p>
            {p.emergencyContact && <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>Emergency: {p.emergencyContact}{p.emergencyPhone ? `, ${p.emergencyPhone}` : ""}</p>}
          </div>
          <div style={{ display: "grid", gap: 6, alignContent: "start" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{p.allergies.length ? p.allergies.map((a) => <Badge key={a} variant="red">Allergy: {a}</Badge>) : <Badge variant="gray">No known allergies</Badge>}</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{p.chronicConditions.map((c) => <Badge key={c} variant="orange">{c}</Badge>)}</div>
          </div>
        </div>
      </Card>

      {restricted && (
        <div role="note" style={{ display: "flex", gap: 10, padding: "12px 14px", borderRadius: 12, background: "var(--surface-2)", border: "1px solid var(--border-default)", fontSize: 14, color: "var(--text-primary)", lineHeight: 1.5 }}>
          <Lock size={16} style={{ color: "var(--warning)", flexShrink: 0, marginTop: 3 }} aria-hidden />
          <span>
            <strong>Clinical details are restricted: {p.restrictedReason?.trim() || "your role does not include access to this patient's clinical record."}</strong>
            <span style={{ display: "block", fontSize: 13, color: "var(--text-secondary)" }}>Diagnoses, visit notes, lab tests and prescriptions are hidden. Contact details and bed status are still shown.</span>
          </span>
        </div>
      )}

      <Card>
        <h2 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}><BedDouble size={16} aria-hidden /> Bed allotment</h2>
        {active ? (
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <div>
              <p style={{ fontWeight: 700, color: "var(--text-primary)" }}>Admitted · {active.room.roomNumber} ({active.room.type.replace(/_/g, " ").toLowerCase()}, floor {active.room.floor}{active.room.wing ? `, ${active.room.wing}` : ""})</p>
              <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>Since {formatDate(active.admittedAt)} {formatDate(active.admittedAt, "time")} · {active.admissionReason}{active.diagnosis ? ` · ${active.diagnosis}` : ""} · {active.admissionId}</p>
              <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>Attending: {active.attendingDoctor?.user.profile ? `Dr. ${active.attendingDoctor.user.profile.firstName} ${active.attendingDoctor.user.profile.lastName} (${active.attendingDoctor.specialization})` : "not assigned"}</p>
            </div>
            {desk && <Button size="sm" variant="secondary" loading={discharging} onClick={() => void discharge()}>Discharge patient</Button>}
          </div>
        ) : desk ? (
          <AdmitForm patientId={p.id} onDone={load} />
        ) : (
          <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>Not admitted. Admissions and bed allotment are done at the admissions desk (reception).</p>
        )}
      </Card>

      <Card>
        <h2 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}><Repeat size={16} aria-hidden /> Upcoming follow-ups</h2>
        {followUps.length === 0 ? (
          <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>None booked. A doctor books one by setting a follow-up date in the consultation; it then appears here, in the doctor&apos;s queue and in the patient portal.</p>
        ) : (
          <ul style={{ display: "grid", gap: 6, fontSize: 13 }}>
            {followUps.map((f) => (
              <li key={f.id}><strong>{formatDate(f.scheduledAt)} {formatDate(f.scheduledAt, "time")}</strong> · Dr. {f.doctor.user.profile?.firstName} {f.doctor.user.profile?.lastName} · <StatusBadge status={f.status} />{f.notes && !restricted ? <span style={{ color: "var(--text-tertiary)" }}> · {f.notes}</span> : null}</li>
            ))}
          </ul>
        )}
      </Card>

      <Card padding="0">
        <div style={{ padding: "16px 20px 0" }}><h2 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}><CalendarClock size={16} aria-hidden /> Visits</h2></div>
        <div className="table-wrapper">
          <table className="table">
            <thead><tr><th>Date</th><th>Type</th><th>Doctor</th><th>Status</th><th>Notes</th></tr></thead>
            <tbody>
              {p.appointments.length === 0 ? <tr><td colSpan={5} style={{ color: "var(--text-tertiary)" }}>No visits yet</td></tr> : p.appointments.map((a) => (
                <tr key={a.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{formatDate(a.scheduledAt)} {formatDate(a.scheduledAt, "time")}</td>
                  <td>{a.type === "FOLLOW_UP" ? <Badge variant="teal">Follow-up</Badge> : a.type.replace(/_/g, " ").toLowerCase()}</td>
                  <td>Dr. {a.doctor.user.profile?.firstName} {a.doctor.user.profile?.lastName}<div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>{a.doctor.specialization}</div></td>
                  <td><StatusBadge status={a.status} /></td>
                  <td style={{ fontSize: 13, maxWidth: 320 }}>{restricted ? <span style={{ color: "var(--text-tertiary)" }}>Restricted</span> : (a.diagnosis ?? a.symptoms ?? "—")}{a.followUpDate ? <div style={{ fontSize: 12, color: "var(--secondary)" }}>Follow-up {formatDate(a.followUpDate)}</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {!restricted && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(320px, 100%), 1fr))", gap: 16 }}>
        <Card>
          <h2 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}><FlaskConical size={16} aria-hidden /> Lab tests</h2>
          {p.labTests.length === 0 ? <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>No tests.</p> : (
            <ul style={{ display: "grid", gap: 8, fontSize: 13 }}>
              {p.labTests.map((l) => (
                <li key={l.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span>{l.testName}<span style={{ display: "block", fontSize: 11, color: "var(--text-tertiary)" }}>{l.testId} · {formatDate(l.createdAt)}{l.results ? ` · ${l.results}${l.unit ? ` ${l.unit}` : ""}` : ""}</span></span>
                  <StatusBadge status={l.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}><Pill size={16} aria-hidden /> Prescriptions</h2>
          {p.prescriptions.length === 0 ? <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>No prescriptions.</p> : (
            <ul style={{ display: "grid", gap: 8, fontSize: 13 }}>
              {p.prescriptions.map((rx) => (
                <li key={rx.id}>
                  <strong>{rx.prescriptionId}</strong> · {formatDate(rx.createdAt)} · <StatusBadge status={rx.status} />
                  {rx.diagnosis && <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{rx.diagnosis}</div>}
                  <div style={{ fontSize: 12 }}>{rx.items.map((i) => `${i.medicine.name} ${i.dosage}, ${i.frequency}, ${i.duration}`).join(" · ")}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>}
    </div>
  );
}
