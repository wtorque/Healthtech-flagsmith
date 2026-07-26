"use client";
import { Calendar, Plus, ChevronLeft, ChevronRight, Clock } from "lucide-react";

const appointments = [
  { time: "08:00", patient: "Sanjay Gupta", doctor: "Dr. Anita Mehta", type: "Consultation", room: "OPD-101", status: "Completed" },
  { time: "08:30", patient: "Meera Nair", doctor: "Dr. S. Patel", type: "Follow-Up", room: "OPD-102", status: "In Progress" },
  { time: "09:00", patient: "Arjun Khanna", doctor: "Dr. R. Gupta", type: "Specialist", room: "OPD-201", status: "Scheduled" },
  { time: "09:30", patient: "Sunita Desai", doctor: "Dr. V. Sharma", type: "Routine Checkup", room: "OPD-102", status: "Scheduled" },
  { time: "10:00", patient: "Prakash Iyer", doctor: "Dr. Anita Mehta", type: "Emergency", room: "ER-001", status: "Confirmed" },
  { time: "10:30", patient: "Deepa Pillai", doctor: "Dr. S. Patel", type: "Consultation", room: "OPD-101", status: "Scheduled" },
];

const statusStyle: Record<string, { bg: string; color: string }> = {
  Completed: { bg: "#DCFCE7", color: "#16A34A" },
  "In Progress": { bg: "#FEF3C7", color: "#D97706" },
  Scheduled: { bg: "#F3F4F6", color: "#374151" },
  Confirmed: { bg: "#DBEAFE", color: "#1D4ED8" },
  Cancelled: { bg: "#FEE2E2", color: "#DC2626" },
};

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const today = new Date().getDate();

export default function AppointmentsPage() {
  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1 className="page-title">Appointments</h1>
          <p className="page-subtitle">Schedule and manage patient appointments</p>
        </div>
        <button className="btn btn-primary btn-sm">
          <Plus size={14} /> New Appointment
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: "20px" }}>
        {/* Mini Calendar */}
        <div className="card" style={{ padding: "20px", height: "fit-content" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <h3 style={{ fontSize: "14px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)" }}>
              {new Date().toLocaleString("default", { month: "long", year: "numeric" })}
            </h3>
            <div style={{ display: "flex", gap: "4px" }}>
              <button className="btn btn-ghost btn-sm" style={{ padding: "4px" }}><ChevronLeft size={14} /></button>
              <button className="btn btn-ghost btn-sm" style={{ padding: "4px" }}><ChevronRight size={14} /></button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "4px", marginBottom: "8px" }}>
            {days.map(d => (
              <div key={d} style={{ textAlign: "center", fontSize: "11px", fontWeight: "600", color: "var(--text-tertiary)", padding: "4px 0" }}>{d}</div>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "4px" }}>
            {Array.from({ length: 35 }, (_, i) => {
              const day = i - new Date(new Date().getFullYear(), new Date().getMonth(), 1).getDay() + 1;
              const isToday = day === today;
              const isValid = day >= 1 && day <= 31;
              return (
                <button
                  key={i}
                  style={{
                    aspectRatio: "1",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: "8px",
                    fontSize: "12px",
                    fontWeight: isToday ? "700" : "400",
                    background: isToday ? "var(--primary)" : "transparent",
                    color: isToday ? "#fff" : isValid ? "var(--text-secondary)" : "transparent",
                    border: "none",
                    cursor: isValid ? "pointer" : "default",
                    fontFamily: "inherit",
                    transition: "all 150ms ease",
                  }}
                >
                  {isValid ? day : ""}
                </button>
              );
            })}
          </div>

          <div style={{ marginTop: "16px", paddingTop: "16px", borderTop: "1px solid var(--border-subtle)" }}>
            <p style={{ fontSize: "12px", fontWeight: "600", color: "var(--text-tertiary)", marginBottom: "10px" }}>TODAY'S SUMMARY</p>
            {[
              { label: "Total Scheduled", value: "48", color: "var(--text-primary)" },
              { label: "Completed", value: "12", color: "var(--success)" },
              { label: "Pending", value: "31", color: "var(--warning)" },
              { label: "Cancelled", value: "5", color: "var(--error)" },
            ].map(item => (
              <div key={item.label} style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                <span style={{ fontSize: "13px", color: "var(--text-secondary)" }}>{item.label}</span>
                <span style={{ fontSize: "13px", fontWeight: "700", color: item.color }}>{item.value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Appointment List */}
        <div className="card">
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border-subtle)" }}>
            <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)" }}>
              Today&apos;s Schedule
            </h3>
          </div>
          <div>
            {appointments.map((apt, i) => {
              const s = statusStyle[apt.status] || { bg: "#F3F4F6", color: "#374151" };
              return (
                <div
                  key={i}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "60px 1fr auto auto auto",
                    alignItems: "center",
                    gap: "16px",
                    padding: "16px 20px",
                    borderBottom: "1px solid var(--border-subtle)",
                    transition: "background 150ms ease",
                  }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "var(--surface-2)"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
                >
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: "13px", fontWeight: "700", color: "var(--text-primary)" }}>{apt.time}</div>
                    <div style={{ fontSize: "10px", color: "var(--text-tertiary)" }}>AM</div>
                  </div>
                  <div>
                    <div style={{ fontSize: "14px", fontWeight: "600", color: "var(--text-primary)" }}>{apt.patient}</div>
                    <div style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>{apt.doctor} · {apt.room}</div>
                  </div>
                  <span style={{ fontSize: "11px", padding: "3px 10px", borderRadius: "100px", background: "var(--surface-3)", color: "var(--text-secondary)", fontWeight: "600", whiteSpace: "nowrap" }}>
                    {apt.type}
                  </span>
                  <span style={{ padding: "3px 10px", borderRadius: "100px", fontSize: "11px", fontWeight: "600", background: s.bg, color: s.color, whiteSpace: "nowrap" }}>
                    {apt.status}
                  </span>
                  <button className="btn btn-ghost btn-sm">View</button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
