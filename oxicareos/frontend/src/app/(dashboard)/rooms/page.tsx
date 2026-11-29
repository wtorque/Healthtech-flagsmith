"use client";
import { useEffect, useState } from "react";
import { BedDouble, Hospital, FlaskConical, Lock, Siren, Baby, Building2, Plus } from "lucide-react";
import { roomApi } from "@/lib/api";
import AssignBedModal from "@/components/modals/AssignBedModal";
import AddRoomModal from "@/components/modals/AddRoomModal";

const typeIcons: Record<string, React.ReactNode> = {
  "ICU": <Hospital className="w-5 h-5" />,
  "OPERATION_THEATER": <FlaskConical className="w-5 h-5" />,
  "PRIVATE": <BedDouble className="w-5 h-5" />,
  "GENERAL": <Building2 className="w-5 h-5" />,
  "MATERNITY": <Baby className="w-5 h-5" />,
  "ISOLATION": <Lock className="w-5 h-5" />,
  "EMERGENCY": <Siren className="w-5 h-5" />,
  "PEDIATRIC": <Baby className="w-5 h-5" />,
};

const statusConfig: Record<string, { bg: string; color: string; dot: string }> = {
  AVAILABLE:    { bg: "#DCFCE7", color: "#16A34A", dot: "#16A34A" },
  OCCUPIED:     { bg: "#DBEAFE", color: "#1D4ED8", dot: "#2563EB" },
  MAINTENANCE:  { bg: "#FEF3C7", color: "#D97706", dot: "#D97706" },
  RESERVED:     { bg: "#F3E8FF", color: "#7C3AED", dot: "#7C3AED" },
  "OUT_OF_SERVICE": { bg: "#FEE2E2", color: "#DC2626", dot: "#DC2626" },
};

