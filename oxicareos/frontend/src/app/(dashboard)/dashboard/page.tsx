"use client";

import { useEffect, useState } from "react";
import {
  Stethoscope, UserRound, FlaskConical, PhoneCall,
  Clock, CheckCircle2, XCircle, AlertCircle,
  Calendar, ChevronRight, Search, Download,
  Activity, Users, TrendingUp, Briefcase,
} from "lucide-react";

// ── Types ──────────────────────────────────────────────────
type StaffRole = "Doctor" | "Nurse" | "Lab Technician" | "Receptionist" | "Pharmacist";
type AttendanceStatus = "Present" | "On Leave" | "Absent" | "Half Day" | "On Duty";

interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  department: string;
  status: AttendanceStatus;
  shift: string;
  checkIn: string | null;
  checkOut: string | null;
  assignedTask: string;
  phone: string;
  avatar: string;
}

// ── Mock Staff Data ─────────────────────────────────────────
const staffList: StaffMember[] = [
  { id: "EMP-001", name: "Dr. Anita Mehta",    role: "Doctor",       department: "Cardiology",   status: "Present",  shift: "Morning",   checkIn: "08:02", checkOut: null,   assignedTask: "OPD Consultation · 14 patients today",   phone: "+91 98765 00001", avatar: "AM" },
  { id: "EMP-002", name: "Dr. Suresh Patel",   role: "Doctor",       department: "Orthopedics",  status: "On Duty",  shift: "Morning",   checkIn: "08:15", checkOut: null,   assignedTask: "Surgery – OT-001 (09:30 AM)",             phone: "+91 98765 00002", avatar: "SP" },
  { id: "EMP-003", name: "Dr. Rekha Gupta",    role: "Doctor",       department: "Pediatrics",   status: "Present",  shift: "Morning",   checkIn: "07:58", checkOut: null,   assignedTask: "OPD + 2 Ward Rounds",                     phone: "+91 98765 00003", avatar: "RG" },
  { id: "EMP-004", name: "Dr. Vijay Sharma",   role: "Doctor",       department: "Neurology",    status: "On Leave", shift: "Morning",   checkIn: null,    checkOut: null,   assignedTask: "—",                                        phone: "+91 98765 00004", avatar: "VS" },
  { id: "EMP-005", name: "Dr. Priya Nair",     role: "Doctor",       department: "Gynecology",   status: "Present",  shift: "Afternoon", checkIn: "13:00", checkOut: null,   assignedTask: "OPD Consultation · 9 patients",           phone: "+91 98765 00005", avatar: "PN" },
  { id: "EMP-006", name: "Nurse Sunita Desai", role: "Nurse",        department: "ICU",          status: "Present",  shift: "Morning",   checkIn: "07:45", checkOut: null,   assignedTask: "ICU Ward – 4 patients monitoring",        phone: "+91 98765 10001", avatar: "SD" },
  { id: "EMP-007", name: "Nurse Kavya Rao",    role: "Nurse",        department: "General Ward", status: "Present",  shift: "Morning",   checkIn: "08:00", checkOut: null,   assignedTask: "Gen Ward – Medication rounds",            phone: "+91 98765 10002", avatar: "KR" },
  { id: "EMP-008", name: "Nurse Deepa Pillai", role: "Nurse",        department: "Maternity",    status: "Half Day", shift: "Morning",   checkIn: "08:00", checkOut: "13:00", assignedTask: "Left early — half day approved",         phone: "+91 98765 10003", avatar: "DP" },
  { id: "EMP-009", name: "Nurse Ritu Sharma",  role: "Nurse",        department: "Pediatrics",   status: "Absent",   shift: "Morning",   checkIn: null,    checkOut: null,   assignedTask: "Unexcused absence",                       phone: "+91 98765 10004", avatar: "RS" },
  { id: "EMP-010", name: "Nurse Asha Kumari",  role: "Nurse",        department: "Emergency",    status: "On Duty",  shift: "Night",     checkIn: "20:00", checkOut: null,   assignedTask: "Emergency Ward – Night Duty",             phone: "+91 98765 10005", avatar: "AK" },
  { id: "EMP-011", name: "Rahul Verma",        role: "Lab Technician", department: "Pathology", status: "Present",  shift: "Morning",   checkIn: "08:10", checkOut: null,   assignedTask: "34 tests pending – CBC, LFT, Lipid Panel",phone: "+91 98765 20001", avatar: "RV" },
  { id: "EMP-012", name: "Meena Joshi",        role: "Lab Technician", department: "Radiology", status: "Present",  shift: "Morning",   checkIn: "07:55", checkOut: null,   assignedTask: "X-Ray & Ultrasound – 8 scheduled",       phone: "+91 98765 20002", avatar: "MJ" },
  { id: "EMP-013", name: "Arun Tiwari",        role: "Lab Technician", department: "Pathology", status: "On Leave", shift: "Morning",   checkIn: null,    checkOut: null,   assignedTask: "—",                                       phone: "+91 98765 20003", avatar: "AT" },
  { id: "EMP-014", name: "Pooja Iyer",         role: "Receptionist",   department: "OPD",       status: "Present",  shift: "Morning",   checkIn: "08:30", checkOut: null,   assignedTask: "Token counter – 62 tokens issued today",  phone: "+91 98765 30001", avatar: "PI" },
  { id: "EMP-015", name: "Neha Kapoor",        role: "Receptionist",   department: "IPD",       status: "Present",  shift: "Morning",   checkIn: "08:25", checkOut: null,   assignedTask: "IPD admissions – 3 new today",            phone: "+91 98765 30002", avatar: "NK" },
  { id: "EMP-016", name: "Sonal Mehta",        role: "Receptionist",   department: "Emergency", status: "On Duty",  shift: "Night",     checkIn: "20:30", checkOut: null,   assignedTask: "Emergency reception – Night Duty",        phone: "+91 98765 30003", avatar: "SM" },
  { id: "EMP-017", name: "Dinesh Kumar",       role: "Pharmacist",     department: "Pharmacy",  status: "Present",  shift: "Morning",   checkIn: "08:05", checkOut: null,   assignedTask: "Dispensing counter – 84 prescriptions",   phone: "+91 98765 40001", avatar: "DK" },
  { id: "EMP-018", name: "Anjali Dubey",       role: "Pharmacist",     department: "Pharmacy",  status: "Absent",   shift: "Afternoon", checkIn: null,    checkOut: null,   assignedTask: "Not reported for duty",                   phone: "+91 98765 40002", avatar: "AD" },
];

