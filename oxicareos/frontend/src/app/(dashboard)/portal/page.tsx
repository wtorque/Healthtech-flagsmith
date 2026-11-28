"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FileText, Calendar, Pill, FlaskConical, Sparkles, ArrowRight, CalendarCheck } from "lucide-react";
import { PageHeader, Skeleton, StatCard, Card, EmptyState } from "@/components/ui";
import { portalApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { useFeature } from "@/lib/features";
import { doctorName, type DoctorSummary } from "@/types/portal";
import { ErrorCard, StatusBadge, sectionTitle } from "@/components/portal/common";

interface Overview {
  patient: { patientId: string; firstName: string; lastName: string; bloodGroup?: string | null; allergies: string[]; chronicConditions: string[] };
  upcomingAppointments: { id: string; scheduledAt: string; status: string; type: string; doctor: DoctorSummary }[];
  followUps: { id: string; followUpDate: string; followUpNotes?: string | null; doctor: DoctorSummary }[];
  counts: { reportsAvailable: number; reportsPending: number; activePrescriptions: number; pendingTests: number; openOrders: number };
}

export default function PatientOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const { enabled: aiEnabled } = useFeature("patient_ai_assistant");

  const load = useCallback(async () => {
    setError("");
    try {
      setData((await portalApi.overview()).data as Overview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your overview.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  if (error) return <ErrorCard message={error} onRetry={load} />;
  if (!data) {
    return (
      <div style={{ display: "grid", gap: 16 }}>
        <Skeleton height={48} width={320} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16 }}>
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={120} borderRadius={16} />)}
        </div>
      </div>
    );
  }

  const { patient, counts } = data;
  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 24 }}>
      <PageHeader title={`Hello, ${patient.firstName}`} subtitle={`Patient ID ${patient.patientId}${patient.bloodGroup ? ` · Blood group ${patient.bloodGroup.replace("_POS", "+").replace("_NEG", "−")}` : ""}`} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16 }}>
        <Link href="/portal/reports"><StatCard label="Reports ready" value={String(counts.reportsAvailable)} change={counts.reportsPending ? `${counts.reportsPending} in progress` : undefined} trend="neutral" icon={<FileText size={18} color="var(--primary)" />} color="blue" /></Link>
        <Link href="/portal/appointments"><StatCard label="Upcoming visits" value={String(data.upcomingAppointments.length)} icon={<Calendar size={18} color="var(--secondary)" />} color="teal" /></Link>
        <Link href="/portal/prescriptions"><StatCard label="Active prescriptions" value={String(counts.activePrescriptions)} change={counts.openOrders ? `${counts.openOrders} pharmacy order(s) open` : undefined} trend="neutral" icon={<Pill size={18} color="var(--success)" />} color="green" /></Link>
        <Link href="/portal/diagnostics"><StatCard label="Tests in progress" value={String(counts.pendingTests)} icon={<FlaskConical size={18} color="var(--warning)" />} color="orange" /></Link>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
        <Card>
          <h2 style={sectionTitle}>Upcoming appointments</h2>
          {data.upcomingAppointments.length === 0 ? (
            <EmptyState title="No upcoming appointments" description="Need to see a doctor?" action={<Link className="btn btn-primary btn-sm" href="/portal/appointments">Request a consultation</Link>} />
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              {data.upcomingAppointments.map((a) => (
                <div key={a.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div>
                    <div style={{ fontWeight: 600, color: "var(--text-primary)", fontSize: 14 }}>{doctorName(a.doctor)}</div>
                    <div style={{ fontSize: 12.5, color: "var(--text-tertiary)" }}>{a.doctor.specialization} · {formatDate(a.scheduledAt, "long")} {formatDate(a.scheduledAt, "time")}</div>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <h2 style={sectionTitle}>Follow-ups & care notes</h2>
          {data.followUps.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--text-tertiary)" }}>No follow-ups scheduled.</p>
          ) : (
            data.followUps.map((f) => (
              <div key={f.id} style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                <CalendarCheck size={18} style={{ color: "var(--secondary)", flexShrink: 0 }} aria-hidden />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, color: "var(--text-primary)" }}>Follow-up on {formatDate(f.followUpDate, "long")}</div>
                  <div style={{ fontSize: 12.5, color: "var(--text-tertiary)" }}>{doctorName(f.doctor)}{f.followUpNotes ? ` — ${f.followUpNotes}` : ""}</div>
                </div>
              </div>
            ))
          )}
          {(patient.allergies.length > 0 || patient.chronicConditions.length > 0) && (
            <div style={{ marginTop: 16, fontSize: 13, color: "var(--text-secondary)", display: "grid", gap: 4 }}>
              {patient.allergies.length > 0 && <div><strong style={{ color: "var(--text-primary)" }}>Allergies:</strong> {patient.allergies.join(", ")}</div>}
              {patient.chronicConditions.length > 0 && <div><strong style={{ color: "var(--text-primary)" }}>Conditions:</strong> {patient.chronicConditions.join(", ")}</div>}
            </div>
          )}
        </Card>
      </div>

      {aiEnabled && (
        <Link href="/portal/assistant" className="card" style={{ padding: 20, display: "flex", alignItems: "center", gap: 14 }}>
          <Sparkles size={22} style={{ color: "var(--primary)" }} aria-hidden />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>Questions about your health or reports?</div>
            <div style={{ fontSize: 13, color: "var(--text-tertiary)" }}>Ask the AI health assistant. It explains — it does not diagnose or prescribe.</div>
          </div>
          <ArrowRight size={18} style={{ color: "var(--text-tertiary)" }} />
        </Link>
      )}
    </div>
  );
}
