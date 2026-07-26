"use client";
import { Stethoscope, Star, Phone, Clock, Users, CheckCircle, Building, Calendar } from "lucide-react";

const doctors = [
  { name: "Dr. Anita Mehta", specialty: "Cardiologist", dept: "Cardiology", exp: "15 yrs", patients: 1240, rating: 4.9, status: "Available", fee: "₹800", phone: "+91 98765 00001" },
  { name: "Dr. Suresh Patel", specialty: "Orthopedic Surgeon", dept: "Orthopedics", exp: "12 yrs", patients: 980, rating: 4.8, status: "In Clinic", fee: "₹600", phone: "+91 98765 00002" },
  { name: "Dr. Rekha Gupta", specialty: "Pediatrician", dept: "Pediatrics", exp: "10 yrs", patients: 1560, rating: 4.9, status: "Available", fee: "₹500", phone: "+91 98765 00003" },
  { name: "Dr. Vijay Sharma", specialty: "Neurologist", dept: "Neurology", exp: "18 yrs", patients: 870, rating: 4.7, status: "On Leave", fee: "₹1000", phone: "+91 98765 00004" },
  { name: "Dr. Priya Nair", specialty: "Gynecologist", dept: "Gynecology", exp: "8 yrs", patients: 1120, rating: 4.8, status: "Available", fee: "₹700", phone: "+91 98765 00005" },
  { name: "Dr. Arun Iyer", specialty: "Dermatologist", dept: "Dermatology", exp: "9 yrs", patients: 890, rating: 4.6, status: "In Clinic", fee: "₹500", phone: "+91 98765 00006" },
];

const statusStyle: Record<string, { bg: string; color: string }> = {
  Available: { bg: "#DCFCE7", color: "#16A34A" },
  "In Clinic": { bg: "#DBEAFE", color: "#1D4ED8" },
  "On Leave": { bg: "#FEE2E2", color: "#DC2626" },
};

export default function DoctorsPage() {
  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1 className="page-title">Doctors & Staff</h1>
          <p className="page-subtitle">Manage medical staff, schedules, and specializations</p>
        </div>
        <button className="btn btn-primary btn-sm">+ Add Doctor</button>
      </div>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "16px", marginBottom: "24px" }}>
        {[
          { label: "Total Doctors", value: "87", icon: <Users className="w-6 h-6" /> },
          { label: "Available Now", value: "64", icon: <CheckCircle className="w-6 h-6" /> },
          { label: "In Clinic", value: "18", icon: <Building className="w-6 h-6" /> },
          { label: "On Leave", value: "5", icon: <Calendar className="w-6 h-6" /> },
        ].map(s => (
          <div key={s.label} className="stat-card blue" style={{ padding: "20px" }}>
            <div style={{ marginBottom: "8px", color: "var(--primary)" }}>{s.icon}</div>
            <div style={{ fontSize: "22px", fontWeight: "800", fontFamily: "var(--font-manrope)", color: "var(--text-primary)" }}>{s.value}</div>
            <div style={{ fontSize: "13px", color: "var(--text-tertiary)", marginTop: "2px" }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Doctors Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: "16px" }}>
        {doctors.map((doc) => {
          const s = statusStyle[doc.status] || { bg: "#F3F4F6", color: "#374151" };
          return (
            <div key={doc.name} className="card" style={{ padding: "24px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "16px" }}>
                <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                  <div className="avatar-placeholder" style={{ width: "48px", height: "48px", fontSize: "16px", background: "var(--primary-muted)", color: "var(--primary)" }}>
                    {doc.name.split(" ").filter(w => w.startsWith("Dr.") === false).map(n => n[0]).join("").slice(0, 2)}
                  </div>
                  <div>
                    <div style={{ fontSize: "14px", fontWeight: "700", color: "var(--text-primary)" }}>{doc.name}</div>
                    <div style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>{doc.specialty}</div>
                  </div>
                </div>
                <span style={{ padding: "3px 10px", borderRadius: "100px", fontSize: "11px", fontWeight: "600", background: s.bg, color: s.color }}>
                  {doc.status}
                </span>
              </div>

              <div style={{ display: "flex", gap: "16px", marginBottom: "16px" }}>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-tertiary)", fontWeight: "500" }}>DEPARTMENT</div>
                  <div style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)", marginTop: "2px" }}>{doc.dept}</div>
                </div>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-tertiary)", fontWeight: "500" }}>EXPERIENCE</div>
                  <div style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)", marginTop: "2px" }}>{doc.exp}</div>
                </div>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-tertiary)", fontWeight: "500" }}>FEE</div>
                  <div style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)", marginTop: "2px" }}>{doc.fee}</div>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "14px", borderTop: "1px solid var(--border-subtle)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                  <Star size={13} color="#F59E0B" fill="#F59E0B" />
                  <span style={{ fontSize: "13px", fontWeight: "700", color: "var(--text-primary)" }}>{doc.rating}</span>
                  <span style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>· {doc.patients} patients</span>
                </div>
                <button className="btn btn-secondary btn-sm">View Profile</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
