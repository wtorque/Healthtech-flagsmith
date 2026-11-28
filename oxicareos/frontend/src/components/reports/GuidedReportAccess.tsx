"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Search, ChevronDown, ChevronUp, Stethoscope, CalendarClock, Sparkles, CheckCircle2, ShieldCheck, ArrowRight } from "lucide-react";
import { Badge, Button, Card, EmptyState } from "@/components/ui";
import { formatDate } from "@/lib/utils";
import { REPORT_CATEGORY_LABELS, type ReportCategory, type ReportSummary } from "@/types/portal";
import { AvailabilityBadge, CATEGORY_ICON, ReportBody, useReportOpener } from "./report-shared";
import type { ClientExperimentEvent, EventProperties } from "@/services/experiment-events";

const NEW_WINDOW_MS = 7 * 86_400_000;

const AVAILABILITY_HELP: Record<string, string> = {
  PROCESSING: "Your sample is at the lab. You'll get a notification when results are ready.",
  AWAITING_SAMPLE: "The lab is waiting for your sample. Book a collection time to get results sooner.",
  CANCELLED: "This test was cancelled. Contact the clinic if you think this is a mistake.",
};

/**
 * Variant B — Guided experience.
 * Differences from A, each aimed at helping patients actually reach a report:
 *  1. "Start here" — the newest ready report is surfaced with a one-click action.
 *  2. Availability summary — ready / processing / awaiting sample at a glance.
 *  3. Category navigation with counts instead of one long list.
 *  4. Search across report names.
 *  5. Inline results (no dialog) and contextual next steps: book collection, ask a doctor.
 */