export default function RoomsPage() {
  const [rooms, setRooms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRoom, setSelectedRoom] = useState<any>(null);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [showAddRoom, setShowAddRoom] = useState(false);

  useEffect(() => {
    fetchRooms();
  }, []);

  const fetchRooms = async () => {
    try {
      setLoading(true);
      const res = await roomApi.list();
      if (res.success && res.data) {
        setRooms(res.data as any[]);
      }
    } catch (err) {
      console.error("Failed to fetch rooms");
    } finally {
      setLoading(false);
    }
  };

  const handleAssignClick = (room: any) => {
    setSelectedRoom(room);
    setShowAssignModal(true);
  };

  const handleDischarge = async (room: any) => {
    if (!confirm(`Discharge patient from ${room.roomNumber}?`)) return;

    try {
      const res = await roomApi.dischargePatient(room.id);
      if (res.success) {
        alert("Patient discharged successfully!");
        fetchRooms();
      }
    } catch (err: any) {
      alert(err.message || "Failed to discharge patient");
    }
  };

  const avail = rooms.filter(r => r.status === "AVAILABLE").length;
  const occ   = rooms.filter(r => r.status === "OCCUPIED").length;
  const occPct = rooms.length > 0 ? Math.round((occ / rooms.length) * 100) : 0;

  const stats = [
    { label: "Total Beds", value: rooms.length, color: "var(--primary)" },
    { label: "Occupied", value: occ, color: "#2563EB" },
    { label: "Available", value: avail, color: "#16A34A" },
    { label: "Maintenance", value: rooms.filter(r => r.status === "MAINTENANCE").length, color: "#D97706" },
  ];

  return (
    <div className="animate-fadeIn">
      {/* Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Rooms & Beds</h1>
          <p className="page-subtitle">Real-time bed management and occupancy tracking</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setShowAddRoom(true)}>
          <Plus size={14} /> Add Room
        </button>
      </div>

      {/* Occupancy Banner */}
      <div
        style={{
          background: "var(--surface-1)",
          border: "1px solid var(--border-default)",
          borderRadius: "var(--radius-lg)",
          padding: "20px 24px",
          marginBottom: "20px",
          display: "flex",
          alignItems: "center",
          gap: "32px",
          boxShadow: "var(--shadow-card)",
        }}
      >
        <div style={{ flex: 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "14px", fontWeight: "600", color: "var(--text-primary)" }}>
              Overall Bed Occupancy
            </span>
            <span style={{ fontSize: "20px", fontWeight: "800", fontFamily: "var(--font-manrope, Manrope)", color: "var(--primary)" }}>
              {occPct}%
            </span>
          </div>
          <div style={{ height: "10px", background: "var(--surface-3)", borderRadius: "999px", overflow: "hidden" }}>
            <div
              style={{
                height: "100%",
                width: `${occPct}%`,
                background: "linear-gradient(90deg, #2563EB, #0D9488)",
                borderRadius: "999px",
                transition: "width 0.6s ease",
              }}
            />
          </div>
        </div>
        {stats.map(s => (
          <div key={s.label} style={{ textAlign: "center", minWidth: "80px" }}>
            <div style={{ fontSize: "22px", fontWeight: "800", fontFamily: "var(--font-manrope, Manrope)", color: s.color }}>
              {s.value}
            </div>
            <div style={{ fontSize: "12px", color: "var(--text-tertiary)", marginTop: "2px" }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Loading State */}
      {loading && (
        <div style={{ textAlign: "center", padding: "40px", color: "var(--text-tertiary)" }}>
          Loading rooms...
        </div>
      )}

      {/* Room Grid */}
      {!loading && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
            gap: "14px",
          }}
        >
          {rooms.map(room => {
            const cfg = statusConfig[room.status] || { bg: "#F3F4F6", color: "#374151", dot: "#94A3B8" };
            const patient = room.currentPatient;

            return (
              <div
                key={room.id}
                className="card"
                style={{ padding: "18px", cursor: "pointer", transition: "all var(--transition-base)" }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.transform = "translateY(-2px)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.transform = "translateY(0)"; }}
              >
                {/* Top row */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <div
                      style={{
                        width: "40px", height: "40px", borderRadius: "10px",
                        background: cfg.bg, display: "flex", alignItems: "center",
                        justifyContent: "center", color: cfg.color,
                      }}
                    >
                      {typeIcons[room.type] || <Hospital className="w-5 h-5" />}
                    </div>
                    <div>
                      <div style={{ fontSize: "15px", fontWeight: "700", color: "var(--text-primary)" }}>
                        {room.roomNumber}
                      </div>
                      <div style={{ fontSize: "11px", color: "var(--text-tertiary)" }}>
                        Floor {room.floor} · {room.wing || "Main"} Wing
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      padding: "3px 10px", borderRadius: "100px", fontSize: "11px",
                      fontWeight: "600", background: cfg.bg, color: cfg.color,
                      display: "flex", alignItems: "center", gap: "5px",
                    }}
                  >
                    <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: cfg.dot, display: "inline-block" }} />
                    {room.status.replace("_", " ")}
                  </span>
                </div>

                {/* Type */}
                <div style={{ marginBottom: "12px" }}>
                  <span className="badge badge-gray">{room.type.replace("_", " ")}</span>
                </div>

                {/* Patient / Rate */}
                <div
                  style={{
                    paddingTop: "12px", borderTop: "1px solid var(--border-subtle)",
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                  }}
                >
                  <div>
                    {patient ? (
                      <>
                        <div style={{ fontSize: "11px", color: "var(--text-tertiary)", fontWeight: "500" }}>PATIENT</div>
                        <div style={{ fontSize: "13px", fontWeight: "600", color: "var(--text-primary)", marginTop: "2px" }}>
                          {patient.firstName} {patient.lastName}
                        </div>
                      </>
                    ) : (
                      <div style={{ fontSize: "13px", color: "var(--text-tertiary)", fontStyle: "italic" }}>No patient</div>
                    )}
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: "11px", color: "var(--text-tertiary)", fontWeight: "500" }}>RATE/DAY</div>
                    <div style={{ fontSize: "14px", fontWeight: "700", color: "var(--text-primary)", marginTop: "2px" }}>
                      ₹{room.dailyRate.toLocaleString()}
                    </div>
                  </div>
                </div>

                {/* Action */}
                {room.status === "AVAILABLE" && (
                  <button
                    className="btn btn-primary btn-sm"
                    style={{ width: "100%", marginTop: "12px", justifyContent: "center" }}
                    onClick={() => handleAssignClick(room)}
                  >
                    Assign Patient
                  </button>
                )}
                {room.status === "OCCUPIED" && (
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ width: "100%", marginTop: "12px", justifyContent: "center" }}
                    onClick={() => handleDischarge(room)}
                  >
                    Discharge Patient
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Assign Bed Modal */}
      <AssignBedModal
        isOpen={showAssignModal}
        onClose={() => setShowAssignModal(false)}
        room={selectedRoom}
        onSuccess={fetchRooms}
      />
      {showAddRoom && <AddRoomModal onClose={() => setShowAddRoom(false)} onSuccess={fetchRooms} />}
    </div>
  );
}
