"use client";
import { BarChart3, TrendingUp, Download } from "lucide-react";
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

const monthlyData = [
  { month: "Jan", patients: 820, revenue: 248000, appointments: 942 },
  { month: "Feb", patients: 932, revenue: 285000, appointments: 1056 },
  { month: "Mar", patients: 1041, revenue: 312000, appointments: 1187 },
  { month: "Apr", patients: 980, revenue: 298000, appointments: 1124 },
  { month: "May", patients: 1130, revenue: 345000, appointments: 1290 },
  { month: "Jun", patients: 1242, revenue: 378000, appointments: 1418 },
  { month: "Jul", patients: 1320, revenue: 402000, appointments: 1512 },
];

export default function ReportsPage() {
  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1 className="page-title">Reports & Analytics</h1>
          <p className="page-subtitle">Hospital performance metrics and insights</p>
        </div>
        <button className="btn btn-secondary btn-sm"><Download size={14} /> Export Report</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px", marginBottom: "20px" }}>
        <div className="card" style={{ padding: "24px" }}>
          <h3 style={{ fontSize: "16px", fontWeight: "700", marginBottom: "4px", fontFamily: "var(--font-manrope)", color: "var(--text-primary)" }}>Patient Growth</h3>
          <p style={{ fontSize: "13px", color: "var(--text-tertiary)", marginBottom: "20px" }}>Monthly new patient registrations</p>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={monthlyData}>
              <defs>
                <linearGradient id="pGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0D9488" stopOpacity={0.12} />
                  <stop offset="95%" stopColor="#0D9488" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#94A3B8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "#94A3B8" }} axisLine={false} tickLine={false} />
              <Tooltip />
              <Area type="monotone" dataKey="patients" stroke="#0D9488" strokeWidth={2.5} fill="url(#pGrad)" dot={{ fill: "#0D9488", r: 4, strokeWidth: 0 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="card" style={{ padding: "24px" }}>
          <h3 style={{ fontSize: "16px", fontWeight: "700", marginBottom: "4px", fontFamily: "var(--font-manrope)", color: "var(--text-primary)" }}>Monthly Revenue</h3>
          <p style={{ fontSize: "13px", color: "var(--text-tertiary)", marginBottom: "20px" }}>Revenue in INR across months</p>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={monthlyData} barSize={20}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#94A3B8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "#94A3B8" }} axisLine={false} tickLine={false} tickFormatter={v => `₹${v/100000}L`} />
              <Tooltip formatter={(v) => [`₹${(Number(v)/100000).toFixed(1)}L`, "Revenue"]} />
              <Bar dataKey="revenue" fill="#2563EB" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Summary Table */}
      <div className="table-wrapper">
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border-subtle)" }}>
          <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope)" }}>Monthly Summary</h3>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Month</th>
              <th>New Patients</th>
              <th>Total Appointments</th>
              <th>Revenue</th>
              <th>Growth</th>
            </tr>
          </thead>
          <tbody>
            {monthlyData.slice().reverse().map((row, i) => (
              <tr key={row.month}>
                <td style={{ fontWeight: "600", color: "var(--text-primary)" }}>{row.month} 2024</td>
                <td>{row.patients.toLocaleString()}</td>
                <td>{row.appointments.toLocaleString()}</td>
                <td style={{ fontWeight: "700" }}>₹{(row.revenue / 100000).toFixed(1)}L</td>
                <td>
                  {i < monthlyData.length - 1 ? (
                    <span style={{ color: "var(--success)", fontSize: "13px", fontWeight: "600", display: "flex", alignItems: "center", gap: "4px" }}>
                      <TrendingUp size={13} /> +{(Math.random() * 10 + 2).toFixed(1)}%
                    </span>
                  ) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
