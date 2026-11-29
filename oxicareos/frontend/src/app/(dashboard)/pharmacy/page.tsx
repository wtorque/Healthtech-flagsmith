"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, PackagePlus, RefreshCw, Search, X } from "lucide-react";
import { ApiError, pharmacyApi } from "@/lib/api";
import { Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard } from "@/components/portal/common";

// Live medicine inventory: add medicines, adjust stock, reorder low items (demo procurement).

interface Medicine {
  id: string;
  name: string;
  genericName?: string | null;
  category: string;
  manufacturer?: string | null;
  unit: string;
  stockQuantity: number;
  reorderLevel: number;
  purchasePrice: number;
  sellingPrice: number;
  expiryDate?: string | null;
  batchNumber?: string | null;
  requiresPrescription: boolean;
}

type Filter = "all" | "low" | "out" | "expiring";
const DAY = 86_400_000;

function stockStatus(m: Medicine): { label: string; bg: string; color: string } {
  if (m.stockQuantity === 0) return { label: "Out of stock", bg: "rgba(220,38,38,0.12)", color: "#DC2626" };
  if (m.stockQuantity <= m.reorderLevel / 2) return { label: "Critical", bg: "rgba(220,38,38,0.12)", color: "#DC2626" };
  if (m.stockQuantity <= m.reorderLevel) return { label: "Low stock", bg: "rgba(217,119,6,0.14)", color: "#B45309" };
  return { label: "In stock", bg: "rgba(22,163,74,0.12)", color: "#15803D" };
}
const isLow = (m: Medicine) => m.stockQuantity <= m.reorderLevel;
const daysToExpiry = (m: Medicine) => (m.expiryDate ? Math.round((new Date(m.expiryDate).getTime() - Date.now()) / DAY) : null);

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ width: "100%", maxWidth: 560, maxHeight: "90vh", overflowY: "auto", padding: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "var(--text-primary)" }}>{title}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const field: React.CSSProperties = { display: "grid", gap: 6 };
const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" };

function AddMedicineForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: "", genericName: "", category: "", manufacturer: "", unit: "tablet", stockQuantity: "0", reorderLevel: "50", purchasePrice: "", sellingPrice: "", expiryDate: "", batchNumber: "", requiresPrescription: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!f.name.trim() || !f.category.trim() || f.purchasePrice === "" || f.sellingPrice === "") return setError("Name, category and both prices are required.");
    setBusy(true);
    try {
      await pharmacyApi.addMedicine({
        name: f.name.trim(),
        genericName: f.genericName.trim() || undefined,
        category: f.category.trim(),
        manufacturer: f.manufacturer.trim() || undefined,
        unit: f.unit,
        stockQuantity: Math.max(0, parseInt(f.stockQuantity || "0", 10)),
        reorderLevel: Math.max(0, parseInt(f.reorderLevel || "0", 10)),
        purchasePrice: Number(f.purchasePrice),
        sellingPrice: Number(f.sellingPrice),
        expiryDate: f.expiryDate || undefined,
        batchNumber: f.batchNumber.trim() || undefined,
        requiresPrescription: f.requiresPrescription,
      });
      toast("success", `${f.name} added to inventory`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the medicine.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <label style={field}><span style={label}>Brand / name *</span><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Dolo 650" required /></label>
        <label style={field}><span style={label}>Generic name</span><input className="input" value={f.genericName} onChange={(e) => set("genericName", e.target.value)} placeholder="Paracetamol" /></label>
        <label style={field}><span style={label}>Category *</span><input className="input" value={f.category} onChange={(e) => set("category", e.target.value)} placeholder="Analgesic" required /></label>
        <label style={field}><span style={label}>Manufacturer</span><input className="input" value={f.manufacturer} onChange={(e) => set("manufacturer", e.target.value)} /></label>
        <label style={field}>
          <span style={label}>Unit</span>
          <select className="input" value={f.unit} onChange={(e) => set("unit", e.target.value)}>
            {["tablet", "capsule", "syrup (ml)", "injection", "inhaler", "sachet", "drops", "ointment"].map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label style={field}><span style={label}>Batch number</span><input className="input" value={f.batchNumber} onChange={(e) => set("batchNumber", e.target.value)} /></label>
        <label style={field}><span style={label}>Opening stock</span><input className="input" type="number" min={0} value={f.stockQuantity} onChange={(e) => set("stockQuantity", e.target.value)} /></label>
        <label style={field}><span style={label}>Reorder level</span><input className="input" type="number" min={0} value={f.reorderLevel} onChange={(e) => set("reorderLevel", e.target.value)} /></label>
        <label style={field}><span style={label}>Purchase price (₹) *</span><input className="input" type="number" min={0} step="0.01" value={f.purchasePrice} onChange={(e) => set("purchasePrice", e.target.value)} required /></label>
        <label style={field}><span style={label}>Selling price (₹) *</span><input className="input" type="number" min={0} step="0.01" value={f.sellingPrice} onChange={(e) => set("sellingPrice", e.target.value)} required /></label>
        <label style={field}><span style={label}>Expiry date</span><input className="input" type="date" value={f.expiryDate} onChange={(e) => set("expiryDate", e.target.value)} /></label>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
        <input type="checkbox" checked={f.requiresPrescription} onChange={(e) => set("requiresPrescription", e.target.checked)} /> Prescription required
      </label>
      {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit" loading={busy}>Add medicine</Button>
      </div>
    </form>
  );
}

function StockForm({ med, onDone, onCancel }: { med: Medicine; onDone: () => void; onCancel: () => void }) {
  const toast = useToast();
  const [op, setOp] = useState<"add" | "subtract">("add");
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseInt(qty, 10);
    if (!Number.isInteger(n) || n <= 0) return setError("Enter a quantity greater than 0.");
    setBusy(true);
    setError("");
    try {
      await pharmacyApi.updateStock(med.id, n, op);
      toast("success", `${med.name}: ${op === "add" ? "+" : "−"}${n} ${med.unit}`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update stock.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
      <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>Current stock: <strong>{med.stockQuantity}</strong> {med.unit} · reorder level {med.reorderLevel}</p>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={() => setOp("add")} className={`btn btn-sm ${op === "add" ? "btn-primary" : "btn-secondary"}`}>Receive (add)</button>
        <button type="button" onClick={() => setOp("subtract")} className={`btn btn-sm ${op === "subtract" ? "btn-primary" : "btn-secondary"}`}>Remove (damaged / expired)</button>
      </div>
      <label style={field}><span style={label}>Quantity</span><input className="input" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></label>
      {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button type="submit" loading={busy}>Save</Button>
      </div>
    </form>
  );
}

export default function PharmacyPage() {
  const toast = useToast();
  const [meds, setMeds] = useState<Medicine[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  const [stockFor, setStockFor] = useState<Medicine | null>(null);
  const [reordering, setReordering] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setMeds((await pharmacyApi.listMedicines()).data as Medicine[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load inventory.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial load
  }, [load]);

  const reorder = async (ids?: string[]) => {
    setReordering(ids?.[0] ?? "all");
    try {
      const res = await pharmacyApi.reorder(ids);
      const done = res.data as { name: string; added: number }[];
      toast("success", done.length ? `Restocked: ${done.map((d) => `${d.name} +${d.added}`).join(", ")}` : res.message ?? "Nothing to reorder");
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Reorder failed");
    } finally {
      setReordering(null);
    }
  };

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (meds ?? []).filter((m) => {
      if (q && !`${m.name} ${m.genericName ?? ""} ${m.category}`.toLowerCase().includes(q)) return false;
      if (filter === "low") return isLow(m);
      if (filter === "out") return m.stockQuantity === 0;
      if (filter === "expiring") { const d = daysToExpiry(m); return d !== null && d <= 60; }
      return true;
    });
  }, [meds, search, filter]);

  if (error) return <ErrorCard message={error} onRetry={load} />;
  if (!meds) return <div style={{ display: "grid", gap: 16 }}><Skeleton height={60} width={320} /><Skeleton height={300} borderRadius={16} /></div>;

  const low = meds.filter(isLow);
  const expiring = meds.filter((m) => { const d = daysToExpiry(m); return d !== null && d <= 60; });
  const stats = [
    { label: "Medicines", value: meds.length, color: "var(--primary)" },
    { label: "At / below reorder level", value: low.length, color: "#B45309" },
    { label: "Out of stock", value: meds.filter((m) => m.stockQuantity === 0).length, color: "#DC2626" },
    { label: "Expiring in 60 days", value: expiring.length, color: "#7C3AED" },
  ];

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <PageHeader
        title="Pharmacy"
        subtitle="Medicine inventory, stock and reordering"
        actions={
          <div style={{ display: "flex", gap: 8 }}>
            <Link href="/pharmacy/orders" className="btn btn-secondary btn-sm">Prescription orders</Link>
            <Button size="sm" onClick={() => setAdding(true)}><PackagePlus size={14} /> Add medicine</Button>
          </div>
        }
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {stats.map((s) => (
          <Card key={s.label} padding="16px">
            <div style={{ fontSize: 26, fontWeight: 800, color: s.color, fontVariantNumeric: "tabular-nums" }}>{s.value}</div>
            <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{s.label}</div>
          </Card>
        ))}
      </div>

      {low.length > 0 && (
        <div role="status" style={{ padding: "14px 18px", background: "rgba(217,119,6,0.1)", border: "1px solid rgba(217,119,6,0.35)", borderRadius: 12, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <AlertTriangle size={18} color="#D97706" aria-hidden />
          <p style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>
            {low.length} medicine{low.length > 1 ? "s are" : " is"} at or below reorder level: {low.slice(0, 4).map((m) => m.name).join(", ")}{low.length > 4 ? "…" : ""}
          </p>
          <Button size="sm" style={{ marginLeft: "auto" }} loading={reordering === "all"} onClick={() => void reorder()}>
            <RefreshCw size={14} /> Reorder all low stock
          </Button>
        </div>
      )}

      <Card padding="0">
        <div style={{ display: "flex", gap: 10, padding: 16, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ position: "relative", flex: "1 1 240px" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "var(--text-tertiary)" }} aria-hidden />
            <input className="input" style={{ paddingLeft: 30 }} placeholder="Search name, generic or category" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search medicines" />
          </div>
          <div role="tablist" aria-label="Filter" style={{ display: "flex", gap: 6 }}>
            {([["all", "All"], ["low", "Low stock"], ["out", "Out of stock"], ["expiring", "Expiring"]] as [Filter, string][]).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`btn btn-sm ${filter === k ? "btn-primary" : "btn-secondary"}`}>{l}</button>
            ))}
          </div>
        </div>
        {list.length === 0 ? (
          <div style={{ padding: 24 }}><EmptyState title="No medicines match" description="Change the search or filter, or add a medicine." /></div>
        ) : (
          <div className="table-wrapper">
            <table className="table">
              <thead><tr><th>Medicine</th><th>Category</th><th>Stock</th><th>Reorder level</th><th>Price</th><th>Expiry</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {list.map((m) => {
                  const s = stockStatus(m);
                  const pct = Math.min(100, m.reorderLevel ? (m.stockQuantity / (m.reorderLevel * 2)) * 100 : 100);
                  const d = daysToExpiry(m);
                  return (
                    <tr key={m.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>{m.name}</div>
                        <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{m.genericName ?? "—"}{m.requiresPrescription ? " · Rx" : ""}{m.batchNumber ? ` · ${m.batchNumber}` : ""}</div>
                      </td>
                      <td><span className="badge badge-gray">{m.category}</span></td>
                      <td>
                        <div style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{m.stockQuantity} <span style={{ fontWeight: 400, fontSize: 12, color: "var(--text-tertiary)" }}>{m.unit}</span></div>
                        <div style={{ width: 90, height: 4, background: "var(--surface-3)", borderRadius: 2, marginTop: 4 }}>
                          <div style={{ width: `${pct}%`, height: "100%", borderRadius: 2, background: s.color }} />
                        </div>
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{m.reorderLevel}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>₹{m.sellingPrice}</td>
                      <td style={{ color: d !== null && d <= 60 ? "#DC2626" : "var(--text-secondary)", fontSize: 13 }}>
                        {m.expiryDate ? new Date(m.expiryDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "—"}
                        {d !== null && d <= 60 ? <div style={{ fontSize: 11 }}>{d < 0 ? "expired" : `${d} days left`}</div> : null}
                      </td>
                      <td><span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: s.bg, color: s.color }}>{s.label}</span></td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <Button size="sm" variant="secondary" onClick={() => setStockFor(m)}>Update stock</Button>{" "}
                        {isLow(m) && <Button size="sm" loading={reordering === m.id} onClick={() => void reorder([m.id])}>Reorder</Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Reorder restocks to twice the reorder level and is recorded in the audit log (demo procurement; a live deployment would raise a purchase order with the supplier).</p>

      {adding && <Modal title="Add medicine" onClose={() => setAdding(false)}><AddMedicineForm onCancel={() => setAdding(false)} onDone={() => { setAdding(false); void load(); }} /></Modal>}
      {stockFor && <Modal title={`Update stock · ${stockFor.name}`} onClose={() => setStockFor(null)}><StockForm med={stockFor} onCancel={() => setStockFor(null)} onDone={() => { setStockFor(null); void load(); }} /></Modal>}
    </div>
  );
}
