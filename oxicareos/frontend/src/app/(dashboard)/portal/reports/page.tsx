"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader, Skeleton, Button, Card } from "@/components/ui";
import { portalApi } from "@/lib/api";
import { useExperiment } from "@/hooks/use-experiment";
import { ExposureBoundary } from "@/components/experiments/ExposureBoundary";
import { TraditionalReportList } from "@/components/reports/TraditionalReportList";
import { GuidedReportAccess } from "@/components/reports/GuidedReportAccess";
import { ReportBody, useReportOpener } from "@/components/reports/report-shared";
import { UploadReportCard } from "@/components/portal/UploadReportCard";
import { ExplainReportLink } from "@/components/portal/MedviHandoff";
import type { ReportSummary } from "@/types/portal";

const EXPERIMENT = "patient_report_access_experiment";

function ReportsSkeleton() {
  return (
    <div style={{ display: "grid", gap: 10 }} aria-busy="true" aria-label="Loading reports">
      {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={64} borderRadius={14} />)}
    </div>
  );
}

/** Opens a report linked from elsewhere (history timeline, notifications). Not part of either variant. */
function DeepLinkedReport({ reports }: { reports: ReportSummary[] }) {
  const params = useSearchParams();
  const target = params.get("open");
  const noTrack = useCallback(() => {}, []);
  const { opened, open, close } = useReportOpener(noTrack);
  const report = reports.find((r) => r.id === target);

  useEffect(() => {
    if (report && report.availability === "AVAILABLE") void open(report, "dashboard");
  }, [report, open]);

  if (!opened) return null;
  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)" }}>{opened.summary.title}</h2>
        <Button size="sm" variant="ghost" onClick={close}>Close</Button>
      </div>
      <ReportBody opened={opened} compact />
    </Card>
  );
}

export default function PatientReportsPage() {
  const experiment = useExperiment(EXPERIMENT);
  const { track } = experiment;
  const [reports, setReports] = useState<ReportSummary[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await portalApi.reports();
      setReports(res.data as ReportSummary[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your reports.");
    }
  }, []);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  const ready = reports !== null && experiment.variant !== null;
  const onExposure = useCallback(() => {
    track("exposure");
    track("report_list_viewed", { resultCount: reports?.length ?? 0 });
  }, [track, reports]);

  return (
    <div className="animate-fadeIn">
      <PageHeader
        title="My reports"
        subtitle="Lab results and documents from your care at OxicareOS, plus reports you upload."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ExplainReportLink />
            <UploadReportCard onUploaded={load} />
          </div>
        }
      />

      {error ? (
        <Card>
          <div role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <span style={{ color: "var(--error)", fontSize: 14 }}>{error}</span>
            <Button variant="secondary" size="sm" onClick={load}>Retry</Button>
          </div>
        </Card>
      ) : !ready ? (
        <ReportsSkeleton />
      ) : (
        <>
          <Suspense fallback={null}>
            <DeepLinkedReport reports={reports} />
          </Suspense>
          <ExposureBoundary ready={ready} onExposure={onExposure}>
            {experiment.variant === "B" ? (
              <GuidedReportAccess reports={reports} track={track} />
            ) : (
              <TraditionalReportList reports={reports} track={track} />
            )}
          </ExposureBoundary>
        </>
      )}
    </div>
  );
}
