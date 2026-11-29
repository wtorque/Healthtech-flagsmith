"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { ApiError, roomApi } from "@/lib/api";

const TYPES = ["GENERAL", "PRIVATE", "ICU", "EMERGENCY", "MATERNITY", "PEDIATRIC", "ISOLATION", "OPERATION_THEATER"];

/** Create a room / bed. Backend: POST /rooms (ADMIN, RECEPTIONIST). */
export default function AddRoomModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [f, setF] = useState({ roomNumber: "", type: "GENERAL", floor: "1", wing: "", capacity: "1", dailyRate: "1500", features: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!f.roomNumber.trim()) return setError("Room number is required.");
    setBusy(true);
    try {
      await roomApi.create({
        roomNumber: f.roomNumber.trim().toUpperCase(),
        type: f.type,
        floor: parseInt(f.floor || "0", 10),
        wing: f.wing.trim() || undefined,
        capacity: Math.max(1, parseInt(f.capacity || "1", 10)),
        dailyRate: Number(f.dailyRate),
        features: f.features.split(",").map((x) => x.trim()).filter(Boolean),
      });
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the room.");
    } finally {
      setBusy(false);
    }
  };

  const fld: React.CSSProperties = { display: "grid", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" };
  return (
    <div role="dialog" aria-modal="true" aria-label="Add room" onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, padding: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700 }}>Add room / bed</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label style={fld}>Room number *<input className="input" value={f.roomNumber} onChange={(e) => set("roomNumber", e.target.value)} placeholder="GEN-205" required /></label>
            <label style={fld}>Type
              <select className="input" value={f.type} onChange={(e) => set("type", e.target.value)}>
                {TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ").toLowerCase()}</option>)}
              </select>
            </label>
            <label style={fld}>Floor<input className="input" type="number" value={f.floor} onChange={(e) => set("floor", e.target.value)} /></label>
            <label style={fld}>Wing<input className="input" value={f.wing} onChange={(e) => set("wing", e.target.value)} placeholder="East Wing" /></label>
            <label style={fld}>Beds in room<input className="input" type="number" min={1} value={f.capacity} onChange={(e) => set("capacity", e.target.value)} /></label>
            <label style={fld}>Daily rate (₹) *<input className="input" type="number" min={1} value={f.dailyRate} onChange={(e) => set("dailyRate", e.target.value)} required /></label>
          </div>
          <label style={fld}>Features (comma separated)<input className="input" value={f.features} onChange={(e) => set("features", e.target.value)} placeholder="Oxygen, Monitor, Attached bathroom" /></label>
          {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Add room"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
