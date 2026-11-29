"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList } from "recharts";
import { FlaskRound, Users, Eye, Target, Timer, AlertTriangle, Copy, CircleCheck, CirclePause, CircleAlert } from "lucide-react";
import { experimentApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { Badge, Button, Card, PageHeader, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard, Notice, sectionTitle } from "@/components/portal/common";

const EXPERIMENT_KEYS = [
  { key: "patient_report_access_experiment", label: "Report access (patients)" },
  { key: "triage_handoff_cta_experiment", label: "Triage booking CTA (guests)" },
] as const;
type ExpKey = (typeof EXPERIMENT_KEYS)[number]["key"];

interface Governance {
  flagsmith: { configured: boolean; mode: string };
  killSwitches: { ops_ai_paused: boolean };
  flags: { name: string; enabled: boolean; source: string }[];
  webhookConfigured: boolean;
  events: { id: string; action: string; entityId: string | null; createdAt: string; metadata: { scope?: string; before?: { enabled?: boolean; value?: string }; after?: { enabled?: boolean; value?: string }; summary?: string } | null }[];
}

/** Control-plane status and the Flagsmith change log (webhook → audit log). */
function GovernancePanel() {
  const [g, setG] = useState<Governance | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setG((await experimentApi.governance()).data as Governance);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load governance data.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial load
    const id = setInterval(() => void load(), 15_000);
    return () => clearInterval(id);
  }, [load]);
  if (error) return <ErrorCard message={error} onRetry={load} />;
  if (!g) return <Skeleton height={160} borderRadius={16} />;
  const fmt = (x?: { enabled?: boolean; value?: string }) => (x ? `${x.enabled === undefined ? "" : x.enabled ? "ON" : "OFF"}${x.value ? ` · ${x.value}` : ""}` : "—");
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
        <Card>
          <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Flagsmith evaluation</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{!g.flagsmith.configured ? "Not configured" : g.flagsmith.mode === "local" ? "Local evaluation · 0 network calls/request" : "Remote evaluation"}</div>
        </Card>
        <Card>
          <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Kill switch ops_ai_paused</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4, color: g.killSwitches.ops_ai_paused ? "var(--error)" : "var(--success)" }}>{g.killSwitches.ops_ai_paused ? "AI PAUSED" : "AI running"}</div>
        </Card>
        <Card>
          <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Governance webhook</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{g.webhookConfigured ? "HMAC secret set" : "Not configured"}</div>
        </Card>
      </div>
      <Card>
        <h3 style={sectionTitle}>Flags (environment, live)</h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
          {g.flags.map((f) => (
            <span key={f.name} style={{ fontFamily: "var(--font-mono, monospace)", fontSize: 12, padding: "4px 8px", borderRadius: 8, background: f.enabled ? "rgba(16,185,129,0.12)" : "var(--surface-2)", color: "var(--text-primary)" }}>
              {f.enabled ? "●" : "○"} {f.name}
            </span>
          ))}
        </div>
      </Card>
      <Card padding="0">
        <div style={{ padding: "16px 20px 0" }}>
          <h3 style={sectionTitle}>Feature governance audit log</h3>
          <p style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Every change made in the Flagsmith dashboard arrives through an HMAC-verified webhook. Who made the change is not stored.</p>
        </div>
        {g.events.length === 0 ? (
          <p style={{ padding: 20, fontSize: 13, color: "var(--text-secondary)" }}>No changes received yet.</p>
        ) : (
          <div className="table-wrapper">
            <table className="table">
              <thead><tr><th>Time</th><th>Flag</th><th>Change</th><th>Scope</th><th>Event</th></tr></thead>
              <tbody>
                {g.events.map((e) => (
                  <tr key={e.id}>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>{formatDate(e.createdAt)} {formatDate(e.createdAt, "time")}</td>
                    <td><code>{e.entityId ?? "—"}</code></td>
                    <td>{e.metadata?.summary ?? `${fmt(e.metadata?.before)} → ${fmt(e.metadata?.after)}`}</td>
                    <td>{e.metadata?.scope ?? "—"}</td>
                    <td><code>{e.action}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
const BAR = "#3B82F6"; // single series; validated against the dark surface

type V = "A" | "B";
interface VariantStats {
  variant: V; label: string; assigned: number; exposed: number; converted: number;
  conversionRate: number | null; subjectsWithFailure: number; failureRate: number | null; failureEvents: number;
  accessStartedEvents: number; medianTimeToAccessMs: number | null; p75TimeToAccessMs: number | null; searchUsers: number;
}
interface Results {
  experiment: { key: string; name: string; version: number; hypothesis: string; variants: Record<V, { label: string; description: string }>; primaryEvent: string; minSamplePerVariant: number };
  status: { active: boolean; flagEnabled: boolean; flagSource: string; flagsmithConfigured: boolean };
  population: "real" | "synthetic";
  otherPopulationAssignments: number;
  results: {
    variants: Record<V, VariantStats>;
    comparison: { absoluteDifference: number | null; relativeLift: number | null; zScore: number | null; pValue: number | null; ci95: [number, number] | null; significant: boolean; sampleSufficient: boolean };
    interpretation: string; firstAssignmentAt: string | null; lastEventAt: string | null; durationDays: number | null;
  };
  eventCounts: Record<string, Record<string, number>>;
}
interface DemoSubject { email: string; subjectId: string; variant: V | null; assignedAt: string | null }

const pct = (x: number | null | undefined, digits = 1) => (x === null || x === undefined ? "—" : `${(x * 100).toFixed(digits)}%`);
const secs = (ms: number | null) => (ms === null ? "—" : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60_000).toFixed(1)} min`);

function StatusPill({ status }: { status: Results["status"] }) {
  if (!status.flagsmithConfigured) return <Badge variant="orange"><CircleAlert size={12} style={{ marginRight: 4 }} />Flagsmith not configured</Badge>;
  if (status.flagSource !== "FLAGSMITH") return <Badge variant="orange"><CircleAlert size={12} style={{ marginRight: 4 }} />Flag missing in Flagsmith</Badge>;
  return status.active
    ? <Badge variant="green"><CircleCheck size={12} style={{ marginRight: 4 }} />Running</Badge>
    : <Badge variant="gray"><CirclePause size={12} style={{ marginRight: 4 }} />Stopped (flag off)</Badge>;
}

export default function ExperimentsPage() {
  const [tab, setTab] = useState<ExpKey | "governance">("patient_report_access_experiment");
  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <div role="tablist" aria-label="Experiments and governance" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {EXPERIMENT_KEYS.map((e) => (
          <button key={e.key} role="tab" aria-selected={tab === e.key} onClick={() => setTab(e.key)} className={`btn btn-sm ${tab === e.key ? "btn-primary" : "btn-secondary"}`}>{e.label}</button>
        ))}
        <button role="tab" aria-selected={tab === "governance"} onClick={() => setTab("governance")} className={`btn btn-sm ${tab === "governance" ? "btn-primary" : "btn-secondary"}`}>Flagsmith governance</button>
      </div>
      {tab === "governance" ? <><PageHeader title="Flagsmith governance" subtitle="Control-plane status, live flags and the audit trail of every flag change." /><GovernancePanel /></> : <ExperimentResults key={tab} expKey={tab} />}
    </div>
  );
}

function ExperimentResults({ expKey: KEY }: { expKey: ExpKey }) {
  const toast = useToast();
  const [population, setPopulation] = useState<"real" | "synthetic">("real");
  const [data, setData] = useState<Results | null>(null);
  const [subjects, setSubjects] = useState<DemoSubject[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [res, demo] = await Promise.all([experimentApi.results(KEY, population), experimentApi.demoSubjects(KEY)]);
      setData(res.data as Results);
      setSubjects(demo.data as DemoSubject[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load experiment results.");
    }
  }, [population, KEY]);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- load on population change
  }, [load]);

  if (error) return <ErrorCard message={error} onRetry={load} />;
  if (!data) return <div style={{ display: "grid", gap: 16 }}><Skeleton height={60} width={360} /><Skeleton height={240} borderRadius={16} /></div>;

  const { experiment: exp, results: r, status } = data;
  const A = r.variants.A;
  const B = r.variants.B;
  const c = r.comparison;
  const chartData = (["A", "B"] as V[]).map((v) => ({
    name: `${v} · ${r.variants[v].label}`,
    rate: r.variants[v].conversionRate === null ? 0 : +(r.variants[v].conversionRate! * 100).toFixed(1),
    hasData: r.variants[v].exposed > 0,
    label: r.variants[v].exposed ? `${pct(r.variants[v].conversionRate)} (${r.variants[v].converted}/${r.variants[v].exposed})` : "no exposures",
  }));

  const isReport = KEY === "patient_report_access_experiment";
  const rows: { label: string; a: string; b: string; hint?: string }[] = [
    { label: "Assigned users", a: String(A.assigned), b: String(B.assigned), hint: "Flagsmith bucketed and stored" },
    { label: isReport ? "Exposed users" : "Exposed guests", a: String(A.exposed), b: String(B.exposed), hint: isReport ? "Report UI actually rendered on screen" : "Booking button actually rendered on screen" },
    { label: isReport ? "Completed a report access" : "Booked with consent", a: String(A.converted), b: String(B.converted), hint: "Server-observed, after exposure" },
    { label: "Completion rate (primary)", a: pct(A.conversionRate), b: pct(B.conversionRate) },
    { label: isReport ? "Median time to access" : "Median time to booking", a: secs(A.medianTimeToAccessMs), b: secs(B.medianTimeToAccessMs), hint: isReport ? "First exposure → first completed access" : "CTA shown → booking confirmed" },
    { label: "75th percentile time", a: secs(A.p75TimeToAccessMs), b: secs(B.p75TimeToAccessMs) },
    ...(isReport ? [
      { label: "Users with a failed access", a: `${A.subjectsWithFailure} (${pct(A.failureRate)})`, b: `${B.subjectsWithFailure} (${pct(B.failureRate)})` },
      { label: "Access attempts started", a: String(A.accessStartedEvents), b: String(B.accessStartedEvents) },
    ] : []),
    ...(KEY === "patient_report_access_experiment" ? [{ label: "Users who searched", a: String(A.searchUsers), b: String(B.searchUsers), hint: "Search exists in B only" }] : []),
  ];

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <PageHeader title="Experiments" subtitle="Product experiments controlled by Flagsmith, measured in OxicareOS." />

      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <FlaskRound size={18} style={{ color: "var(--primary)" }} aria-hidden />
              <h2 style={{ fontSize: 18, fontWeight: 700, color: "var(--text-primary)" }}>{exp.name}</h2>
              <StatusPill status={status} />
              <Badge variant="gray">v{exp.version}</Badge>
            </div>
            <code style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{exp.key}</code>
            <p style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 10, lineHeight: 1.6 }}><strong style={{ color: "var(--text-primary)" }}>Hypothesis:</strong> {exp.hypothesis}</p>
            <p style={{ fontSize: 13, color: "var(--text-tertiary)", marginTop: 6 }}>
              Primary metric: <code>{exp.primaryEvent}</code> rate among exposed users. Started {r.firstAssignmentAt ? formatDate(r.firstAssignmentAt) : "—"}
              {r.durationDays !== null ? ` · running ${r.durationDays < 1 ? `${Math.round(r.durationDays * 24)} h` : `${r.durationDays.toFixed(1)} days`}` : ""}
              {r.lastEventAt ? ` · last event ${formatDate(r.lastEventAt)} ${formatDate(r.lastEventAt, "time")}` : ""}
            </p>
          </div>
          <div role="tablist" aria-label="Population" style={{ display: "flex", gap: 6, height: "fit-content" }}>
            {(["real", "synthetic"] as const).map((p) => (
              <button key={p} role="tab" aria-selected={population === p} onClick={() => setPopulation(p)} className={`btn btn-sm ${population === p ? "btn-primary" : "btn-secondary"}`}>
                {p === "real" ? "Real users" : "Synthetic / demo"}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12, marginTop: 16 }}>
          {(["A", "B"] as V[]).map((v) => (
            <div key={v} style={{ padding: 14, borderRadius: 12, background: "var(--surface-2)", border: "1px solid var(--border-default)" }}>
              <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 14 }}>Variant {v} — {exp.variants[v].label}{v === "A" ? " (control)" : ""}</div>
              <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4 }}>{exp.variants[v].description}</div>
            </div>
          ))}
        </div>
      </Card>

      {population === "synthetic" ? (
        <div role="note" style={{ padding: 14, borderRadius: 12, border: "1px solid var(--warning)", background: "rgba(217,119,6,0.1)", color: "var(--text-primary)", fontSize: 13.5, display: "flex", gap: 10 }}>
          <AlertTriangle size={18} style={{ color: "var(--warning)", flexShrink: 0 }} aria-hidden />
          <span><strong>Synthetic / demo traffic.</strong> These numbers come from seeded demo accounts used to demonstrate the pipeline. They are not real-world findings and must not be used to judge the hypothesis.</span>
        </div>
      ) : (
        <Notice>Real users only. {data.otherPopulationAssignments} synthetic/demo assignment(s) are excluded from these results.</Notice>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 16 }}>
        {[
          { label: "Assigned", value: A.assigned + B.assigned, icon: Users },
          { label: "Exposed", value: A.exposed + B.exposed, icon: Eye },
          { label: "Converted", value: A.converted + B.converted, icon: Target },
          { label: "Difference B − A", value: c.absoluteDifference === null ? "—" : `${c.absoluteDifference >= 0 ? "+" : ""}${(c.absoluteDifference * 100).toFixed(1)} pts`, icon: Timer },
        ].map((s) => (
          <div key={s.label} className="stat-card blue" style={{ padding: 18 }}>
            <s.icon size={18} style={{ color: "var(--primary)", marginBottom: 8 }} aria-hidden />
            <div style={{ fontSize: 24, fontWeight: 800, color: "var(--text-primary)", fontFamily: "var(--font-manrope)" }}>{s.value}</div>
            <div style={{ fontSize: 13, color: "var(--text-tertiary)" }}>{s.label}</div>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
        <Card>
          <h3 style={sectionTitle}>Report access completion rate</h3>
          <div style={{ height: 240 }} role="img" aria-label={`Completion rate: A ${pct(A.conversionRate)}, B ${pct(B.conversionRate)}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 28, right: 8, left: -12, bottom: 0 }} barCategoryGap="35%">
                <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
                <XAxis dataKey="name" tick={{ fill: "var(--text-secondary)", fontSize: 12 }} axisLine={{ stroke: "var(--border-default)" }} tickLine={false} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fill: "var(--text-tertiary)", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--border-default)", borderRadius: 10, color: "var(--text-primary)", fontSize: 12 }}
                  formatter={(_v, _n, item) => [(item.payload as { label: string }).label, "Completion"]}
                />
                <Bar dataKey="rate" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={72} isAnimationActive={false}>
                  <LabelList dataKey="label" position="top" style={{ fill: "var(--text-primary)", fontSize: 12, fontWeight: 600 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <h3 style={sectionTitle}>Statistical comparison</h3>
          <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 16px", fontSize: 13.5, color: "var(--text-secondary)" }}>
            <dt>Absolute difference (B − A)</dt><dd style={{ color: "var(--text-primary)" }}>{c.absoluteDifference === null ? "—" : `${(c.absoluteDifference * 100).toFixed(1)} percentage points`}</dd>
            <dt>Relative lift</dt><dd style={{ color: "var(--text-primary)" }}>{pct(c.relativeLift)}</dd>
            <dt>95% confidence interval</dt><dd style={{ color: "var(--text-primary)" }}>{c.ci95 ? `${(c.ci95[0] * 100).toFixed(1)} to ${(c.ci95[1] * 100).toFixed(1)} pts` : "—"}</dd>
            <dt>z / p-value</dt><dd style={{ color: "var(--text-primary)" }}>{c.zScore === null ? "—" : `${c.zScore.toFixed(2)} / ${c.pValue!.toFixed(4)}`}</dd>
            <dt>Sample per variant</dt><dd style={{ color: c.sampleSufficient ? "var(--success)" : "var(--warning)" }}>{A.exposed} / {B.exposed} exposed (minimum {exp.minSamplePerVariant})</dd>
          </dl>
          <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "var(--surface-2)", border: `1px solid ${c.significant ? "var(--success)" : "var(--border-default)"}`, fontSize: 13.5, lineHeight: 1.6, color: "var(--text-primary)" }}>
            <strong>Interpretation:</strong> {r.interpretation}
          </div>
          <p style={{ fontSize: 12, color: "var(--text-tertiary)", marginTop: 8 }}>Two-sided two-proportion z-test, α = 0.05, one pre-registered primary metric. Avoid stopping early on a significant peek.</p>
        </Card>
      </div>

      <Card padding="0">
        <div style={{ padding: "16px 20px 0" }}><h3 style={sectionTitle}>Metrics by variant</h3></div>
        <table className="table">
          <thead><tr><th>Metric</th><th>A · {A.label}</th><th>B · {B.label}</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}{row.hint && <div style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}>{row.hint}</div>}</td>
                <td style={{ color: "var(--text-primary)" }}>{row.a}</td>
                <td style={{ color: "var(--text-primary)" }}>{row.b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card padding="0">
        <div style={{ padding: "16px 20px 0" }}><h3 style={sectionTitle}>Raw event counts ({population})</h3></div>
        <table className="table">
          <thead><tr><th>Event</th><th>A</th><th>B</th></tr></thead>
          <tbody>
            {Object.keys(data.eventCounts).length === 0 ? (
              <tr><td colSpan={3} style={{ color: "var(--text-tertiary)" }}>No events recorded yet.</td></tr>
            ) : Object.entries(data.eventCounts).map(([name, counts]) => (
              <tr key={name}><td><code>{name}</code></td><td>{counts.A ?? 0}</td><td>{counts.B ?? 0}</td></tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card>
        <h3 style={sectionTitle}>Demo accounts → Flagsmith identities</h3>
        <p style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 12 }}>
          Synthetic accounts only. Flagsmith knows users only by these pseudonymous identifiers; to force a variant for a demo, add an identity override for the identifier in the Flagsmith dashboard. Real users&apos; identifiers are never listed.
        </p>
        <table className="table">
          <thead><tr><th>Demo login</th><th>Flagsmith identity</th><th>Stored variant</th></tr></thead>
          <tbody>
            {subjects.map((s) => (
              <tr key={s.subjectId}>
                <td>{s.email}</td>
                <td>
                  <code style={{ fontSize: 12 }}>{s.subjectId}</code>
                  <Button size="sm" variant="ghost" aria-label={`Copy identity for ${s.email}`} onClick={() => navigator.clipboard.writeText(s.subjectId).then(() => toast("success", "Identity copied"))}><Copy size={13} /></Button>
                </td>
                <td>{s.variant ? <Badge variant={s.variant === "B" ? "blue" : "gray"}>{s.variant}</Badge> : <span style={{ color: "var(--text-tertiary)" }}>not yet assigned</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
