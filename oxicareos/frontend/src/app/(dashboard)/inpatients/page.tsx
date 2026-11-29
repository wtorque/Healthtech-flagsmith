"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BedDouble } from "lucide-react";
import { clinicalApi } from "@/lib/api";
import { Badge, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { ErrorCard } from "@/components/portal/common";
import { formatDate } from "@/lib/utils";

// Doctor's ward census: which of MY patients is on which bed. Read-only — admissions, transfers and
// discharge are handled by the admissions desk.

interface Inpatient {
  admissionId: string;
  admittedAt: string;
  admissionReason: string;
  diagnosis?: string | null;
  attending: boolean;
  room: { roomNumber: string; type: string; floor: number; wing?: string | null };
  patient: { id: string; patientId: string; firstName: string; lastName: string; dateOfBirth: string; gender: string; allergies: string[] };
}

const age = (dob: string) => Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 86_400_000));

export default function InpatientsPage() {
  const [list, setList] = useState<Inpatient[] | null>(null);
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());
  const load = useCallback(async () => {
    setError("");
    try {
      setList((await clinicalApi.inpatients()).data as Inpatient[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your inpatients.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial load
    const id = setInterval(() => void load(), 30_000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 16 }}>
      <PageHeader title="My inpatients" subtitle="Your admitted patients and their beds. Bed changes are handled by the admissions desk." />
      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : !list ? (
        <Skeleton height={220} borderRadius={16} />
      ) : list.length === 0 ? (
        <Card><EmptyState title="No inpatients" description="None of your patients is admitted right now." /></Card>
      ) : (
        <Card padding="0">
          <div className="table-wrapper">
            <table className="table">
              <thead><tr><th>Bed</th><th>Patient</th><th>Admitted</th><th>Reason / diagnosis</th><th></th></tr></thead>
              <tbody>
                {list.map((i) => (
                  <tr key={i.admissionId}>
                    <td>
                      <div style={{ fontWeight: 800, display: "flex", alignItems: "center", gap: 6 }}><BedDouble size={15} aria-hidden /> {i.room.roomNumber}</div>
                      <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{i.room.type.replace(/_/g, " ").toLowerCase()} · floor {i.room.floor}{i.room.wing ? ` · ${i.room.wing}` : ""}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{i.patient.firstName} {i.patient.lastName}</div>
                      <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{i.patient.patientId} · {age(i.patient.dateOfBirth)} y · {i.patient.gender.toLowerCase()}</div>
                      {i.patient.allergies.length > 0 && <div style={{ marginTop: 4 }}>{i.patient.allergies.map((a) => <Badge key={a} variant="red">Allergy: {a}</Badge>)}</div>}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {formatDate(i.admittedAt)}
                      <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>day {Math.floor((now - new Date(i.admittedAt).getTime()) / 86_400_000) + 1}{i.attending ? " · you are attending" : ""}</div>
                    </td>
                    <td style={{ fontSize: 13, maxWidth: 320 }}>{i.diagnosis ?? "—"}<div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{i.admissionReason}</div></td>
                    <td><Link href={`/patients/${i.patient.id}`} style={{ fontSize: 12, fontWeight: 600, color: "var(--primary)" }}>Record →</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