// ── Config ─────────────────────────────────────────────────
const statusConfig: Record<AttendanceStatus, { bg: string; color: string; dot: string; label: string }> = {
  Present:  { bg: "#DCFCE7", color: "#16A34A", dot: "#16A34A", label: "Present" },
  "On Duty":{ bg: "#DBEAFE", color: "#1D4ED8", dot: "#2563EB", label: "On Duty" },
  "On Leave":{ bg: "#FEF3C7", color: "#D97706", dot: "#D97706", label: "On Leave" },
  Absent:   { bg: "#FEE2E2", color: "#DC2626", dot: "#DC2626", label: "Absent" },
  "Half Day":{ bg: "#F3E8FF", color: "#7C3AED", dot: "#7C3AED", label: "Half Day" },
};

const roleConfig: Record<StaffRole, { icon: React.ElementType; bg: string; color: string }> = {
  Doctor:          { icon: Stethoscope, bg: "#EFF6FF", color: "#2563EB" },
  Nurse:           { icon: UserRound,   bg: "#F0FDFA", color: "#0D9488" },
  "Lab Technician":{ icon: FlaskConical,bg: "#FFFBEB", color: "#D97706" },
  Receptionist:    { icon: PhoneCall,   bg: "#F3E8FF", color: "#7C3AED" },
  Pharmacist:      { icon: Briefcase,   bg: "#FFF1F2", color: "#E11D48" },
};

