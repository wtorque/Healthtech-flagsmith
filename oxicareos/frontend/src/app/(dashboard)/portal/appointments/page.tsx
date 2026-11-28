"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader, Skeleton, Card, Button, EmptyState } from "@/components/ui";
import { portalApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { doctorName, type DoctorSummary } from "@/types/portal";
import { EmergencyBanner, ErrorCard, Notice, StatusBadge, sectionTitle } from "@/components/portal/common";
import { matchDoctor, takeHandoff, type ConsultHandoff } from "@/lib/symptom/handoff";

interface Appointment {
  id: string;
  appointmentId: string;
  type: string;
  status: string;
  scheduledAt: string;
  symptoms?: string | null;
  diagnosis?: string | null;
  followUpDate?: string | null;
  followUpNotes?: string | null;
  cancelReason?: string | null;
  requestedByPatient: boolean;
  doctor: DoctorSummary;
}

function defaultTime() {
  const d = new Date(Date.now() + 86_400_000);
  d.setHours(10, 0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function RequestConsultation({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [doctors, setDoctors] = useState<DoctorSummary[]>([]);
  const [form, setForm] = useState({ doctorId: "", preferredAt: defaultTime(), type: "CONSULTATION", reason: "", shareRecords: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [emergency, setEmergency] = useState<string | null>(null);

  const [fromSymptomCheck, setFromSymptomCheck] = useState<ConsultHandoff | null>(null);

  useEffect(() => {
    // Summary from the public symptom check (sessionStorage, used once). The patient reviews it here.
    const handoff = takeHandoff();
    if (handoff) {
      setFromSymptomCheck(handoff); // eslint-disable-line react-hooks/set-state-in-effect -- one-time read of the hand-off
      setForm((f) => ({ ...f, reason: handoff.reason }));
    }
    portalApi
      .doctors()
      .then((r) => {
        const list = r.data as DoctorSummary[];
        setDoctors(list);
        const match = handoff ? matchDoctor(list, handoff.doctorType) : null;
        if (match) setForm((f) => (f.doctorId ? f : { ...f, doctorId: match.id }));
      })
      .catch(() => setError("Could not load doctors."));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setEmergency(null);
    if (!form.doctorId) return setError("Choose a doctor.");
    setBusy(true);
    try {
      const res = await portalApi.requestConsultation({ ...form, preferredAt: new Date(form.preferredAt).toISOString() });
      const data = res.data as { emergency: { guidance: string } | null };
      if (data.emergency) setEmergency(data.emergency.guidance);
      toast("success", res.message ?? "Consultation requested");
      setForm((f) => ({ ...f, reason: "" }));
      setFromSymptomCheck(null);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <h2 style={sectionTitle}>Request a consultation</h2>
      {emergency && <div style={{ marginBottom: 14 }}><EmergencyBanner guidance={emergency} /></div>}
      {fromSymptomCheck && (
        <div style={{ marginBottom: 14 }}>
          <Notice>
            We added the summary from your symptom check{fromSymptomCheck.urgency === "doctor_now" || fromSymptomCheck.urgency === "emergency" ? " — it suggested seeing a doctor today, so choose the earliest time" : ""}. Check it and change anything before you send.
          </Notice>
        </div>
      )}
      <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
          <div>
            <label className="label" htmlFor="doctor">Doctor</label>
            <select id="doctor" className="input" value={form.doctorId} onChange={(e) => setForm({ ...form, doctorId: e.target.value })} required>
              <option value="">Select a doctor</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {doctorName(d)} — {d.specialization}{d.consultationFee ? ` (₹${d.consultationFee})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="when">Preferred date & time</label>
            <input id="when" type="datetime-local" className="input" value={form.preferredAt} min={defaultTime().slice(0, 10) + "T00:00"} onChange={(e) => setForm({ ...form, preferredAt: e.target.value })} required />
          </div>
          <div>
            <label className="label" htmlFor="type">Visit type</label>
            <select id="type" className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="CONSULTATION">New consultation</option>
              <option value="FOLLOW_UP">Follow-up</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="reason">Reason for visit</label>
          <textarea id="reason" className="input" rows={fromSymptomCheck ? 6 : 3} minLength={3} maxLength={1000} required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Briefly describe your symptoms or what you want to discuss" style={{ resize: "vertical" }} />
        </div>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, color: "var(--text-secondary)" }}>
          <input type="checkbox" checked={form.shareRecords} onChange={(e) => setForm({ ...form, shareRecords: e.target.checked })} style={{ marginTop: 3 }} />
          <span>Share my medical history and reports with the doctors treating me. You can withdraw this anytime in Privacy &amp; Consent.</span>
        </label>
        <Notice>This is a request. The clinic confirms the final time. For emergencies call 112 or go to the nearest emergency department — do not use this form.</Notice>
        {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
        <div><Button type="submit" loading={busy}>Send request</Button></div>
      </form>
    </Card>
  );
}

export default function PatientAppointmentsPage() {
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setItems((await portalApi.appointments()).data as Appointment[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load appointments.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <PageHeader title="Appointments" subtitle="Request consultations and track your visits." />
      <RequestConsultation onDone={load} />
      <Card>
        <h2 style={sectionTitle}>My appointments</h2>
        {error ? (
          <ErrorCard message={error} onRetry={load} />
        ) : !items ? (
          <div style={{ display: "grid", gap: 8 }}>{[0, 1, 2].map((i) => <Skeleton key={i} height={52} />)}</div>
        ) : items.length === 0 ? (
          <EmptyState title="No appointments yet" description="Your requests and visits will appear here." />
        ) : (
          <div className="table-wrapper">
            <table className="table">
              <thead><tr><th>Date</th><th>Doctor</th><th>Type</th><th>Status</th><th>Outcome</th></tr></thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id}>
                    <td>{formatDate(a.scheduledAt)} {formatDate(a.scheduledAt, "time")}</td>
                    <td>{doctorName(a.doctor)}<div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{a.doctor.specialization}</div></td>
                    <td>{a.type.replace("_", " ").toLowerCase()}</td>
                    <td><StatusBadge status={a.status} /></td>
                    <td style={{ fontSize: 13, maxWidth: 280 }}>
                      {a.diagnosis ?? (a.cancelReason ? `Cancelled: ${a.cancelReason}` : "—")}
                      {a.followUpDate && <div style={{ fontSize: 12, color: "var(--secondary)" }}>Follow-up {formatDate(a.followUpDate)}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
