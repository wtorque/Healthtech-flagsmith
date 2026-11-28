"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader, Skeleton, Card, Button, EmptyState } from "@/components/ui";
import { portalApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { useFeature } from "@/lib/features";
import { useToast } from "@/components/ui/toast";
import { ErrorCard, StatusBadge } from "@/components/portal/common";

interface Test {
  id: string;
  testId: string;
  testName: string;
  status: string;
  createdAt: string;
  collectionScheduledAt?: string | null;
  collectedAt?: string | null;
  completedAt?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
  reportId: string;
  catalog?: { preparation?: string | null; sampleType?: string | null; turnaroundHours: number } | null;
}

const STEPS = [
  { key: "ORDERED", label: "Ordered" },
  { key: "SAMPLE_COLLECTED", label: "Sample collected" },
  { key: "PROCESSING", label: "Processing" },
  { key: "COMPLETED", label: "Report ready" },
  { key: "REVIEWED", label: "Doctor reviewed" },
];

function stepIndex(t: Test) {
  if (t.reviewedAt) return 4;
  return Math.max(0, STEPS.findIndex((s) => s.key === t.status));
}

function ScheduleCollection({ test, onDone }: { test: Test; onDone: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!value) return;
    setBusy(true);
    try {
      await portalApi.scheduleCollection(test.id, new Date(value).toISOString());
      toast("success", "Sample collection booked");
      onDone();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not book collection");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap", marginTop: 12 }}>
      <div>
        <label className="label" htmlFor={`slot-${test.id}`}>{test.collectionScheduledAt ? "Change collection time" : "Book sample collection"}</label>
        <input id={`slot-${test.id}`} type="datetime-local" className="input" value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
      <Button size="sm" onClick={submit} loading={busy} disabled={!value}>Book</Button>
    </div>
  );
}

export default function PatientDiagnosticsPage() {
  const { enabled: booking } = useFeature("diagnostic_booking");
  const [tests, setTests] = useState<Test[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setTests((await portalApi.diagnostics()).data as Test[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load diagnostics.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <PageHeader title="Diagnostics" subtitle="Follow each test your doctor ordered, from sample to reviewed report." />
      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : !tests ? (
        <div style={{ display: "grid", gap: 12 }}>{[0, 1, 2].map((i) => <Skeleton key={i} height={120} borderRadius={16} />)}</div>
      ) : tests.length === 0 ? (
        <Card><EmptyState icon="🧪" title="No tests ordered" description="Tests ordered by your doctor will appear here." /></Card>
      ) : (
        tests.map((t) => {
          const idx = stepIndex(t);
          const cancelled = t.status === "CANCELLED";
          return (
            <Card key={t.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>{t.testName}</div>
                  <div style={{ fontSize: 12.5, color: "var(--text-tertiary)" }}>
                    {t.testId} · ordered {formatDate(t.createdAt)}
                    {t.catalog?.sampleType ? ` · ${t.catalog.sampleType} sample` : ""}
                    {t.catalog ? ` · results usually within ${t.catalog.turnaroundHours} h` : ""}
                  </div>
                </div>
                <StatusBadge status={t.status} />
              </div>
              {!cancelled && (
                <ol style={{ display: "flex", gap: 6, listStyle: "none", padding: 0, margin: "16px 0 0" }} aria-label="Test progress">
                  {STEPS.map((s, i) => (
                    <li key={s.key} style={{ flex: 1 }} aria-current={i === idx ? "step" : undefined}>
                      <div style={{ height: 4, borderRadius: 4, background: i <= idx ? "var(--primary)" : "var(--surface-4)" }} />
                      <div style={{ fontSize: 11, marginTop: 4, color: i <= idx ? "var(--text-primary)" : "var(--text-tertiary)" }}>{s.label}</div>
                    </li>
                  ))}
                </ol>
              )}
              {t.status === "ORDERED" && t.catalog?.preparation && (
                <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 12 }}><strong style={{ color: "var(--text-primary)" }}>How to prepare:</strong> {t.catalog.preparation}</p>
              )}
              {t.collectionScheduledAt && t.status === "ORDERED" && (
                <p style={{ fontSize: 13, color: "var(--secondary)", marginTop: 8 }}>Collection booked for {formatDate(t.collectionScheduledAt, "long")} {formatDate(t.collectionScheduledAt, "time")}</p>
              )}
              {booking && t.status === "ORDERED" && <ScheduleCollection test={t} onDone={load} />}
              {t.status === "COMPLETED" && (
                <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
                  <Link href={`/portal/reports?open=${t.reportId}`} className="btn btn-primary btn-sm">View report</Link>
                  {t.reviewNote && <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>Doctor: {t.reviewNote}</span>}
                </div>
              )}
            </Card>
          );
        })
      )}
    </div>
  );
}