const ROLE_FILTER: Array<StaffRole | "All"> = ["All", "Doctor", "Nurse", "Lab Technician", "Receptionist", "Pharmacist"];
const STATUS_FILTER: Array<AttendanceStatus | "All"> = ["All", "Present", "On Duty", "On Leave", "Absent", "Half Day"];

export default function DashboardPage() {
  const [currentTime, setCurrentTime] = useState("");
  const [roleFilter, setRoleFilter] = useState<StaffRole | "All">("All");
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | "All">("All");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const update = () =>
      setCurrentTime(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }));
    update();
    const t = setInterval(update, 60000);
    return () => clearInterval(t);
  }, []);

  // ── Derived Stats ──────────────────────────────────────
  const total   = staffList.length;
  const present = staffList.filter(s => s.status === "Present" || s.status === "On Duty").length;
  const onLeave = staffList.filter(s => s.status === "On Leave").length;
  const absent  = staffList.filter(s => s.status === "Absent").length;
  const halfDay = staffList.filter(s => s.status === "Half Day").length;

  // Per role summary
  const roleSummary = (["Doctor", "Nurse", "Lab Technician", "Receptionist", "Pharmacist"] as StaffRole[]).map(role => {
    const members = staffList.filter(s => s.role === role);
    const activeCount = members.filter(s => s.status === "Present" || s.status === "On Duty").length;
    return { role, total: members.length, active: activeCount, cfg: roleConfig[role] };
  });

  // Filtered table
  const filtered = staffList.filter(s => {
    const matchRole   = roleFilter === "All" || s.role === roleFilter;
    const matchStatus = statusFilter === "All" || s.status === statusFilter;
    const matchSearch = !search || s.name.toLowerCase().includes(search.toLowerCase()) || s.department.toLowerCase().includes(search.toLowerCase());
    return matchRole && matchStatus && matchSearch;
  });

  return (
    <div className="animate-fadeIn">
      {/* ── Page Header ───────────────────────────────── */}
      <div className="page-header">
        <div>
          <div className="breadcrumb" style={{ marginBottom: "8px" }}>
            <span style={{ color: "var(--text-tertiary)", fontSize: "13px" }}>Overview</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">Staff Dashboard</span>
          </div>
          <h1 className="page-title">Staff & Attendance</h1>
          <p className="page-subtitle">
            Today's workforce status — {new Date().toLocaleDateString("en-IN", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <div
            style={{
              display: "flex", alignItems: "center", gap: "8px",
              padding: "8px 16px",
              background: present / total >= 0.8 ? "#F0FDF4" : "#FEF3C7",
              border: `1px solid ${present / total >= 0.8 ? "#DCFCE7" : "#FDE68A"}`,
              borderRadius: "100px", fontSize: "13px", fontWeight: "600",
              color: present / total >= 0.8 ? "#16A34A" : "#D97706",
            }}
          >
            <Activity size={14} />
            {Math.round((present / total) * 100)}% Attendance Today
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", padding: "8px 14px", background: "var(--surface-1)", border: "1px solid var(--border-default)", borderRadius: "10px", fontSize: "13px", fontWeight: "600", color: "var(--text-secondary)" }}>
            <Clock size={14} />
            {currentTime} IST
          </div>
          <button className="btn btn-secondary btn-sm">
            <Download size={14} /> Export
          </button>
        </div>
      </div>

      {/* ── Top Stats Row ─────────────────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "14px", marginBottom: "20px" }}>
        {[
          { label: "Total Staff", value: total, icon: Users, color: "var(--primary)", bg: "#EFF6FF", sub: "On duty today" },
          { label: "Present", value: present, icon: CheckCircle2, color: "#16A34A", bg: "#F0FDF4", sub: `${Math.round((present/total)*100)}% attendance` },
          { label: "On Leave", value: onLeave, icon: Calendar, color: "#D97706", bg: "#FFFBEB", sub: "Approved leaves" },
          { label: "Absent", value: absent, icon: XCircle, color: "#DC2626", bg: "#FEF2F2", sub: "Not reported" },
          { label: "Half Day", value: halfDay, icon: AlertCircle, color: "#7C3AED", bg: "#F5F3FF", sub: "Partial attendance" },
        ].map((stat, i) => {
          const Icon = stat.icon;
          const colorMap = ["blue", "green", "orange", "red", "blue"] as const;
          return (
            <div key={stat.label} className={`stat-card ${colorMap[i]}`} style={{ padding: "20px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "14px" }}>
                <div style={{ width: "40px", height: "40px", borderRadius: "10px", background: stat.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Icon size={20} color={stat.color} strokeWidth={2} />
                </div>
              </div>
              <div style={{ fontSize: "30px", fontWeight: "800", fontFamily: "var(--font-manrope, Manrope)", color: "var(--text-primary)", letterSpacing: "-0.03em", lineHeight: 1 }}>
                {stat.value}
              </div>
              <div style={{ fontSize: "13px", fontWeight: "500", color: "var(--text-tertiary)", margin: "4px 0 8px" }}>{stat.label}</div>
              <div style={{ fontSize: "12px", color: stat.color, fontWeight: "600" }}>{stat.sub}</div>
            </div>
          );
        })}
      </div>

      {/* ── Role Summary Cards ─────────────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "12px", marginBottom: "24px" }}>
        {roleSummary.map(({ role, total: t, active, cfg }) => {
          const Icon = cfg.icon;
          const pct = Math.round((active / t) * 100);
          return (
            <div
              key={role}
              className="card"
              style={{ padding: "16px", cursor: "pointer", transition: "all var(--transition-base)" }}
              onClick={() => setRoleFilter(roleFilter === role ? "All" : role)}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
                <div style={{ width: "36px", height: "36px", borderRadius: "10px", background: cfg.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Icon size={18} color={cfg.color} strokeWidth={2} />
                </div>
                <div>
                  <div style={{ fontSize: "12px", fontWeight: "600", color: "var(--text-primary)", lineHeight: "1.2" }}>{role}</div>
                  <div style={{ fontSize: "11px", color: "var(--text-tertiary)", marginTop: "1px" }}>{t} staff</div>
                </div>
              </div>
              {/* mini progress */}
              <div style={{ height: "4px", background: "var(--surface-3)", borderRadius: "999px", marginBottom: "6px" }}>
                <div style={{ height: "100%", width: `${pct}%`, background: cfg.color, borderRadius: "999px" }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontSize: "11px", color: "var(--text-tertiary)" }}>{active} active</span>
                <span style={{ fontSize: "11px", fontWeight: "700", color: cfg.color }}>{pct}%</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Staff Attendance Table ─────────────────────── */}
      <div className="table-wrapper">
        {/* Table header + filters */}
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border-subtle)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
            <div>
              <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope, Manrope)" }}>
                Today's Staff Roster
              </h3>
              <p style={{ fontSize: "12px", color: "var(--text-tertiary)", marginTop: "2px" }}>
                {filtered.length} of {total} staff members shown
              </p>
            </div>

            {/* Search + Filters */}
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              {/* Search */}
              <div style={{ position: "relative" }}>
                <Search size={14} color="var(--text-tertiary)" style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)" }} />
                <input
                  className="input"
                  placeholder="Search staff..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  style={{ paddingLeft: "32px", width: "180px", height: "34px", padding: "0 12px 0 32px", fontSize: "13px" }}
                />
              </div>

              {/* Role filter */}
              <div style={{ display: "flex", gap: "4px", background: "var(--surface-2)", padding: "3px", borderRadius: "10px", border: "1px solid var(--border-default)" }}>
                {ROLE_FILTER.map(r => (
                  <button
                    key={r}
                    onClick={() => setRoleFilter(r as StaffRole | "All")}
                    style={{
                      padding: "4px 10px", borderRadius: "7px", border: "none",
                      background: roleFilter === r ? "var(--surface-1)" : "transparent",
                      color: roleFilter === r ? "var(--text-primary)" : "var(--text-tertiary)",
                      fontSize: "12px", fontWeight: roleFilter === r ? "600" : "400",
                      cursor: "pointer", fontFamily: "inherit",
                      boxShadow: roleFilter === r ? "var(--shadow-xs)" : "none",
                      transition: "all 150ms ease",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>

              {/* Status filter */}
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as AttendanceStatus | "All")}
                style={{
                  padding: "6px 10px", borderRadius: "8px", border: "1px solid var(--border-default)",
                  background: "var(--surface-1)", fontSize: "12px", fontWeight: "500",
                  color: "var(--text-secondary)", cursor: "pointer", fontFamily: "inherit",
                  outline: "none",
                }}
              >
                {STATUS_FILTER.map(s => <option key={s} value={s}>{s === "All" ? "All Status" : s}</option>)}
              </select>
            </div>
          </div>
        </div>

        {/* Table */}
        <table className="table">
          <thead>
            <tr>
              <th>Staff Member</th>
              <th>Role</th>
              <th>Department</th>
              <th>Shift</th>
              <th>Check-In</th>
              <th>Check-Out</th>
              <th>Today's Assignment</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", padding: "40px", color: "var(--text-tertiary)", fontSize: "14px" }}>
                  No staff members match your filters
                </td>
              </tr>
            ) : (
              filtered.map(staff => {
                const sCfg = statusConfig[staff.status];
                const rCfg = roleConfig[staff.role];
                const RIcon = rCfg.icon;
                const isAbsentOrLeave = staff.status === "Absent" || staff.status === "On Leave";

                return (
                  <tr key={staff.id} style={{ opacity: isAbsentOrLeave ? 0.7 : 1 }}>
                    {/* Name */}
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <div
                          className="avatar-placeholder"
                          style={{
                            width: "36px", height: "36px", fontSize: "12px",
                            background: isAbsentOrLeave ? "var(--surface-3)" : rCfg.bg,
                            color: isAbsentOrLeave ? "var(--text-tertiary)" : rCfg.color,
                          }}
                        >
                          {staff.avatar}
                        </div>
                        <div>
                          <div style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)" }}>{staff.name}</div>
                          <div style={{ fontSize: "11px", color: "var(--text-tertiary)" }}>{staff.id} · {staff.phone}</div>
                        </div>
                      </div>
                    </td>

                    {/* Role */}
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <div style={{ width: "26px", height: "26px", borderRadius: "7px", background: rCfg.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          <RIcon size={13} color={rCfg.color} />
                        </div>
                        <span style={{ fontSize: "13px", fontWeight: "500", color: "var(--text-secondary)" }}>{staff.role}</span>
                      </div>
                    </td>

                    {/* Department */}
                    <td>
                      <span className="badge badge-gray">{staff.department}</span>
                    </td>

                    {/* Shift */}
                    <td>
                      <span
                        style={{
                          fontSize: "12px", fontWeight: "600",
                          color: staff.shift === "Night" ? "#7C3AED" : staff.shift === "Afternoon" ? "#D97706" : "#0D9488",
                          background: staff.shift === "Night" ? "#F5F3FF" : staff.shift === "Afternoon" ? "#FFFBEB" : "#F0FDFA",
                          padding: "3px 10px", borderRadius: "100px",
                        }}
                      >
                        {staff.shift}
                      </span>
                    </td>

                    {/* Check-In */}
                    <td>
                      {staff.checkIn ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                          <CheckCircle2 size={13} color="#16A34A" />
                          <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)" }}>{staff.checkIn}</span>
                        </div>
                      ) : (
                        <span style={{ fontSize: "13px", color: "var(--text-tertiary)" }}>—</span>
                      )}
                    </td>

                    {/* Check-Out */}
                    <td>
                      {staff.checkOut ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                          <XCircle size={13} color="#DC2626" />
                          <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)" }}>{staff.checkOut}</span>
                        </div>
                      ) : staff.checkIn ? (
                        <span style={{ fontSize: "12px", color: "#16A34A", fontWeight: "500", fontStyle: "italic" }}>Still on duty</span>
                      ) : (
                        <span style={{ fontSize: "13px", color: "var(--text-tertiary)" }}>—</span>
                      )}
                    </td>

                    {/* Assignment */}
                    <td style={{ maxWidth: "260px" }}>
                      <div
                        style={{
                          fontSize: "12px", color: isAbsentOrLeave ? "var(--text-tertiary)" : "var(--text-secondary)",
                          fontStyle: isAbsentOrLeave ? "italic" : "normal",
                          whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                          maxWidth: "240px",
                        }}
                        title={staff.assignedTask}
                      >
                        {staff.assignedTask}
                      </div>
                    </td>

                    {/* Status badge */}
                    <td>
                      <span
                        style={{
                          display: "inline-flex", alignItems: "center", gap: "5px",
                          padding: "4px 12px", borderRadius: "100px",
                          fontSize: "11px", fontWeight: "600",
                          background: sCfg.bg, color: sCfg.color,
                          whiteSpace: "nowrap",
                        }}
                      >
                        <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: sCfg.dot, display: "inline-block", flexShrink: 0 }} />
                        {sCfg.label}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ── Bottom — Shift Overview + Alerts ──────────── */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginTop: "20px" }}>
        {/* Shift breakdown */}
        <div className="card" style={{ padding: "20px" }}>
          <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope, Manrope)", marginBottom: "16px" }}>
            Shift Coverage
          </h3>
          {[
            { label: "Morning Shift", time: "07:00 – 15:00", staff: staffList.filter(s => s.shift === "Morning"), color: "#0D9488" },
            { label: "Afternoon Shift", time: "13:00 – 21:00", staff: staffList.filter(s => s.shift === "Afternoon"), color: "#D97706" },
            { label: "Night Shift", time: "20:00 – 08:00", staff: staffList.filter(s => s.shift === "Night"), color: "#7C3AED" },
          ].map(shift => {
            const active = shift.staff.filter(s => s.status === "Present" || s.status === "On Duty").length;
            return (
              <div
                key={shift.label}
                style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "14px 0",
                  borderBottom: shift.label !== "Night Shift" ? "1px solid var(--border-subtle)" : "none",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div style={{ width: "10px", height: "10px", borderRadius: "50%", background: shift.color, flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: "14px", fontWeight: "600", color: "var(--text-primary)" }}>{shift.label}</div>
                    <div style={{ fontSize: "12px", color: "var(--text-tertiary)", marginTop: "1px" }}>{shift.time}</div>
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "18px", fontWeight: "800", fontFamily: "var(--font-manrope, Manrope)", color: shift.color }}>
                    {active}<span style={{ fontSize: "13px", fontWeight: "500", color: "var(--text-tertiary)" }}>/{shift.staff.length}</span>
                  </div>
                  <div style={{ fontSize: "11px", color: "var(--text-tertiary)" }}>active staff</div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Alerts */}
        <div className="card" style={{ padding: "20px" }}>
          <h3 style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)", fontFamily: "var(--font-manrope, Manrope)", marginBottom: "16px" }}>
            Attendance Alerts
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {staffList.filter(s => s.status === "Absent" || s.status === "On Leave" || s.status === "Half Day").map(s => {
              const sCfg = statusConfig[s.status];
              const rCfg = roleConfig[s.role];
              const RIcon = rCfg.icon;
              return (
                <div
                  key={s.id}
                  style={{
                    display: "flex", alignItems: "center", gap: "12px",
                    padding: "12px 14px",
                    background: sCfg.bg,
                    border: `1px solid ${sCfg.bg}`,
                    borderRadius: "10px",
                  }}
                >
                  <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <RIcon size={15} color={rCfg.color} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)" }}>{s.name}</div>
                    <div style={{ fontSize: "11px", color: "var(--text-tertiary)" }}>{s.role} · {s.department}</div>
                  </div>
                  <span style={{ padding: "3px 10px", borderRadius: "100px", fontSize: "11px", fontWeight: "700", background: "#fff", color: sCfg.color, whiteSpace: "nowrap" }}>
                    {s.status}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
