"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Stethoscope, Pill, FileText, BedDouble, Upload } from "lucide-react";
import { PageHeader, Skeleton, Card, EmptyState } from "@/components/ui";
import { portalApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { ErrorCard } from "@/components/portal/common";

interface HistoryEvent { type: string; date: string; title: string; detail: string | null; link: string | null }
interface Vitals { recordedAt: string; temperature?: number; bloodPressureSystolic?: number; bloodPressureDiastolic?: number; heartRate?: number; oxygenSaturation?: number; weight?: number }

const ICONS: Record<string, typeof Stethoscope> = { VISIT: Stethoscope, PRESCRIPTION: Pill, REPORT: FileText, ADMISSION: BedDouble, UPLOAD: Upload };

export default function HealthHistoryPage() {
  const [data, setData] = useState<{ events: HistoryEvent[]; latestVitals: Vitals | null } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      setData((await portalApi.history()).data as typeof data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your history.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  if (error) return <ErrorCard message={error} onRetry={load} />;
  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <PageHeader title="Health history" subtitle="Your visits, prescriptions, reports and admissions in one timeline." />
      {data?.latestVitals && (
        <Card>
          <div style={{ fontSize: 12, color: "var(--text-tertiary)", marginBottom: 8 }}>Latest vitals · {formatDate(data.latestVitals.recordedAt)}</div>
          <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 14, color: "var(--text-primary)" }}>
            {data.latestVitals.bloodPressureSystolic && <span>BP {data.latestVitals.bloodPressureSystolic}/{data.latestVitals.bloodPressureDiastolic} mmHg</span>}
            {data.latestVitals.heartRate && <span>Pulse {data.latestVitals.heartRate} bpm</span>}
            {data.latestVitals.oxygenSaturation && <span>SpO₂ {data.latestVitals.oxygenSaturation}%</span>}
            {data.latestVitals.weight && <span>Weight {data.latestVitals.weight} kg</span>}
          </div>
        </Card>
      )}
      <Card>
        {!data ? (
          <div style={{ display: "grid", gap: 10 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={48} />)}</div>
        ) : data.events.length === 0 ? (
          <EmptyState title="No history yet" description="Your care history builds up here after your first visit." />
        ) : (
          <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {data.events.map((e, i) => {
              const Icon = ICONS[e.type] ?? FileText;
              const body = (
                <div style={{ display: "flex", gap: 14, padding: "12px 0", borderBottom: i < data.events.length - 1 ? "1px solid var(--border-subtle)" : "none" }}>
                  <div style={{ padding: 8, borderRadius: 10, background: "var(--surface-3)", height: "fit-content" }}><Icon size={16} style={{ color: "var(--text-secondary)" }} aria-hidden /></div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)" }}>{e.title}</div>
                    {e.detail && <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{e.detail}</div>}
                  </div>
                  <time style={{ fontSize: 12.5, color: "var(--text-tertiary)", whiteSpace: "nowrap" }}>{formatDate(e.date)}</time>
                </div>
              );
              return <li key={i}>{e.link ? <Link href={e.link}>{body}</Link> : body}</li>;
            })}
          </ol>
        )}
      </Card>
    </div>
  );
}
