"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FlaskConical, Clock, CheckCircle2, AlertCircle, X } from "lucide-react";
import { labApi } from "@/lib/api";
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
  patient: { firstName: string; lastName: string; patientId: string };
}

const NEXT_STATUS: Record<string, { status: string; label: string } | undefined> = {
  ORDERED: { status: "SAMPLE_COLLECTED", label: "Mark sample collected" },
  SAMPLE_COLLECTED: { status: "PROCESSING", label: "Start processing" },
};

const FILTERS = ["ALL", "ORDERED", "SAMPLE_COLLECTED", "PROCESSING", "COMPLETED", "CANCELLED"];

function ResultsDialog({ test, onClose, onSaved }: { test: LabTest; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ results: "", normalRange: "", unit: "", remarks: "" });
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await labApi.updateResults(test.id, {
        results: form.results,
        normalRange: form.normalRange || undefined,
        unit: form.unit || undefined,
        remarks: form.remarks || undefined,
      });
      toast("success", "Results saved. The report is now available to the patient.");
      onSaved();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : "Could not save results");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Enter results" onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--bg-overlay)", zIndex: 600, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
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
        <div style={{ display: "flex", gap: 8 }}><Button type="submit" loading={busy}>Save & release report</Button><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button></div>
      </form>
    </div>
  );
}

export default function LabPage() {
  const toast = useToast();
  const [role] = useState(() => getSessionUser()?.role ?? "");
  const canProcess = role === "LAB_TECH" || role === "ADMIN";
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
          <p className="page-subtitle">Sample collection, processing and result release. Doctors order tests from their workspace.</p>
        </div>
      </div>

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
