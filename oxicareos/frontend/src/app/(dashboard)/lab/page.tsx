"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FlaskConical, Clock, CheckCircle2, AlertCircle, X, Plus } from "lucide-react";
import { ApiError, labApi, patientApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { getSessionUser } from "@/lib/session";
import { Button, EmptyState, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard, StatusBadge } from "@/components/portal/common";

interface LabTest {
  id: string;
  testId: string;
  testName: string;
  status: string;
  createdAt: string;
  collectionScheduledAt?: string | null;
  completedAt?: string | null;
  price: number;
  results?: string | null;
  normalRange?: string | null;
  unit?: string | null;
  remarks?: string | null;
  patient: { firstName: string; lastName: string; patientId: string };
}

const NEXT_STATUS: Record<string, { status: string; label: string } | undefined> = {
  ORDERED: { status: "SAMPLE_COLLECTED", label: "Mark sample collected" },
  SAMPLE_COLLECTED: { status: "PROCESSING", label: "Start processing" },
};

const FILTERS = ["ALL", "ORDERED", "SAMPLE_COLLECTED", "PROCESSING", "COMPLETED", "CANCELLED"];

function ResultsDialog({ test, onClose, onSaved }: { test: LabTest; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  // A completed test is being amended: start from what was reported and require a reason (audited).
  const amending = test.status === "COMPLETED";
  const [form, setForm] = useState({ results: test.results ?? "", normalRange: test.normalRange ?? "", unit: test.unit ?? "", remarks: test.remarks ?? "" });
  const [amendReason, setAmendReason] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await labApi.updateResults(test.id, {
        results: form.results,
        // While amending, an emptied field must be cleared on the report, so send "" rather than omit it.
        normalRange: amending ? form.normalRange : form.normalRange || undefined,
        unit: amending ? form.unit : form.unit || undefined,
        remarks: amending ? form.remarks : form.remarks || undefined,
        amendReason: amending ? amendReason.trim() : undefined,
        expectedCompletedAt: amending ? (test.completedAt ?? undefined) : undefined,
      });
      toast("success", amending ? "Results amended. The patient has been notified." : "Results saved. The report is now available to the patient.");
      onSaved();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "Could not save results");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={amending ? "Amend results" : "Enter results"} onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--bg-overlay)", zIndex: 600, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <form className="card animate-scaleIn" onClick={(e) => e.stopPropagation()} onSubmit={save} style={{ width: "100%", maxWidth: 560, padding: 24, display: "grid", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 700, color: "var(--text-primary)" }}>{test.testName}</h2>
            <p style={{ fontSize: 13, color: "var(--text-tertiary)" }}>{test.testId} · {test.patient.firstName} {test.patient.lastName} ({test.patient.patientId})</p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm" aria-label="Close"><X size={16} /></button>
        </div>
        <div>
          <label className="label" htmlFor="results">Results</label>
          <textarea id="results" className="input" rows={4} required value={form.results} onChange={(e) => setForm({ ...form, results: e.target.value })} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
          <div><label className="label" htmlFor="range">Reference range</label><input id="range" className="input" value={form.normalRange} onChange={(e) => setForm({ ...form, normalRange: e.target.value })} /></div>
          <div><label className="label" htmlFor="unit">Unit</label><input id="unit" className="input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></div>
        </div>
        <div><label className="label" htmlFor="remarks">Remarks</label><input id="remarks" className="input" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></div>
        {amending && (
          <div><label className="label" htmlFor="amend">Reason for amendment *</label><input id="amend" className="input" required minLength={5} maxLength={300} value={amendReason} onChange={(e) => setAmendReason(e.target.value)} /></div>
        )}
        <div style={{ display: "flex", gap: 8 }}><Button type="submit" loading={busy}>{amending ? "Amend report" : "Save & release report"}</Button><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button></div>
      </form>
    </div>
  );
}

interface CatalogItem { code: string; name: string; category: string; price: number; sampleType?: string | null; preparation?: string | null }
interface PatientOption { id: string; patientId: string; firstName: string; lastName: string }

/** Walk-in / outside-prescription test order from the lab desk. Backend: POST /lab (ADMIN, LAB_TECH). */
function NewOrderModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [q, setQ] = useState("");
  const [patientId, setPatientId] = useState("");
  const [testCode, setTestCode] = useState("");
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    labApi.catalog().then((r) => setCatalog(r.data as CatalogItem[])).catch(() => setError("Could not load the test catalogue."));
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      patientApi.list({ search: q || undefined, limit: 50 }).then((r) => setPatients(r.data as PatientOption[])).catch(() => setPatients([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const chosen = catalog.find((c) => c.code === testCode);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId || !testCode) return setError("Choose a patient and a test.");
    setBusy(true);
    setError("");
    try {
      await labApi.create({ patientId, testCode, remarks: remarks.trim() || undefined });
      toast("success", `${chosen?.name ?? "Test"} ordered`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the order.");
    } finally {
      setBusy(false);
    }
  };
  const fld: React.CSSProperties = { display: "grid", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" };
  return (
    <div role="dialog" aria-modal="true" aria-label="New test order" onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--bg-overlay)", zIndex: 600, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <form className="card animate-scaleIn" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ width: "100%", maxWidth: 560, padding: 24, display: "grid", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>New test order</h2>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm" aria-label="Close"><X size={16} /></button>
        </div>
        <label style={fld}>Find patient<input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, patient ID or phone" /></label>
        <label style={fld}>Patient *
          <select className="input" value={patientId} onChange={(e) => setPatientId(e.target.value)} required>
            <option value="">Select a patient</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientId})</option>)}
          </select>
        </label>
        <label style={fld}>Test *
          <select className="input" value={testCode} onChange={(e) => setTestCode(e.target.value)} required>
            <option value="">Select a test</option>
            {catalog.map((c) => <option key={c.code} value={c.code}>{c.name} · ₹{c.price}</option>)}
          </select>
        </label>
        {chosen?.preparation && <p style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Preparation: {chosen.preparation}</p>}
        <label style={fld}>Remarks<input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Outside prescription from Dr. …" /></label>
        {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
        <div style={{ display: "flex", gap: 8 }}><Button type="submit" loading={busy}>Create order</Button><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button></div>
      </form>
    </div>
  );
}

