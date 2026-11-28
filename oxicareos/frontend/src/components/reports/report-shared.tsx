"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Droplet, HeartPulse, ScanLine, TestTube, FlaskConical, FileText, ClipboardList, File as FileIcon, CheckCircle2, Clock, AlertCircle, XCircle } from "lucide-react";
import { ApiError, portalApi } from "@/lib/api";
import { Badge, Spinner } from "@/components/ui";
import { formatDate } from "@/lib/utils";
import type { EventProperties, ClientExperimentEvent } from "@/services/experiment-events";
import { AVAILABILITY_LABELS, type ReportAvailability, type ReportCategory, type ReportDetail, type ReportSummary } from "@/types/portal";

export const CATEGORY_ICON: Record<ReportCategory, typeof Droplet> = {
  BLOOD: Droplet,
  CARDIAC: HeartPulse,
  IMAGING: ScanLine,
  URINE: TestTube,
  OTHER_LAB: FlaskConical,
  DISCHARGE: ClipboardList,
  PRESCRIPTION: FileText,
  OTHER: FileIcon,
};

const AVAILABILITY_BADGE: Record<ReportAvailability, { variant: "green" | "blue" | "orange" | "gray"; icon: typeof Clock }> = {
  AVAILABLE: { variant: "green", icon: CheckCircle2 },
  PROCESSING: { variant: "blue", icon: Clock },
  AWAITING_SAMPLE: { variant: "orange", icon: AlertCircle },
  CANCELLED: { variant: "gray", icon: XCircle },
};

export function AvailabilityBadge({ availability }: { availability: ReportAvailability }) {
  const { variant, icon: Icon } = AVAILABILITY_BADGE[availability];
  return (
    <Badge variant={variant}>
      <Icon size={12} style={{ marginRight: 4 }} aria-hidden />
      {AVAILABILITY_LABELS[availability]}
    </Badge>
  );
}

export function failureReason(error: unknown): EventProperties["reason"] {
  if (error instanceof ApiError) {
    if (error.status === 0) return "NETWORK";
    if (error.status === 404) return "NOT_FOUND";
    if (error.status === 403) return "FORBIDDEN";
  }
  return "UNAVAILABLE";
}

export interface OpenedReport {
  summary: ReportSummary;
  detail?: ReportDetail;
  file?: { url: string; type: string };
}

/**
 * Loads a report for display and reports the browser-side experiment events around it.
 * The successful access itself (report_access_completed) is recorded by the server when it
 * delivers the report, so it cannot be faked or double-counted from here.
 */
export function useReportOpener(track: (e: ClientExperimentEvent, p?: EventProperties) => void) {
  const [opened, setOpened] = useState<OpenedReport | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const fileUrl = useRef<string | null>(null);

  const close = useCallback(() => {
    if (fileUrl.current) URL.revokeObjectURL(fileUrl.current);
    fileUrl.current = null;
    setOpened(null);
  }, []);

  useEffect(() => close, [close]);

  const open = useCallback(
    async (summary: ReportSummary, surface: NonNullable<EventProperties["surface"]>) => {
      if (summary.availability !== "AVAILABLE") return;
      close();
      setError(null);
      setLoadingId(summary.id);
      track("report_access_started", { category: summary.category, surface, source: summary.source });
      try {
        if (summary.hasFile) {
          const file = await portalApi.reportFile(summary.id);
          fileUrl.current = file.url;
          setOpened({ summary, file });
        } else {
          const res = await portalApi.report(summary.id);
          setOpened({ summary, detail: res.data as ReportDetail });
        }
      } catch (e) {
        track("report_access_failed", { category: summary.category, surface, reason: failureReason(e), source: summary.source });
        setError({ id: summary.id, message: e instanceof Error ? e.message : "Could not open the report." });
      } finally {
        setLoadingId(null);
      }
    },
    [close, track],
  );

  return { opened, open, close, loadingId, error };
}

/** Lab result or file preview. Shared by both experiment variants. */
export function ReportBody({ opened, compact = false }: { opened: OpenedReport; compact?: boolean }) {
  const { detail, file, summary } = opened;

  if (file) {
    const isImage = file.type.startsWith("image/");
    return (
      <div>
        {isImage ? (
          // eslint-disable-next-line @next/next/no-img-element -- authenticated blob URL, not optimizable
          <img src={file.url} alt={summary.title} style={{ maxWidth: "100%", borderRadius: 10, border: "1px solid var(--border-default)" }} />
        ) : (
          <iframe
            src={file.url}
            title={summary.title}
            style={{ width: "100%", height: compact ? 420 : 560, border: "1px solid var(--border-default)", borderRadius: 10, background: "#fff" }}
          />
        )}
        <a href={file.url} download={`${summary.title}.${isImage ? "img" : "pdf"}`} className="btn btn-secondary btn-sm" style={{ marginTop: 10 }}>
          Download
        </a>
      </div>
    );
  }

  if (!detail) return <Spinner />;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ background: "var(--surface-2)", border: "1px solid var(--border-default)", borderRadius: 12, padding: 16 }}>
        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", color: "var(--text-tertiary)", textTransform: "uppercase", marginBottom: 6 }}>Result</div>
        <div style={{ fontSize: 15, color: "var(--text-primary)", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
          {detail.results}
          {detail.unit && detail.unit !== "mixed" ? ` ${detail.unit}` : ""}
        </div>
        {detail.normalRange && (
          <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 8 }}>
            Reference range: <span style={{ color: "var(--text-primary)" }}>{detail.normalRange}</span>
          </div>
        )}
        {detail.remarks && <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 8 }}>Lab remarks: {detail.remarks}</div>}
      </div>
      {detail.reviewNote ? (
        <div style={{ fontSize: 13, color: "var(--text-secondary)", borderLeft: "3px solid var(--success)", paddingLeft: 12 }}>
          <strong style={{ color: "var(--text-primary)" }}>Doctor&apos;s note:</strong> {detail.reviewNote}
        </div>
      ) : null}
      <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
        Collected {detail.collectedAt ? formatDate(detail.collectedAt) : "—"} · Reported {detail.completedAt ? formatDate(detail.completedAt) : "—"}
        {" · "}Results are for your information. Please discuss them with your doctor before making any health decision.
      </div>
    </div>
  );
}
