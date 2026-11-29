"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { appointmentApi, doctorApi, firstApiError, patientApi } from "@/lib/api";
import { getSessionUser } from "@/lib/session";
import { localDateInput } from "@/lib/utils";
import { Button, Card, PageHeader } from "@/components/ui";
import { useToast } from "@/components/ui/toast";

// Book an appointment. A doctor books only into their own diary (the API enforces this).

interface PatientOption { id: string; patientId: string; firstName: string; lastName: string }
interface DoctorOption { id: string; specialization: string; user: { id: string; profile: { firstName: string; lastName: string } | null } }

const TYPES = ["CONSULTATION", "FOLLOW_UP", "EMERGENCY", "ROUTINE_CHECKUP", "SPECIALIST", "PROCEDURE", "LAB_TEST", "RADIOLOGY"];
/** 08:00 to 20:30 in half-hour steps. */
const SLOTS = Array.from({ length: 26 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

export default function NewAppointmentPage() {
  const router = useRouter();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [isDoctor, setIsDoctor] = useState(false);
  const [form, setForm] = useState({ patientId: "", doctorId: "", date: "", time: "", type: "CONSULTATION", symptoms: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    const me = getSessionUser();
    doctorApi
      .list()
      .then((r) => {
        const all = r.data as DoctorOption[];
        if (me?.role !== "DOCTOR") return setDoctors(all);
        const own = all.filter((d) => d.user.id === me.id);
        setIsDoctor(true);
        setDoctors(own);
        if (own[0]) setForm((f) => ({ ...f, doctorId: own[0].id }));
      })
      .catch((e) => setError(firstApiError(e, "Could not load doctors.")));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      patientApi.list({ search: q || undefined, limit: 50 }).then((r) => setPatients(r.data as PatientOption[])).catch(() => setPatients([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const at = new Date(`${form.date}T${form.time}:00`);
    if (at.getTime() < Date.now()) return setError("That time has already passed. Choose a future time.");
    setBusy(true);
    setError("");
    try {
      await appointmentApi.create({
        patientId: form.patientId,
        doctorId: form.doctorId,
        scheduledAt: at.toISOString(),
        type: form.type,
        symptoms: form.symptoms.trim() || undefined,
      });
      toast("success", "Appointment booked");
      router.push("/appointments");
    } catch (err) {
      setError(firstApiError(err, "Could not book the appointment."));
      setBusy(false);
    }
  };

  return (
    <div className="animate-fadeIn" style={{ maxWidth: 720, margin: "0 auto", display: "grid", gap: 16 }}>
      <Link href="/appointments" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--primary)" }}><ArrowLeft size={14} aria-hidden /> Appointments</Link>
      <PageHeader title="New appointment" subtitle="Book a patient with a doctor" />
      <Card>
        <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
          <label className="label">Find patient<input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, patient ID or phone" /></label>
          <label className="label">Patient *
            <select className="input" required value={form.patientId} onChange={(e) => set({ patientId: e.target.value })}>
              <option value="">Select a patient</option>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientId})</option>)}
            </select>
          </label>
          <label className="label">Doctor *
            <select className="input" required disabled={isDoctor} value={form.doctorId} onChange={(e) => set({ doctorId: e.target.value })}>
              <option value="">Select a doctor</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>Dr. {d.user.profile?.firstName} {d.user.profile?.lastName} · {d.specialization}</option>)}
            </select>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
            <label className="label">Date *<input className="input" type="date" required min={localDateInput()} value={form.date} onChange={(e) => set({ date: e.target.value })} /></label>
            <label className="label">Time *
              <select className="input" required value={form.time} onChange={(e) => set({ time: e.target.value })}>
                <option value="">Select a time</option>
                {SLOTS.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label className="label">Type
              <select className="input" value={form.type} onChange={(e) => set({ type: e.target.value })}>
                {TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ").toLowerCase()}</option>)}
              </select>
            </label>
          </div>
          <label className="label">Reason for visit<textarea className="input" rows={3} maxLength={2000} value={form.symptoms} onChange={(e) => set({ symptoms: e.target.value })} /></label>
          {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Link href="/appointments" className="btn btn-secondary">Cancel</Link>
            <Button type="submit" loading={busy}>Book appointment</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
