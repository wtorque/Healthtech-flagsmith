"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, X, Lock, FileText, ShieldCheck, Sparkles, Plus, Trash2 } from "lucide-react";
import { ApiError, clinicalApi, labApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { useFeature } from "@/lib/features";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard, Notice, StatusBadge, sectionTitle } from "@/components/portal/common";
import { REPORT_CATEGORY_LABELS, type ReportSummary } from "@/types/portal";

interface QueueItem {
  id: string;
  appointmentId: string;
  status: string;
  type: string;
  scheduledAt: string;
  symptoms?: string | null;
  consultationNotes?: string | null;
  diagnosis?: string | null;
  followUpDate?: string | null;
  followUpNotes?: string | null;
  requestedByPatient: boolean;
  recordsShared: boolean;
  triageBrief?: { described?: string; urgency?: string; tier?: number; specialty?: string; specialtyLabel?: string; questions?: string[] } | null;
  triageUrgencyTier?: number | null;
  triageConsentAt?: string | null;
  patient: { id: string; patientId: string; firstName: string; lastName: string; dateOfBirth: string; gender: string };
}

interface LabTest { id: string; testName: string; status: string; results?: string | null; normalRange?: string | null; unit?: string | null; completedAt?: string | null; reviewedAt?: string | null; createdAt: string }
interface PatientRecord {
  allergies: string[];
  chronicConditions: string[];
  bloodGroup?: string | null;
  vitals: { recordedAt: string; bloodPressureSystolic?: number; bloodPressureDiastolic?: number; heartRate?: number; oxygenSaturation?: number }[];
  appointments: { id: string; scheduledAt: string; status: string; diagnosis?: string | null; doctor: { specialization: string } }[];
  prescriptions: { id: string; prescriptionId: string; status: string; createdAt: string; diagnosis?: string | null; items: { medicine: { name: string }; dosage: string; frequency: string }[] }[];
  labTests: LabTest[];
  reports: ReportSummary[];
}
interface CatalogTest { code: string; name: string; category: string; price: number }
interface Medicine { id: string; name: string; unit: string }

const age = (dob: string) => Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 86_400_000));
const toLocalInput = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : "");

const TIER_LABEL: Record<number, { label: string; color: string; bg: string }> = {
  1: { label: "Tier 1 · Self-care", color: "var(--status-ok)", bg: "var(--status-ok-tint)" },
  2: { label: "Tier 2 · Specialist", color: "var(--status-warn)", bg: "var(--status-warn-tint)" },
  3: { label: "Tier 3 · Emergency", color: "var(--status-critical)", bg: "var(--status-critical-tint)" },
};

function TierBadge({ tier }: { tier?: number | null }) {
  if (!tier || !TIER_LABEL[tier]) return null;
  const t = TIER_LABEL[tier];
  return <span style={{ fontSize: 11, fontWeight: 700, color: t.color, background: t.bg, padding: "2px 8px", borderRadius: 999 }}>{t.label}</span>;
}

/** Pre-consultation brief the patient consented to share from the guest symptom check. */
function TriageBriefCard({ appt }: { appt: QueueItem }) {
  const b = appt.triageBrief;
  if (!b) return null;
  return (
    <Card>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <ShieldCheck size={16} style={{ color: "var(--status-ok)" }} aria-hidden />
        <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>Pre-consultation triage brief</span>
        <TierBadge tier={appt.triageUrgencyTier} />
      </div>
      <p style={{ fontSize: 12, color: "var(--text-tertiary)", marginTop: 4 }}>
        Shared with consent{appt.triageConsentAt ? ` on ${formatDate(appt.triageConsentAt)} ${formatDate(appt.triageConsentAt, "time")}` : ""}. From an automated symptom check; personal details were masked. Not a diagnosis.
      </p>
      <dl style={{ display: "grid", gap: 6, marginTop: 10, fontSize: 13 }}>
        <div><dt style={{ fontWeight: 600, display: "inline" }}>Patient described: </dt><dd style={{ display: "inline" }}>{b.described}</dd></div>
        <div><dt style={{ fontWeight: 600, display: "inline" }}>Suggested specialty: </dt><dd style={{ display: "inline" }}>{b.specialtyLabel ?? b.specialty}</dd></div>
        {b.questions && b.questions.length > 0 && (
          <div><dt style={{ fontWeight: 600 }}>Questions the patient wants to ask</dt><dd><ul style={{ paddingLeft: 18, marginTop: 2 }}>{b.questions.map((q) => <li key={q}>{q}</li>)}</ul></dd></div>
        )}
      </dl>
    </Card>
  );
}

