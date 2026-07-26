"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Calendar, Clock, User, Stethoscope, CheckCircle, AlertCircle } from "lucide-react";
import Link from "next/link";
import { appointmentApi, patientApi, doctorApi } from "@/lib/api";

const APPOINTMENT_TYPES = ["CONSULTATION", "FOLLOW_UP", "EMERGENCY", "ROUTINE_CHECKUP", "SPECIALIST", "PROCEDURE", "LAB_TEST"];

export default function NewAppointmentPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [patientSearch, setPatientSearch] = useState("");
  const [doctorSearch, setDoctorSearch] = useState("");
  const [fetchingPatients, setFetchingPatients] = useState(false);
  const [fetchingDoctors, setFetchingDoctors] = useState(false);

  const [form, setForm] = useState({
    patientId: "", doctorId: "", date: "", time: "",
    type: "CONSULTATION", notes: "", priority: "NORMAL",
  });

  const set = (key: string, val: string) => setForm(f => ({ ...f, [key]: val }));

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        setFetchingPatients(true);
        const res = await patientApi.list({ search: patientSearch, limit: 20 }) as any;
        if (res.success) setPatients(res.data || []);
      } catch { setPatients([]); } finally { setFetchingPatients(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [patientSearch]);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        setFetchingDoctors(true);
        const res = await doctorApi.list({ search: doctorSearch }) as any;
        if (res.success) setDoctors(res.data || []);
      } catch { setDoctors([]); } finally { setFetchingDoctors(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [doctorSearch]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patientId || !form.doctorId || !form.date || !form.time) {
      setError("Please select patient, doctor, date, and time.");
      return;
    }
    try {
      setLoading(true);
      setError("");
      const scheduledAt = new Date(`${form.date}T${form.time}:00`).toISOString();
      const res = await appointmentApi.create({
        patientId: form.patientId,
        doctorId: form.doctorId,
        scheduledAt,
        type: form.type,
        notes: form.notes || undefined,
        priority: form.priority,
      }) as any;
      if (res.success) {
        setSuccess(true);
        setTimeout(() => router.push("/appointments"), 2000);
      }
    } catch (err: any) {
      setError(err.message || "Failed to create appointment.");
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="animate-fadeIn" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh", flexDirection: "column", gap: "16px" }}>
        <div style={{ width: "64px", height: "64px", borderRadius: "50%", background: "#DCFCE7", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <CheckCircle size={32} color="#16A34A" />
        </div>
        <h2 style={{ fontSize: "22px", fontWeight: "800", color: "var(--text-primary)", fontFamily: "var(--font-manrope)" }}>Appointment Booked!</h2>
        <p style={{ color: "var(--text-secondary)", fontSize: "14px" }}>Redirecting to appointments...</p>
      </div>
    );
  }

  const inputStyle: React.CSSProperties = {
    width: "100%", padding: "10px 12px", borderRadius: "8px",
    border: "1.5px solid var(--border)", background: "var(--bg-secondary)",
    color: "var(--text-primary)", fontSize: "14px", outline: "none", boxSizing: "border-box",
  };
  const labelStyle: React.CSSProperties = {
    fontSize: "12px", fontWeight: "600", color: "var(--text-secondary)",
    marginBottom: "6px", display: "block", textTransform: "uppercase", letterSpacing: "0.04em",
  };

  const selectedPatient = patients.find(p => p.id === form.patientId);
  const selectedDoctor = doctors.find(d => d.id === form.doctorId);

  // Generate time slots
  const timeSlots = Array.from({ length: 24 }, (_, h) =>
    [":00", ":30"].map(m => `${String(h).padStart(2, "0")}${m}`)
  ).flat();

  return (
    <div className="animate-fadeIn" style={{ maxWidth: "720px", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "28px" }}>
        <Link href="/appointments" style={{ display: "flex", alignItems: "center", justifyContent: "center", width: "36px", height: "36px", borderRadius: "8px", border: "1.5px solid var(--border)", background: "var(--bg-secondary)", color: "var(--text-secondary)", textDecoration: "none" }}>
          <ArrowLeft size={16} />
        </Link>
        <div>
          <h1 style={{ fontSize: "22px", fontWeight: "800", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", margin: 0 }}>New Appointment</h1>
          <p style={{ fontSize: "13px", color: "var(--text-tertiary)", margin: 0 }}>Schedule a patient appointment with a doctor</p>
        </div>
      </div>

      {error && (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "12px 16px", background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: "8px", marginBottom: "20px", color: "#DC2626", fontSize: "14px" }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div style={{ background: "var(--bg-secondary)", borderRadius: "12px", border: "1px solid var(--border)", padding: "24px", marginBottom: "16px" }}>
          <h3 style={{ fontSize: "14px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", marginBottom: "18px", display: "flex", alignItems: "center", gap: "8px" }}>
            <User size={15} color="var(--primary)" /> Select Patient
          </h3>
          <div style={{ marginBottom: "12px" }}>
            <label style={labelStyle}>Search Patient *</label>
            <input style={inputStyle} placeholder="Type name or ID..." value={patientSearch} onChange={e => setPatientSearch(e.target.value)} />
          </div>
          {fetchingPatients && <div style={{ fontSize: "12px", color: "var(--text-tertiary)", marginBottom: "8px" }}>Searching...</div>}
          {patients.length > 0 && (
            <div style={{ border: "1px solid var(--border)", borderRadius: "8px", overflow: "hidden", maxHeight: "180px", overflowY: "auto" }}>
              {patients.map(p => (
                <div key={p.id} onClick={() => { set("patientId", p.id); setPatientSearch(`${p.firstName} ${p.lastName}`); }}
                  style={{ padding: "10px 14px", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px", background: form.patientId === p.id ? "var(--primary-muted)" : "var(--bg-primary)", borderBottom: "1px solid var(--border)", transition: "background 0.15s" }}>
                  <div>
                    <div style={{ fontWeight: "600", color: "var(--text-primary)" }}>{p.firstName} {p.lastName}</div>
                    <div style={{ color: "var(--text-tertiary)", fontSize: "11px" }}>{p.patientId} · {p.phone}</div>
                  </div>
                  {form.patientId === p.id && <CheckCircle size={14} color="var(--primary)" />}
                </div>
              ))}
            </div>
          )}
          {selectedPatient && (
            <div style={{ marginTop: "8px", padding: "8px 12px", background: "var(--primary-muted)", borderRadius: "6px", fontSize: "12px", color: "var(--primary)", fontWeight: "600" }}>
              ✓ {selectedPatient.firstName} {selectedPatient.lastName} selected
            </div>
          )}
        </div>

        <div style={{ background: "var(--bg-secondary)", borderRadius: "12px", border: "1px solid var(--border)", padding: "24px", marginBottom: "16px" }}>
          <h3 style={{ fontSize: "14px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", marginBottom: "18px", display: "flex", alignItems: "center", gap: "8px" }}>
            <Stethoscope size={15} color="var(--primary)" /> Select Doctor
          </h3>
          <div style={{ marginBottom: "12px" }}>
            <label style={labelStyle}>Search Doctor *</label>
            <input style={inputStyle} placeholder="Type doctor name or specialty..." value={doctorSearch} onChange={e => setDoctorSearch(e.target.value)} />
          </div>
          {fetchingDoctors && <div style={{ fontSize: "12px", color: "var(--text-tertiary)", marginBottom: "8px" }}>Searching...</div>}
          {doctors.length > 0 && (
            <div style={{ border: "1px solid var(--border)", borderRadius: "8px", overflow: "hidden", maxHeight: "180px", overflowY: "auto" }}>
              {doctors.map(d => (
                <div key={d.id} onClick={() => { set("doctorId", d.id); setDoctorSearch(d.user?.profile ? `Dr. ${d.user.profile.firstName} ${d.user.profile.lastName}` : d.id); }}
                  style={{ padding: "10px 14px", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px", background: form.doctorId === d.id ? "var(--primary-muted)" : "var(--bg-primary)", borderBottom: "1px solid var(--border)", transition: "background 0.15s" }}>
                  <div>
                    <div style={{ fontWeight: "600", color: "var(--text-primary)" }}>Dr. {d.user?.profile?.firstName} {d.user?.profile?.lastName}</div>
                    <div style={{ color: "var(--text-tertiary)", fontSize: "11px" }}>{d.specialization} · {d.department?.name}</div>
                  </div>
                  {form.doctorId === d.id && <CheckCircle size={14} color="var(--primary)" />}
                </div>
              ))}
            </div>
          )}
          {selectedDoctor && (
            <div style={{ marginTop: "8px", padding: "8px 12px", background: "var(--primary-muted)", borderRadius: "6px", fontSize: "12px", color: "var(--primary)", fontWeight: "600" }}>
              ✓ {doctorSearch} selected
            </div>
          )}
        </div>

        <div style={{ background: "var(--bg-secondary)", borderRadius: "12px", border: "1px solid var(--border)", padding: "24px", marginBottom: "16px" }}>
          <h3 style={{ fontSize: "14px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)", marginBottom: "18px", display: "flex", alignItems: "center", gap: "8px" }}>
            <Calendar size={15} color="var(--primary)" /> Schedule Details
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "16px" }}>
            <div><label style={labelStyle}>Date *</label><input type="date" style={inputStyle} value={form.date} onChange={e => set("date", e.target.value)} min={new Date().toISOString().split("T")[0]} required /></div>
            <div><label style={labelStyle}>Time *</label>
              <select style={inputStyle} value={form.time} onChange={e => set("time", e.target.value)} required>
                <option value="">Select time...</option>
                {timeSlots.filter(t => { const h = parseInt(t.split(":")[0]); return h >= 8 && h <= 20; }).map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "16px" }}>
            <div><label style={labelStyle}>Appointment Type *</label>
              <select style={inputStyle} value={form.type} onChange={e => set("type", e.target.value)}>
                {APPOINTMENT_TYPES.map(t => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
              </select>
            </div>
            <div><label style={labelStyle}>Priority</label>
              <select style={inputStyle} value={form.priority} onChange={e => set("priority", e.target.value)}>
                <option value="NORMAL">Normal</option>
                <option value="URGENT">Urgent</option>
                <option value="EMERGENCY">Emergency</option>
              </select>
            </div>
          </div>
          <div><label style={labelStyle}>Notes / Reason for Visit</label>
            <textarea style={{ ...inputStyle, minHeight: "80px", resize: "vertical" }} value={form.notes} onChange={e => set("notes", e.target.value)} placeholder="Describe the reason for visit or any special notes..." />
          </div>
        </div>

        <div style={{ display: "flex", gap: "12px", justifyContent: "flex-end" }}>
          <Link href="/appointments" className="btn btn-secondary">Cancel</Link>
          <button type="submit" className="btn btn-primary" disabled={loading} style={{ minWidth: "180px" }}>
            {loading ? "Booking..." : "✓ Book Appointment"}
          </button>
        </div>
      </form>
    </div>
  );
}
