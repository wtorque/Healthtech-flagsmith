"use client";
import { CreditCard, TrendingUp, DollarSign, AlertCircle } from "lucide-react";

const bills = [
  { id: "BILL-2024-0241", patient: "Priya Sharma", amount: 45000, paid: 45000, status: "Paid", date: "21 Jul 2024", type: "Surgery" },
  { id: "BILL-2024-0240", patient: "Rajesh Kumar", amount: 12500, paid: 0, status: "Pending", date: "21 Jul 2024", type: "Consultation" },
  { id: "BILL-2024-0239", patient: "Mohammed Ali", amount: 78000, paid: 40000, status: "Partially Paid", date: "20 Jul 2024", type: "Admission" },
  { id: "BILL-2024-0238", patient: "Anjali Singh", amount: 5500, paid: 0, status: "Overdue", date: "15 Jul 2024", type: "Lab Tests" },
  { id: "BILL-2024-0237", patient: "Kavita Reddy", amount: 22000, paid: 22000, status: "Paid", date: "19 Jul 2024", type: "Pharmacy" },
];

const statusStyle: Record<string, { bg: string; color: string }> = {
  "Paid": { bg: "#DCFCE7", color: "#16A34A" },
  "Pending": { bg: "#FEF3C7", color: "#D97706" },
  "Partially Paid": { bg: "#DBEAFE", color: "#1D4ED8" },
  "Overdue": { bg: "#FEE2E2", color: "#DC2626" },
};

export default function BillingPage() {
  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1 className="page-title">Billing</h1>
          <p className="page-subtitle">Manage patient invoices and payment processing</p>
        </div>
        <button className="btn btn-primary btn-sm">+ Create Bill</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "16px", marginBottom: "24px" }}>
        {[
          { label: "Total Revenue", value: "₹40.2L", change: "+8.4%", color: "green", icon: DollarSign },
          { label: "Collected Today", value: "₹3.8L", change: "+12%", color: "blue", icon: TrendingUp },
          { label: "Pending Dues", value: "₹6.2L", change: "24 bills", color: "orange", icon: CreditCard },
          { label: "Overdue Bills", value: "₹1.1L", change: "6 bills", color: "red", icon: AlertCircle },
        ].map(s => {
          const Icon = s.icon;
          return (
            <div key={s.label} className={`stat-card ${s.color}`} style={{ padding: "20px" }}>
              <Icon size={20} style={{ marginBottom: "12px", opacity: 0.7 }} />
              <div style={{ fontSize: "22px", fontWeight: "800", fontFamily: "var(--font-manrope)", color: "var(--text-primary)" }}>{s.value}</div>
              <div style={{ fontSize: "13px", color: "var(--text-tertiary)", marginTop: "2px" }}>{s.label}</div>
              <div style={{ fontSize: "12px", fontWeight: "600", color: s.color === "red" ? "var(--error)" : "var(--success)", marginTop: "8px" }}>{s.change}</div>
            </div>
          );
        })}
      </div>

      <div className="table-wrapper">
        <table className="table">
          <thead>
            <tr>
              <th>Bill ID</th>
              <th>Patient</th>
              <th>Type</th>
              <th>Amount</th>
              <th>Paid</th>
              <th>Balance</th>
              <th>Date</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {bills.map(b => {
              const s = statusStyle[b.status] || { bg: "#F3F4F6", color: "#374151" };
              return (
                <tr key={b.id}>
                  <td style={{ fontSize: "13px", fontFamily: "monospace", color: "var(--primary)", fontWeight: "600" }}>{b.id}</td>
                  <td style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)" }}>{b.patient}</td>
                  <td><span className="badge badge-gray">{b.type}</span></td>
                  <td style={{ fontSize: "13px", fontWeight: "700" }}>₹{b.amount.toLocaleString()}</td>
                  <td style={{ fontSize: "13px", color: "var(--success)", fontWeight: "600" }}>₹{b.paid.toLocaleString()}</td>
                  <td style={{ fontSize: "13px", color: b.amount - b.paid > 0 ? "var(--error)" : "var(--text-tertiary)", fontWeight: "600" }}>
                    ₹{(b.amount - b.paid).toLocaleString()}
                  </td>
                  <td style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>{b.date}</td>
                  <td>
                    <span style={{ padding: "3px 10px", borderRadius: "100px", fontSize: "11px", fontWeight: "600", background: s.bg, color: s.color }}>
                      {b.status}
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
