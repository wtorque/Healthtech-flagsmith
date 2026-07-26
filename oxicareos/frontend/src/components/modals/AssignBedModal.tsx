"use client";
import { useState, useEffect } from "react";
import { X } from "lucide-react";
import { roomApi, patientApi } from "@/lib/api";

interface AssignBedModalProps {
  isOpen: boolean;
  onClose: () => void;
  room: any;
  onSuccess: () => void;
}

export default function AssignBedModal({ isOpen, onClose, room, onSuccess }: AssignBedModalProps) {
  const [patients, setPatients] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    patientId: "",
    admissionReason: "",
    diagnosis: "",
  });

  useEffect(() => {
    if (isOpen) {
      fetchPatients();
    }
  }, [isOpen]);

  const fetchPatients = async () => {
    try {
      const res = await patientApi.list({ limit: 100 });
      if (res.success && res.data) {
        setPatients(res.data as any[]);
      }
    } catch (err) {
      console.error("Failed to fetch patients");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const res = await roomApi.assignPatient(room.id, formData);
      if (res.success) {
        alert("Patient assigned successfully!");
        onSuccess();
        onClose();
      }
    } catch (err: any) {
      alert(err.message || "Failed to assign patient");
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: "rgba(0,0,0,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{ width: "500px", padding: "24px", maxHeight: "90vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
          <h3 style={{ fontSize: "18px", fontWeight: "700" }}>Assign Patient to {room?.roomNumber}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: "16px" }}>
            <label style={{ display: "block", fontSize: "13px", fontWeight: "600", marginBottom: "6px" }}>
              Select Patient *
            </label>
            <select
              className="input"
              required
              value={formData.patientId}
              onChange={(e) => setFormData({ ...formData, patientId: e.target.value })}
            >
              <option value="">-- Select Patient --</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName} ({p.patientId})
                </option>
              ))}
            </select>
          </div>

          <div style={{ marginBottom: "16px" }}>
            <label style={{ display: "block", fontSize: "13px", fontWeight: "600", marginBottom: "6px" }}>
              Admission Reason *
            </label>
            <textarea
              className="input"
              rows={3}
              required
              value={formData.admissionReason}
              onChange={(e) => setFormData({ ...formData, admissionReason: e.target.value })}
              placeholder="e.g., Scheduled surgery, Emergency admission..."
            />
          </div>

          <div style={{ marginBottom: "20px" }}>
            <label style={{ display: "block", fontSize: "13px", fontWeight: "600", marginBottom: "6px" }}>
              Diagnosis (Optional)
            </label>
            <textarea
              className="input"
              rows={2}
              value={formData.diagnosis}
              onChange={(e) => setFormData({ ...formData, diagnosis: e.target.value })}
              placeholder="Initial diagnosis..."
            />
          </div>

          <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Assigning..." : "Assign Patient"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