export default function LabPage() {
  const toast = useToast();
  const [role] = useState(() => getSessionUser()?.role ?? "");
  const canProcess = role === "LAB_TECH" || role === "ADMIN";
  const [ordering, setOrdering] = useState(false);
  const [tests, setTests] = useState<LabTest[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [entering, setEntering] = useState<LabTest | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setTests((await labApi.list()).data as LabTest[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load lab tests.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  const advance = async (t: LabTest, status: string) => {
    setBusy(t.id);
    try {
      await labApi.updateStatus(t.id, status);
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not update status");
    } finally {
      setBusy(null);
    }
  };

  const stats = useMemo(() => {
    const list = tests ?? [];
    const today = new Date().toDateString();
    return [
      { label: "Ordered today", value: list.filter((t) => new Date(t.createdAt).toDateString() === today).length, icon: <FlaskConical className="w-6 h-6" /> },
      { label: "Awaiting sample", value: list.filter((t) => t.status === "ORDERED").length, icon: <AlertCircle className="w-6 h-6" /> },
      { label: "In progress", value: list.filter((t) => t.status === "SAMPLE_COLLECTED" || t.status === "PROCESSING").length, icon: <Clock className="w-6 h-6" /> },
      { label: "Completed", value: list.filter((t) => t.status === "COMPLETED").length, icon: <CheckCircle2 className="w-6 h-6" /> },
    ];
  }, [tests]);

  const visible = (tests ?? []).filter((t) => filter === "ALL" || t.status === filter);

  return (
    <div className="animate-fadeIn">
      <div className="page-header">
        <div>
          <h1 className="page-title">Laboratory</h1>
          <p className="page-subtitle">Sample collection, processing and result release. Doctors order from their workspace; the lab desk can order walk-in tests here.</p>
        </div>
        {canProcess && <Button size="sm" onClick={() => setOrdering(true)}><Plus size={14} /> New test order</Button>}
      </div>
      {ordering && <NewOrderModal onClose={() => setOrdering(false)} onDone={() => { setOrdering(false); void load(); }} />}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "16px", marginBottom: "24px" }}>
        {stats.map((s) => (
          <div key={s.label} className="stat-card blue" style={{ padding: "20px" }}>
            <div style={{ marginBottom: "10px", color: "var(--primary)" }}>{s.icon}</div>
            <div style={{ fontSize: "26px", fontWeight: "800", fontFamily: "var(--font-manrope, Manrope)", color: "var(--text-primary)" }}>{tests ? s.value : "—"}</div>
            <div style={{ fontSize: "13px", color: "var(--text-tertiary)", marginTop: "4px" }}>{s.label}</div>
          </div>
        ))}
      </div>

      {error ? <ErrorCard message={error} onRetry={load} /> : (
        <div className="table-wrapper">
          <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--border-subtle)", display: "flex", gap: 6, flexWrap: "wrap" }}>
            {FILTERS.map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={`btn btn-sm ${filter === f ? "btn-primary" : "btn-ghost"}`}>
                {f === "ALL" ? "All" : f.replace("_", " ").toLowerCase()}
              </button>
            ))}
          </div>
          {!tests ? (
            <div style={{ padding: 20, display: "grid", gap: 8 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={44} />)}</div>
          ) : visible.length === 0 ? (
            <EmptyState icon="🧪" title="No tests" description="Tests ordered by doctors appear here." />
          ) : (
            <table className="table">
              <thead><tr><th>Test ID</th><th>Patient</th><th>Test</th><th>Ordered</th><th>Collection</th><th>Status</th><th style={{ textAlign: "right" }}>Action</th></tr></thead>
              <tbody>
                {visible.map((t) => {
                  const next = NEXT_STATUS[t.status];
                  return (
                    <tr key={t.id}>
                      <td style={{ fontFamily: "monospace", fontSize: 12 }}>{t.testId}</td>
                      <td>{t.patient.firstName} {t.patient.lastName}<div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{t.patient.patientId}</div></td>
                      <td style={{ color: "var(--text-primary)" }}>{t.testName}</td>
                      <td>{formatDate(t.createdAt)}</td>
                      <td>{t.collectionScheduledAt ? `${formatDate(t.collectionScheduledAt)} ${formatDate(t.collectionScheduledAt, "time")}` : "—"}</td>
                      <td><StatusBadge status={t.status} /></td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {canProcess && next && <Button size="sm" variant="secondary" loading={busy === t.id} onClick={() => advance(t, next.status)}>{next.label}</Button>}
                        {canProcess && (t.status === "SAMPLE_COLLECTED" || t.status === "PROCESSING") && (
                          <Button size="sm" style={{ marginLeft: 6 }} onClick={() => setEntering(t)}>Enter results</Button>
                        )}
                        {canProcess && t.status === "COMPLETED" && <Button size="sm" variant="ghost" onClick={() => setEntering(t)}>Amend results</Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
      {entering && <ResultsDialog test={entering} onClose={() => setEntering(null)} onSaved={() => { setEntering(null); void load(); }} />}
    </div>
  );
}
