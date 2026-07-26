"use client";
import { FlaskConical, Plus, Clock, CheckCircle2, AlertCircle, XCircle } from "lucide-react";

const tests = [
  { id: "LAB-2024-0089", patient: "Priya Sharma", test: "Complete Blood Count (CBC)", doctor: "Dr. A. Mehta", status: "Completed", ordered: "21 Jul 09:00", result: "Normal", price: "₹850" },
  { id: "LAB-2024-0088", patient: "Mohammed Ali", test: "Lipid Profile", doctor: "Dr. V. Sharma", status: "Processing", ordered: "21 Jul 08:30", result: "Pending", price: "₹1,200" },
  { id: "LAB-2024-0087", patient: "Rajesh Kumar", test: "Liver Function Test (LFT)", doctor: "Dr. S. Patel", status: "Sample Collected", ordered: "21 Jul 08:00", result: "Pending", price: "₹1,500" },
  { id: "LAB-2024-0086", patient: "Anjali Singh", test: "Thyroid Profile (T3/T4/TSH)", doctor: "Dr. R. Gupta", status: "Ordered", ordered: "21 Jul 07:45", result: "Pending", price: "₹1,800" },
  { id: "LAB-2024-0085", patient: "Kavita Reddy", test: "HbA1c (Glycated Haemoglobin)", doctor: "Dr. A. Mehta", status: "Completed", ordered: "20 Jul 16:00", result: "Abnormal", price: "₹600" },
  { id: "LAB-2024-0084", patient: "Sunita Desai", test: "Urine Routine & Microscopy", doctor: "Dr. R. Gupta", status: "Cancelled", ordered: "20 Jul 14:30", result: "—", price: "₹300" },
];

const statusConfig: Record<string, { bg: string; color: string; icon: React.ElementType }> = {
  Ordered:          { bg: "#F3F4F6",  color: "#374151", icon: Clock },
  "Sample Collected": { bg: "#DBEAFE", color: "#1D4ED8", icon: FlaskConical },
  Processing:       { bg: "#FEF3C7",  color: "#D97706", icon: Clock },
  Completed:        { bg: "#DCFCE7",  color: "#16A34A", icon: CheckCircle2 },
  Cancelled:        { bg: "#FEE2E2",  color: "#DC2626", icon: XCircle },
};

const summaryStats = [
  { label: "Tests Today", value: "156", icon: <FlaskConical className="w-6 h-6" /> },
  { label: "Pending",     value: "34",  icon: <Clock className="w-6 h-6" /> },
  { label: "Completed",   value: "112", icon: <CheckCircle2 className="w-6 h-6" /> },
  { label: "Abnormal",    value: "8",   icon: <AlertCircle className="w-6 h-6" /> },
];

export default function LabPage() {
  return (
    <div className="animate-fadeIn">
      {/* Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Laboratory</h1>
          <p className="page-subtitle">Manage lab test orders, samples, and results</p>
        </div>
        <button className="btn btn-primary btn-sm">
          <Plus size={14} /> Order Test
        </button>
      </div>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "16px", marginBottom: "24px" }}>
        {summaryStats.map(s => (
          <div key={s.label} className="stat-card blue" style={{ padding: "20px" }}>
            <div style={{ marginBottom: "10px", color: "var(--primary)" }}>{s.icon}</div>
            <div style={{ fontSize: "26px", fontWeight: "800", fontFamily: "var(--font-manrope, Manrope)", color: "var(--text-primary)", letterSpacing: "-0.02em" }}>
              {s.value}
            </div>
            <div style={{ fontSize: "13px", color: "var(--text-tertiary)", marginTop: "4px" }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Tests Table */}
      <div className="table-wrapper">
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid var(--border-subtle)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope, Manrope)" }}>
            Today's Lab Orders
          </h3>
          <div style={{ display: "flex", gap: "8px" }}>
            {["All", "Ordered", "Processing", "Completed"].map(f => (
              <button
                key={f}
                style={{
                  padding: "4px 12px",
                  borderRadius: "100px",
                  border: "1px solid var(--border-default)",
                  background: f === "All" ? "var(--primary)" : "transparent",
                  color: f === "All" ? "#fff" : "var(--text-secondary)",
                  fontSize: "12px",
                  fontWeight: "600",
                  cursor: "pointer",
                  fontFamily: "inherit",
                  transition: "all 150ms ease",
                }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <table className="table">
          <thead>
            <tr>
              <th>Test ID</th>
              <th>Patient</th>
              <th>Test Name</th>
              <th>Ordered By</th>
              <th>Ordered At</th>
              <th>Price</th>
              <th>Result</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {tests.map(t => {
              const cfg = statusConfig[t.status] || { bg: "#F3F4F6", color: "#374151", icon: Clock };
              const StatusIcon = cfg.icon;
              return (
                <tr key={t.id}>
                  <td style={{ fontFamily: "monospace", fontSize: "12px", fontWeight: "600", color: "var(--primary)" }}>
                    {t.id}
                  </td>
                  <td>
                    <div style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)" }}>{t.patient}</div>
                  </td>
                  <td>
                    <div style={{ fontSize: "13px", color: "var(--text-secondary)", maxWidth: "220px" }}>{t.test}</div>
                  </td>
                  <td style={{ fontSize: "13px", fontWeight: "500" }}>{t.doctor}</td>
                  <td style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>{t.ordered}</td>
                  <td style={{ fontSize: "13px", fontWeight: "700" }}>{t.price}</td>
                  <td>
                    {t.result === "Normal" && (
                      <span style={{ fontSize: "12px", fontWeight: "600", color: "#16A34A", display: "flex", alignItems: "center", gap: "4px" }}>
                        <CheckCircle2 size={13} /> Normal
                      </span>
                    )}
                    {t.result === "Abnormal" && (
                      <span style={{ fontSize: "12px", fontWeight: "600", color: "#DC2626", display: "flex", alignItems: "center", gap: "4px" }}>
                        <AlertCircle size={13} /> Abnormal
                      </span>
                    )}
                    {(t.result === "Pending" || t.result === "—") && (
                      <span style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>{t.result}</span>
                    )}
                  </td>
                  <td>
                    <span
                      style={{
                        padding: "4px 10px", borderRadius: "100px", fontSize: "11px",
                        fontWeight: "600", background: cfg.bg, color: cfg.color,
                        display: "inline-flex", alignItems: "center", gap: "5px",
                      }}
                    >
                      <StatusIcon size={11} />
                      {t.status}
                    </span>
                  </td>
                  <td>
                    <button className="btn btn-secondary btn-sm">View</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
