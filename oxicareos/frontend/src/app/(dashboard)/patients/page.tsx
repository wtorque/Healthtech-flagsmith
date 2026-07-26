"use client";
import { useEffect, useState } from "react";
import { Users, Plus, Search, Filter, Download } from "lucide-react";
import Link from "next/link";
import { patientApi } from "@/lib/api";
import { calculateAge } from "@/lib/utils";

const mockPatients = [
  { id: "HOS-2024-0127", name: "Priya Sharma", age: 34, gender: "Female", phone: "+91 98765 43210", doctor: "Dr. Anita Mehta", status: "Admitted", bloodGroup: "B+" },
  { id: "HOS-2024-0126", name: "Rajesh Kumar", age: 56, gender: "Male", phone: "+91 87654 32109", doctor: "Dr. Suresh Patel", status: "Discharged", bloodGroup: "O+" },
  { id: "HOS-2024-0125", name: "Anjali Singh", age: 28, gender: "Female", phone: "+91 76543 21098", doctor: "Dr. Rekha Gupta", status: "Scheduled", bloodGroup: "A+" },
  { id: "HOS-2024-0124", name: "Mohammed Ali", age: 67, gender: "Male", phone: "+91 65432 10987", doctor: "Dr. Vijay Sharma", status: "In Progress", bloodGroup: "AB-" },
  { id: "HOS-2024-0123", name: "Kavita Reddy", age: 41, gender: "Female", phone: "+91 54321 09876", doctor: "Dr. Anita Mehta", status: "Completed", bloodGroup: "A-" },
];

const statusStyle: Record<string, { bg: string; color: string }> = {
  Admitted: { bg: "#DBEAFE", color: "#1D4ED8" },
  Discharged: { bg: "#DCFCE7", color: "#16A34A" },
  Scheduled: { bg: "#F3F4F6", color: "#374151" },
  "In Progress": { bg: "#FEF3C7", color: "#D97706" },
  Completed: { bg: "#CCFBF1", color: "#0F766E" },
};

export default function PatientsPage() {
  const [patients, setPatients] = useState(mockPatients);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchPatients = async () => {
      try {
        setLoading(true);
        const res = await patientApi.list({ search });
        if (res.success && Array.isArray(res.data)) {
          const formatted = res.data.map((p: any) => ({
            id: p.patientId,
            name: `${p.firstName} ${p.lastName}`,
            age: calculateAge(p.dateOfBirth),
            gender: p.gender === "MALE" ? "Male" : "Female",
            phone: p.phone,
            doctor: p.doctor?.user?.profile 
              ? `Dr. ${p.doctor.user.profile.firstName} ${p.doctor.user.profile.lastName}` 
              : "Unassigned",
            status: p.isActive ? "Admitted" : "Discharged",
            bloodGroup: p.bloodGroup?.replace("_POS", "+").replace("_NEG", "-") || "O+",
          }));
          setPatients(formatted.length > 0 ? formatted : mockPatients.filter(item => 
            item.name.toLowerCase().includes(search.toLowerCase()) || 
            item.id.toLowerCase().includes(search.toLowerCase())
          ));
        }
      } catch (err) {
        console.warn("Patient API offline, using mock data fallback.");
        setPatients(mockPatients.filter(item => 
          item.name.toLowerCase().includes(search.toLowerCase()) || 
          item.id.toLowerCase().includes(search.toLowerCase())
        ));
      } finally {
        setLoading(false);
      }
    };

    const handler = setTimeout(fetchPatients, 300);
    return () => clearTimeout(handler);
  }, [search]);

  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1 className="page-title">Patients</h1>
          <p className="page-subtitle">Manage and view all registered patients</p>
        </div>
        <div style={{ display: "flex", gap: "10px" }}>
          <button className="btn btn-secondary btn-sm" style={{ gap: "6px" }}>
            <Download size={14} /> Export
          </button>
          <Link href="/patients/new" className="btn btn-primary btn-sm" style={{ gap: "6px" }}>
            <Plus size={14} /> Add Patient
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: "flex", gap: "12px", marginBottom: "20px" }}>
        <div style={{ position: "relative", flex: 1, maxWidth: "360px" }}>
          <Search size={15} color="var(--text-tertiary)" style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)" }} />
          <input 
            className="input" 
            placeholder="Search by name, ID, phone..." 
            style={{ paddingLeft: "36px" }} 
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <button className="btn btn-secondary btn-sm">
          <Filter size={14} /> Filters
        </button>
        {loading && <span style={{ fontSize: "13px", color: "var(--text-tertiary)", display: "flex", alignItems: "center" }}>Updating...</span>}
      </div>

      {/* Table */}
      <div className="table-wrapper">
        <table className="table">
          <thead>
            <tr>
              <th>Patient</th>
              <th>Contact</th>
              <th>Blood Group</th>
              <th>Assigned Doctor</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {patients.map((p) => {
              const s = statusStyle[p.status] || { bg: "#F3F4F6", color: "#374151" };
              return (
                <tr key={p.id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <div className="avatar-placeholder" style={{ width: "36px", height: "36px", fontSize: "13px" }}>
                        {p.name.split(" ").map(n => n[0]).join("").slice(0, 2)}
                      </div>
                      <div>
                        <div style={{ fontSize: "14px", fontWeight: "600", color: "var(--text-primary)" }}>{p.name}</div>
                        <div style={{ fontSize: "12px", color: "var(--text-tertiary)" }}>{p.id} · {p.gender} · {p.age}y</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ fontSize: "13px" }}>{p.phone}</td>
                  <td>
                    <span className="badge badge-blue">{p.bloodGroup}</span>
                  </td>
                  <td style={{ fontSize: "13px", fontWeight: "500" }}>{p.doctor}</td>
                  <td>
                    <span style={{ padding: "3px 10px", borderRadius: "100px", fontSize: "11px", fontWeight: "600", background: s.bg, color: s.color }}>
                      {p.status}
                    </span>
                  </td>
                  <td>
                    <Link href={`/patients/${p.id}`} style={{ fontSize: "12px", fontWeight: "600", color: "var(--primary)" }}>View →</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "16px" }}>
        <p style={{ fontSize: "13px", color: "var(--text-tertiary)" }}>Showing {patients.length} patients</p>
        <div style={{ display: "flex", gap: "6px" }}>
          {[1, 2, 3].map((p, i) => (
            <button key={i} style={{
              padding: "6px 11px",
              borderRadius: "8px",
              border: "1px solid",
              borderColor: p === 1 ? "var(--primary)" : "var(--border-default)",
              background: p === 1 ? "var(--primary)" : "transparent",
              color: p === 1 ? "#fff" : "var(--text-secondary)",
              fontSize: "13px",
              fontWeight: "500",
              cursor: "pointer",
              fontFamily: "inherit",
            }}>
              {p}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