/** Local-model brief (flag doctor_ai_summary, segment pilot_hospitals). A draft for the doctor to verify. */
function AiSummaryCard({ appt }: { appt: QueueItem }) {
  const { enabled } = useFeature("doctor_ai_summary");
  const [state, setState] = useState<{ kind: "idle" | "loading" } | { kind: "done"; bullets: string[]; recordsShared: boolean } | { kind: "error"; message: string }>({ kind: "idle" });
  if (!enabled) return null;
  const run = async () => {
    setState({ kind: "loading" });
    try {
      const d = (await clinicalApi.aiSummary(appt.id)).data as { bullets: string[]; recordsShared: boolean };
      setState({ kind: "done", bullets: d.bullets, recordsShared: d.recordsShared });
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : "Summary unavailable" });
    }
  };
  return (
    <Card>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <Sparkles size={16} style={{ color: "var(--primary)" }} aria-hidden />
          <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>AI doctor summary</span>
          <Badge variant="gray">Local model · data stays on server</Badge>
          <Badge variant="gray">Flagsmith: pilot hospitals</Badge>
        </div>
        <Button size="sm" variant="secondary" loading={state.kind === "loading"} onClick={() => void run()}>{state.kind === "done" ? "Regenerate" : "Generate summary"}</Button>
      </div>
      {state.kind === "done" && (
        <>
          <ol style={{ paddingLeft: 18, marginTop: 10, fontSize: 13, display: "grid", gap: 4 }}>{state.bullets.map((b, i) => <li key={i}>{b}</li>)}</ol>
          <p style={{ fontSize: 12, color: "var(--text-tertiary)", marginTop: 8 }}>AI draft from {state.recordsShared ? "the consented record and triage brief" : "the triage brief only (records not shared)"}. Verify before acting.</p>
        </>
      )}
      {state.kind === "error" && <p role="alert" style={{ fontSize: 13, color: "var(--error)", marginTop: 8 }}>{state.message}</p>}
    </Card>
  );
}

