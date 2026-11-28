"use client";

import { X } from "lucide-react";
import { Button, Card, EmptyState } from "@/components/ui";
import { formatDate } from "@/lib/utils";
import { AVAILABILITY_LABELS, REPORT_CATEGORY_LABELS, type ReportSummary } from "@/types/portal";
import { ReportBody, useReportOpener } from "./report-shared";
import type { ClientExperimentEvent, EventProperties } from "@/services/experiment-events";

/**
 * Variant A — Traditional experience (control).
 * The existing OxicareOS pattern: one flat table sorted by date, a status column, and a
 * "View" action that opens the report in a dialog. No grouping, search or guidance.
 */
export function TraditionalReportList({
  reports,
  track,
}: {
  reports: ReportSummary[];
  track: (e: ClientExperimentEvent, p?: EventProperties) => void;
}) {
  const { opened, open, close, loadingId, error } = useReportOpener(track);

  if (!reports.length) {
    return (
      <Card>
        <EmptyState icon="📄" title="No reports" description="Reports will be listed here when they are available." />
      </Card>
    );
  }

  return (
    <>
      <div className="table-wrapper">
        <table className="table">
          <thead>
            <tr>
              <th>Report</th>
              <th>Type</th>
              <th>Date</th>
              <th>Status</th>
              <th style={{ textAlign: "right" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <td style={{ fontWeight: 500, color: "var(--text-primary)" }}>
                  {r.title}
                  {error?.id === r.id && <div style={{ fontSize: 12, color: "var(--error)", marginTop: 2 }}>{error.message}</div>}
                </td>
                <td>{REPORT_CATEGORY_LABELS[r.category]}</td>
                <td>{formatDate(r.date)}</td>
                <td>{AVAILABILITY_LABELS[r.availability]}</td>
                <td style={{ textAlign: "right" }}>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={r.availability !== "AVAILABLE"}
                    loading={loadingId === r.id}
                    onClick={() => open(r, "table")}
                  >
                    View
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {opened && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={opened.summary.title}
          onClick={close}
          style={{ position: "fixed", inset: 0, background: "var(--bg-overlay)", zIndex: 600, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}
        >
          <div
            className="card animate-scaleIn"
            onClick={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: 760, maxHeight: "90vh", overflowY: "auto", padding: 24 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: "var(--text-primary)" }}>{opened.summary.title}</h2>
              <button onClick={close} aria-label="Close" className="btn btn-ghost btn-sm">
                <X size={16} />
              </button>
            </div>
            <ReportBody opened={opened} />
          </div>
        </div>
      )}
    </>
  );
}