export function GuidedReportAccess({
  reports,
  track,
}: {
  reports: ReportSummary[];
  track: (e: ClientExperimentEvent, p?: EventProperties) => void;
}) {
  const { opened, open, close, loadingId, error } = useReportOpener(track);
  const [category, setCategory] = useState<ReportCategory | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const searchTracked = useRef(false);
  const [now] = useState(() => Date.now());

  const counts = useMemo(() => {
    const byCat = new Map<ReportCategory, number>();
    for (const r of reports) byCat.set(r.category, (byCat.get(r.category) ?? 0) + 1);
    return {
      byCat,
      ready: reports.filter((r) => r.availability === "AVAILABLE").length,
      processing: reports.filter((r) => r.availability === "PROCESSING").length,
      awaiting: reports.filter((r) => r.availability === "AWAITING_SAMPLE").length,
    };
  }, [reports]);

  const newest = useMemo(
    () => reports.find((r) => r.availability === "AVAILABLE" && now - new Date(r.date).getTime() < NEW_WINDOW_MS),
    [reports, now],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reports.filter(
      (r) =>
        (category === "ALL" || r.category === category) &&
        (!q || r.title.toLowerCase().includes(q) || REPORT_CATEGORY_LABELS[r.category].toLowerCase().includes(q)),
    );
  }, [reports, category, query]);

  const onSearch = (value: string) => {
    setQuery(value);
    if (value.trim() && !searchTracked.current) {
      searchTracked.current = true;
      track("report_search_used");
    }
  };

  const toggle = (r: ReportSummary, surface: "guided_card" | "inline_preview") => {
    if (opened?.summary.id === r.id) close();
    else void open(r, surface);
  };

  if (!reports.length) {
    return (
      <Card>
        <EmptyState
          icon="🩺"
          title="You don't have any reports yet"
          description="When your doctor orders a test, you'll be able to follow it here from sample collection to results. You can also upload reports from other hospitals below."
          action={<Link href="/portal/appointments" className="btn btn-secondary btn-sm">Request a consultation</Link>}
        />
      </Card>
    );
  }

  const categories = [...counts.byCat.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* 1. Start here */}
      {newest && (
        <div
          className="card"
          style={{ padding: 20, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", borderColor: "var(--border-primary)" }}
        >
          <div style={{ padding: 10, borderRadius: 12, background: "rgba(37,99,235,0.12)", color: "var(--primary)" }}>
            <Sparkles size={20} aria-hidden />
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: "var(--primary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>New result ready</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>{newest.title}</div>
            <div style={{ fontSize: 13, color: "var(--text-tertiary)" }}>Reported {formatDate(newest.date)}</div>
          </div>
          <Button onClick={() => toggle(newest, "inline_preview")} loading={loadingId === newest.id}>
            {opened?.summary.id === newest.id ? "Hide results" : "View results"} <ArrowRight size={14} />
          </Button>
          {opened?.summary.id === newest.id && (
            <div style={{ flexBasis: "100%" }}>
              <ReportBody opened={opened} compact />
            </div>
          )}
        </div>
      )}

      {/* 2. Availability at a glance */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
        {[
          { label: "Ready to view", value: counts.ready, color: "var(--success)" },
          { label: "Being processed", value: counts.processing, color: "var(--primary)" },
          { label: "Waiting for your sample", value: counts.awaiting, color: "var(--warning)" },
        ].map((s) => (
          <div key={s.label} className="card" style={{ padding: "14px 16px", display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: s.color }} aria-hidden />
            <span style={{ fontSize: 22, fontWeight: 800, color: "var(--text-primary)", fontFamily: "var(--font-manrope)" }}>{s.value}</span>
            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>{s.label}</span>
          </div>
        ))}
      </div>

      {/* 3 + 4. Categories and search */}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div role="tablist" aria-label="Report categories" style={{ display: "flex", gap: 6, flexWrap: "wrap", flex: 1 }}>
          {[["ALL", reports.length] as const, ...categories].map(([cat, n]) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat)}
                className={`btn btn-sm ${active ? "btn-primary" : "btn-secondary"}`}
              >
                {cat === "ALL" ? "All reports" : REPORT_CATEGORY_LABELS[cat]} <span style={{ opacity: 0.7 }}>({n})</span>
              </button>
            );
          })}
        </div>
        <label style={{ position: "relative", minWidth: 240 }}>
          <span className="sr-only">Search reports</span>
          <Search size={15} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-tertiary)" }} aria-hidden />
          <input className="input" value={query} onChange={(e) => onSearch(e.target.value)} placeholder="Search e.g. lipid, ECG" style={{ paddingLeft: 34 }} />
        </label>
      </div>

      {/* 5. Cards with inline access and next steps */}
      {visible.length === 0 ? (
        <Card>
          <EmptyState icon="🔎" title="No matching reports" description="Try another word or choose “All reports”." />
        </Card>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {visible.map((r) => {
            const Icon = CATEGORY_ICON[r.category];
            const isOpen = opened?.summary.id === r.id;
            const isNew = r.availability === "AVAILABLE" && now - new Date(r.date).getTime() < NEW_WINDOW_MS;
            return (
              <div key={r.id} className="card" style={{ padding: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                  <div style={{ padding: 10, borderRadius: 12, background: "var(--surface-3)", color: "var(--text-secondary)" }}>
                    <Icon size={18} aria-hidden />
                  </div>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>{r.title}</span>
                      {isNew && <Badge variant="blue">New</Badge>}
                      {r.reviewedByDoctor && (
                        <span style={{ fontSize: 12, color: "var(--success)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <ShieldCheck size={13} aria-hidden /> Reviewed by doctor
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--text-tertiary)", marginTop: 3 }}>
                      {REPORT_CATEGORY_LABELS[r.category]} · {r.availability === "AVAILABLE" ? "Reported" : "Ordered"} {formatDate(r.date)}
                      {r.uploadedBy === "PATIENT" ? " · Uploaded by you" : ""}
                    </div>
                  </div>
                  <AvailabilityBadge availability={r.availability} />
                  {r.availability === "AVAILABLE" ? (
                    <Button size="sm" onClick={() => toggle(r, "guided_card")} loading={loadingId === r.id}>
                      {isOpen ? <>Hide <ChevronUp size={14} /></> : <>{r.hasFile ? "Open document" : "View results"} <ChevronDown size={14} /></>}
                    </Button>
                  ) : r.availability === "AWAITING_SAMPLE" ? (
                    <Link href="/portal/diagnostics" className="btn btn-secondary btn-sm">
                      <CalendarClock size={14} /> Book collection
                    </Link>
                  ) : null}
                </div>

                {r.availability !== "AVAILABLE" && AVAILABILITY_HELP[r.availability] && (
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 10, paddingLeft: 52 }}>{AVAILABILITY_HELP[r.availability]}</p>
                )}
                {error?.id === r.id && (
                  <p role="alert" style={{ fontSize: 12.5, color: "var(--error)", marginTop: 10, paddingLeft: 52 }}>
                    {error.message}{" "}
                    <button className="btn btn-ghost btn-sm" onClick={() => open(r, "guided_card")}>Try again</button>
                  </p>
                )}
                {isOpen && opened && (
                  <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-subtle)" }}>
                    <ReportBody opened={opened} compact />
                    <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                      <Link href="/portal/appointments?reason=report" className="btn btn-secondary btn-sm">
                        <Stethoscope size={14} /> Discuss with a doctor
                      </Link>
                      {r.reviewedByDoctor && (
                        <span style={{ fontSize: 12.5, color: "var(--text-tertiary)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <CheckCircle2 size={13} aria-hidden /> Your doctor has seen this report
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