function RecordPanel({ appt }: { appt: QueueItem }) {
  const toast = useToast();
  const [record, setRecord] = useState<PatientRecord | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBlocked(null);
    setRecord(null);
    try {
      setRecord((await clinicalApi.record(appt.patient.id)).data as PatientRecord);
    } catch (e) {
      setBlocked(e instanceof ApiError && e.code === "CONSENT_REQUIRED" ? "The patient has not shared their records with their care team." : e instanceof Error ? e.message : "Record unavailable");
    }
  }, [appt.patient.id]);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- load on patient change
  }, [load]);

  const review = async (reportId: string) => {
    try {
      await clinicalApi.reviewReport(appt.patient.id, reportId, "Reviewed. Discuss at follow-up.");
      toast("success", "Marked as reviewed — the patient is notified.");
      void load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not mark reviewed");
    }
  };

  const openFile = async (reportId: string) => {
    try {
      const { url } = await clinicalApi.reportFile(appt.patient.id, reportId);
      window.open(url, "_blank", "noopener");
      // The new tab has loaded the blob by then; release the memory it holds.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "File unavailable");
    }
  };

  if (blocked) {
    return (
      <Card>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <Lock size={18} style={{ color: "var(--warning)" }} aria-hidden />
          <div>
            <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>Medical history not shared</div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{blocked} You can still record this consultation.</div>
          </div>
        </div>
      </Card>
    );
  }
  if (!record) return <Skeleton height={220} borderRadius={16} />;

  const labById = new Map(record.labTests.map((l) => [`lab_${l.id}`, l]));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Card>
        <h3 style={sectionTitle}>Clinical snapshot <span style={{ fontSize: 12, color: "var(--success)", fontWeight: 500, marginLeft: 6 }}><ShieldCheck size={12} style={{ display: "inline" }} /> shared by patient · access logged</span></h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, fontSize: 13, color: "var(--text-secondary)" }}>
          <div><strong style={{ color: "var(--text-primary)" }}>Allergies:</strong> {record.allergies.join(", ") || "None recorded"}</div>
          <div><strong style={{ color: "var(--text-primary)" }}>Conditions:</strong> {record.chronicConditions.join(", ") || "None recorded"}</div>
          {record.vitals[0] && (
            <div><strong style={{ color: "var(--text-primary)" }}>Last vitals:</strong> BP {record.vitals[0].bloodPressureSystolic}/{record.vitals[0].bloodPressureDiastolic}, HR {record.vitals[0].heartRate}</div>
          )}
        </div>
      </Card>
      <Card>
        <h3 style={sectionTitle}>Reports</h3>
        {record.reports.length === 0 ? <p style={{ fontSize: 13, color: "var(--text-tertiary)" }}>No reports.</p> : (
          <div style={{ display: "grid", gap: 8 }}>
            {record.reports.map((r) => {
              const lab = labById.get(r.id);
              return (
                <div key={r.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <div>
                      <span style={{ fontWeight: 600, color: "var(--text-primary)", fontSize: 14 }}>{r.title}</span>
                      <span style={{ fontSize: 12, color: "var(--text-tertiary)", marginLeft: 8 }}>{REPORT_CATEGORY_LABELS[r.category]} · {formatDate(r.date)}{r.uploadedBy === "PATIENT" ? " · uploaded by patient" : ""}</span>
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <StatusBadge status={r.availability === "AVAILABLE" ? (r.reviewedByDoctor ? "COMPLETED" : "READY") : (r.labStatus ?? "PROCESSING")} />
                      {r.hasFile && <Button size="sm" variant="ghost" onClick={() => openFile(r.id)}><FileText size={13} /> Open</Button>}
                      {r.availability === "AVAILABLE" && !r.reviewedByDoctor && <Button size="sm" variant="secondary" onClick={() => review(r.id)}>Mark reviewed</Button>}
                    </div>
                  </div>
                  {lab?.results && (
                    <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 6 }}>
                      {lab.results}{lab.unit && lab.unit !== "mixed" ? ` ${lab.unit}` : ""}{lab.normalRange ? ` (ref ${lab.normalRange})` : ""}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <Card>
        <h3 style={sectionTitle}>Previous visits & prescriptions</h3>
        <div style={{ display: "grid", gap: 6, fontSize: 13, color: "var(--text-secondary)" }}>
          {record.appointments.filter((a) => a.id !== appt.id).slice(0, 5).map((a) => (
            <div key={a.id}>{formatDate(a.scheduledAt)} · {a.doctor.specialization} · <StatusBadge status={a.status} /> {a.diagnosis ?? ""}</div>
          ))}
          {record.prescriptions.slice(0, 5).map((p) => (
            <div key={p.id}>{formatDate(p.createdAt)} · {p.prescriptionId} · {p.items.map((i) => `${i.medicine.name} ${i.dosage}`).join(", ")} <StatusBadge status={p.status} /></div>
          ))}
          {record.appointments.length <= 1 && record.prescriptions.length === 0 && <span style={{ color: "var(--text-tertiary)" }}>No earlier history.</span>}
        </div>
      </Card>
    </div>
  );
}

function ConsultationForm({ appt, onSaved }: { appt: QueueItem; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    consultationNotes: appt.consultationNotes ?? "",
    diagnosis: appt.diagnosis ?? "",
    followUpDate: toLocalInput(appt.followUpDate),
    followUpNotes: appt.followUpNotes ?? "",
  });
  const [busy, setBusy] = useState<string | null>(null);
  const save = async (status?: "IN_PROGRESS" | "COMPLETED") => {
    setBusy(status ?? "SAVE");
    try {
      const res = await clinicalApi.saveConsultation(appt.id, {
        ...form,
        followUpDate: form.followUpDate ? new Date(form.followUpDate + "T09:00:00").toISOString() : null,
        ...(status && { status }),
      });
      const followUp = (res.data as { followUp?: { appointmentId: string; scheduledAt: string } | null })?.followUp;
      toast("success", `${status === "COMPLETED" ? "Consultation completed" : "Notes saved"}${followUp ? ` · follow-up ${followUp.appointmentId} booked for ${formatDate(followUp.scheduledAt)}` : ""}`);
      onSaved();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card>
      <h3 style={sectionTitle}>Consultation notes</h3>
      <div style={{ display: "grid", gap: 12 }}>
        <textarea className="input" rows={4} aria-label="Consultation notes" placeholder="History, examination, plan…" value={form.consultationNotes} onChange={(e) => setForm({ ...form, consultationNotes: e.target.value })} />
        <input className="input" aria-label="Diagnosis" placeholder="Diagnosis / impression" value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} />
        <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 12 }}>
          <div><label className="label" htmlFor="fu-date">Follow-up date</label><input id="fu-date" type="date" className="input" value={form.followUpDate} onChange={(e) => setForm({ ...form, followUpDate: e.target.value })} /></div>
          <div><label className="label" htmlFor="fu-notes">Follow-up instructions</label><input id="fu-notes" className="input" value={form.followUpNotes} onChange={(e) => setForm({ ...form, followUpNotes: e.target.value })} /></div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button variant="secondary" onClick={() => save()} loading={busy === "SAVE"}>Save notes</Button>
          {appt.status !== "IN_PROGRESS" && appt.status !== "COMPLETED" && <Button variant="secondary" onClick={() => save("IN_PROGRESS")} loading={busy === "IN_PROGRESS"}>Start consultation</Button>}
          {appt.status !== "COMPLETED" && <Button onClick={() => save("COMPLETED")} loading={busy === "COMPLETED"}>Complete consultation</Button>}
        </div>
      </div>
    </Card>
  );
}

function OrdersPanel({ appt }: { appt: QueueItem }) {
  const toast = useToast();
  const [catalog, setCatalog] = useState<CatalogTest[]>([]);
  const [formulary, setFormulary] = useState<Medicine[]>([]);
  const [testCode, setTestCode] = useState("");
  const [items, setItems] = useState([{ medicineId: "", dosage: "", frequency: "", duration: "", quantity: 1 }]);
  const [diagnosis, setDiagnosis] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    labApi.catalog().then((r) => setCatalog(r.data as CatalogTest[])).catch(() => {});
    clinicalApi.formulary().then((r) => setFormulary(r.data as Medicine[])).catch(() => {});
  }, []);

  const orderTest = async () => {
    if (!testCode) return;
    setBusy("test");
    try {
      await labApi.create({ patientId: appt.patient.id, appointmentId: appt.id, testCode });
      toast("success", "Test ordered — the patient can track it in their portal.");
      setTestCode("");
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not order test");
    } finally {
      setBusy(null);
    }
  };

  const prescribe = async () => {
    const valid = items.filter((i) => i.medicineId && i.dosage && i.frequency && i.duration && i.quantity > 0);
    if (!valid.length) return toast("error", "Add at least one complete medicine line.");
    setBusy("rx");
    try {
      await clinicalApi.prescribe({ patientId: appt.patient.id, appointmentId: appt.id, diagnosis: diagnosis || undefined, items: valid });
      toast("success", "Prescription issued");
      setItems([{ medicineId: "", dosage: "", frequency: "", duration: "", quantity: 1 }]);
      setDiagnosis("");
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not prescribe");
    } finally {
      setBusy(null);
    }
  };

  const setItem = (i: number, patch: Partial<(typeof items)[number]>) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <>
      <Card>
        <h3 style={sectionTitle}>Order a diagnostic test</h3>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select className="input" style={{ flex: 1, minWidth: 220 }} value={testCode} onChange={(e) => setTestCode(e.target.value)} aria-label="Diagnostic test">
            <option value="">Select a test</option>
            {catalog.map((t) => <option key={t.code} value={t.code}>{t.name} — ₹{t.price}</option>)}
          </select>
          <Button onClick={orderTest} loading={busy === "test"} disabled={!testCode}>Order test</Button>
        </div>
      </Card>
      <Card>
        <h3 style={sectionTitle}>Prescribe</h3>
        <div style={{ display: "grid", gap: 10 }}>
          <input className="input" placeholder="Diagnosis for this prescription" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} aria-label="Prescription diagnosis" />
          {items.map((it, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr 70px 36px", gap: 6 }}>
              <select className="input" value={it.medicineId} onChange={(e) => setItem(i, { medicineId: e.target.value })} aria-label="Medicine">
                <option value="">Medicine</option>
                {formulary.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input className="input" placeholder="Dose" value={it.dosage} onChange={(e) => setItem(i, { dosage: e.target.value })} aria-label="Dose" />
              <input className="input" placeholder="Frequency" value={it.frequency} onChange={(e) => setItem(i, { frequency: e.target.value })} aria-label="Frequency" />
              <input className="input" placeholder="Duration" value={it.duration} onChange={(e) => setItem(i, { duration: e.target.value })} aria-label="Duration" />
              <input className="input" type="number" min={1} value={it.quantity} onChange={(e) => setItem(i, { quantity: Number(e.target.value) })} aria-label="Quantity" />
              <button className="btn btn-ghost btn-sm" onClick={() => setItems((l) => l.filter((_, j) => j !== i))} disabled={items.length === 1} aria-label="Remove line"><Trash2 size={14} /></button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="ghost" size="sm" onClick={() => setItems((l) => [...l, { medicineId: "", dosage: "", frequency: "", duration: "", quantity: 1 }])}><Plus size={14} /> Add medicine</Button>
            <Button onClick={prescribe} loading={busy === "rx"}>Issue prescription</Button>
          </div>
        </div>
      </Card>
    </>
  );
}

export default function DoctorWorkspacePage() {
  const toast = useToast();
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setQueue((await clinicalApi.queue()).data as QueueItem[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your queue.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  // Optional new time per request: needed when the preferred time has passed or clashes.
  const [newTimes, setNewTimes] = useState<Record<string, string>>({});
  const decide = async (a: QueueItem, decision: "ACCEPT" | "DECLINE") => {
    try {
      const at = decision === "ACCEPT" ? newTimes[a.id] : undefined;
      await clinicalApi.decide(a.id, decision, at ? { scheduledAt: new Date(at).toISOString() } : undefined);
      toast("success", decision === "ACCEPT" ? "Consultation confirmed — patient notified" : "Request declined");
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not update");
    }
  };

  const requests = queue?.filter((a) => a.status === "REQUESTED") ?? [];
  const upcoming = queue?.filter((a) => a.status !== "REQUESTED") ?? [];
  const selected = queue?.find((a) => a.id === selectedId) ?? null;
  // Skeletons only while the first load is in flight; on failure the ErrorCard above explains.
  const loading = !queue && !error;
  const unavailable = <p style={{ fontSize: 13, color: "var(--text-tertiary)" }}>Queue unavailable.</p>;

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <PageHeader title="My workspace" subtitle="Consultation requests, today's patients, and patient-authorized records." />
      {error && <ErrorCard message={error} onRetry={load} />}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(280px, 360px) 1fr", gap: 20, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 16 }}>
          <Card padding="16px">
            <h2 style={sectionTitle}>Consultation requests {requests.length > 0 && <Badge variant="orange">{requests.length}</Badge>}</h2>
            {loading ? <Skeleton height={80} /> : !queue ? unavailable : requests.length === 0 ? <p style={{ fontSize: 13, color: "var(--text-tertiary)" }}>No pending requests.</p> : requests.map((a) => (
              <div key={a.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                <div style={{ fontWeight: 600, fontSize: 14, color: "var(--text-primary)" }}>{a.patient.firstName} {a.patient.lastName}</div>
                <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Prefers {formatDate(a.scheduledAt)} {formatDate(a.scheduledAt, "time")} · {a.recordsShared ? "records shared" : "records not shared"}</div>
                {a.triageUrgencyTier ? <div style={{ marginTop: 4 }}><TierBadge tier={a.triageUrgencyTier} /></div> : null}
                {a.symptoms && <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4 }}>“{a.symptoms}”</div>}
                <label className="label" style={{ display: "block", marginTop: 8 }}>Different time (optional)
                  <input className="input" type="datetime-local" value={newTimes[a.id] ?? ""} onChange={(e) => setNewTimes((t) => ({ ...t, [a.id]: e.target.value }))} />
                </label>
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <Button size="sm" onClick={() => decide(a, "ACCEPT")}><Check size={13} /> Accept</Button>
                  <Button size="sm" variant="ghost" onClick={() => decide(a, "DECLINE")}><X size={13} /> Decline</Button>
                </div>
              </div>
            ))}
          </Card>
          <Card padding="16px">
            <h2 style={sectionTitle}>Upcoming & today</h2>
            {loading ? <Skeleton height={120} /> : !queue ? unavailable : upcoming.length === 0 ? <p style={{ fontSize: 13, color: "var(--text-tertiary)" }}>No upcoming appointments.</p> : upcoming.map((a) => (
              <button
                key={a.id}
                onClick={() => setSelectedId(a.id)}
                className={`nav-item ${selectedId === a.id ? "active" : ""}`}
                style={{ width: "100%", border: "none", background: selectedId === a.id ? undefined : "transparent", cursor: "pointer", display: "block", textAlign: "left", margin: "2px 0", padding: "10px" }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                  <span style={{ fontWeight: 600 }}>{a.patient.firstName} {a.patient.lastName}</span>
                  <StatusBadge status={a.status} />
                </div>
                <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{formatDate(a.scheduledAt)} {formatDate(a.scheduledAt, "time")} · {a.type.replace("_", " ").toLowerCase()}</div>
              </button>
            ))}
          </Card>
        </div>

        <div style={{ display: "grid", gap: 16 }}>
          {!selected ? (
            <Card><EmptyState icon="🩺" title="Select a patient" description="Choose an appointment to see the patient's authorized record and document the consultation." /></Card>
          ) : (
            <>
              <Card>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text-primary)" }}>{selected.patient.firstName} {selected.patient.lastName}</div>
                    <div style={{ fontSize: 13, color: "var(--text-tertiary)" }}>{selected.patient.patientId} · {age(selected.patient.dateOfBirth)} y · {selected.patient.gender.toLowerCase()} · {selected.appointmentId}</div>
                  </div>
                  <StatusBadge status={selected.status} />
                </div>
                {selected.symptoms && <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 10 }}>Reason: {selected.symptoms}</p>}
              </Card>
              <Notice>Clinical decisions remain with you. Feature flags in OxicareOS only control which tools appear; they never change clinical data, thresholds or access.</Notice>
              <TriageBriefCard appt={selected} />
              <AiSummaryCard key={`ai-${selected.id}`} appt={selected} />
              <RecordPanel key={selected.patient.id} appt={selected} />
              <ConsultationForm key={selected.id} appt={selected} onSaved={load} />
              {selected.status !== "COMPLETED" && <OrdersPanel key={selected.id} appt={selected} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
