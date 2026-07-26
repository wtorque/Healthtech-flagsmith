"use client";
import { Pill, AlertTriangle } from "lucide-react";

const medicines = [
  { name: "Amoxicillin 500mg", category: "Antibiotic", stock: 45, reorder: 100, price: "₹12", expiry: "Mar 2025", status: "Low Stock" },
  { name: "Metformin 850mg", category: "Antidiabetic", stock: 320, reorder: 100, price: "₹8", expiry: "Jun 2025", status: "In Stock" },
  { name: "Atorvastatin 20mg", category: "Lipid Lowering", stock: 180, reorder: 100, price: "₹25", expiry: "Dec 2024", status: "In Stock" },
  { name: "Paracetamol 500mg", category: "Analgesic", stock: 12, reorder: 200, price: "₹5", expiry: "Aug 2025", status: "Critical" },
  { name: "Omeprazole 20mg", category: "Antacid", stock: 250, reorder: 100, price: "₹18", expiry: "Apr 2025", status: "In Stock" },
  { name: "Azithromycin 500mg", category: "Antibiotic", stock: 80, reorder: 100, price: "₹45", expiry: "Jan 2025", status: "In Stock" },
];

const statusStyle: Record<string, { bg: string; color: string }> = {
  "In Stock": { bg: "#DCFCE7", color: "#16A34A" },
  "Low Stock": { bg: "#FEF3C7", color: "#D97706" },
  "Critical": { bg: "#FEE2E2", color: "#DC2626" },
  "Out of Stock": { bg: "#F3F4F6", color: "#374151" },
};

export default function PharmacyPage() {
  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1 className="page-title">Pharmacy</h1>
          <p className="page-subtitle">Medicine inventory and stock management</p>
        </div>
        <button className="btn btn-primary btn-sm">+ Add Medicine</button>
      </div>

      {/* Alert for critical stock */}
      <div style={{ padding: "14px 18px", background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: "12px", display: "flex", alignItems: "center", gap: "10px", marginBottom: "20px" }}>
        <AlertTriangle size={18} color="#D97706" />
        <p style={{ fontSize: "13px", fontWeight: "600", color: "#92400E" }}>
          2 medicines are critically low on stock. Immediate reorder required.
        </p>
        <button className="btn btn-sm" style={{ marginLeft: "auto", background: "#D97706", color: "#fff", border: "none" }}>Reorder Now</button>
      </div>

      <div className="table-wrapper">
        <table className="table">
          <thead>
            <tr>
              <th>Medicine</th>
              <th>Category</th>
              <th>Stock</th>
              <th>Reorder Level</th>
              <th>Unit Price</th>
              <th>Expiry</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {medicines.map((m) => {
              const s = statusStyle[m.status] || { bg: "#F3F4F6", color: "#374151" };
              const stockPct = Math.min(100, (m.stock / m.reorder) * 100);
              return (
                <tr key={m.name}>
                  <td style={{ fontWeight: "600", color: "var(--text-primary)", fontSize: "14px" }}>{m.name}</td>
                  <td><span className="badge badge-gray">{m.category}</span></td>
                  <td>
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <span style={{ fontSize: "14px", fontWeight: "700" }}>{m.stock}</span>
                      <div style={{ width: "80px", height: "4px", background: "var(--surface-3)", borderRadius: "2px" }}>
                        <div style={{ width: `${stockPct}%`, height: "100%", borderRadius: "2px", background: stockPct < 30 ? "#DC2626" : stockPct < 60 ? "#D97706" : "#16A34A" }} />
                      </div>
                    </div>
                  </td>
                  <td style={{ fontSize: "13px", color: "var(--text-tertiary)" }}>{m.reorder} units</td>
                  <td style={{ fontSize: "13px", fontWeight: "600" }}>{m.price}</td>
                  <td style={{ fontSize: "13px", color: "var(--text-tertiary)" }}>{m.expiry}</td>
                  <td>
                    <span style={{ padding: "3px 10px", borderRadius: "100px", fontSize: "11px", fontWeight: "600", background: s.bg, color: s.color }}>
                      {m.status}
                    </span>
                  </td>
                  <td>
                    <button className="btn btn-secondary btn-sm">Update Stock</button>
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
