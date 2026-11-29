"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BedDouble, Download, Search, UserPlus } from "lucide-react";
import { patientApi } from "@/lib/api";
import { Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { ErrorCard } from "@/components/portal/common";

// Live patient register (no sample data). Status comes from the active admission.

interface Row {
  id: string;
  patientId: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  phone: string;
  bloodGroup?: string | null;
  admissions: { room: { roomNumber: string; type: string } }[];
  appointments: { scheduledAt: string; type: string; doctor: { specialization: string; user: { profile: { firstName: string; lastName: string } | null } } }[];
}
interface Page { page: number; totalPages: number; total: number }

const age = (dob: string) => Math.max(0, Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 86_400_000)));
const blood = (b?: string | null) => (b ? b.replace("_POS", "+").replace("_NEG", "−") : "—");
const gender = (g: string) => (g === "MALE" ? "Male" : g === "FEMALE" ? "Female" : "Other");
const PAGE_SIZE = 20;

export default function PatientsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pager, setPager] = useState<Page>({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = (await patientApi.list({ search: query || undefined, page, limit: PAGE_SIZE })) as unknown as { data: Row[]; pagination: Page };
      setRows(res.data);
      setPager(res.pagination ?? { page, totalPages: 1, total: res.data.length });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load patients.");
    }
  }, [query, page]);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- load on search/page change
  }, [load]);

  const exportCsv = () => {
    if (!rows?.length) return;
    const header = ["Patient ID", "Name", "Age", "Gender", "Phone", "Blood group", "Status", "Room"];
    const lines = rows.map((r) => [r.patientId, `${r.firstName} ${r.lastName}`, age(r.dateOfBirth), gender(r.gender), r.phone, blood(r.bloodGroup), r.admissions.length ? "Admitted" : "Outpatient", r.admissions[0]?.room.roomNumber ?? ""]);
    const csv = [header, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `patients-page-${pager.page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 16 }}>
      <PageHeader
        title="Patients"
        subtitle={`${pager.total} registered patient${pager.total === 1 ? "" : "s"}`}
        actions={
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-secondary btn-sm" onClick={exportCsv} disabled={!rows?.length}><Download size={14} /> Export CSV</button>
            <Link href="/patients/new" className="btn btn-primary btn-sm"><UserPlus size={14} /> Add patient</Link>
          </div>
        }
      />
      <div style={{ position: "relative", maxWidth: 420 }}>
        <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "var(--text-tertiary)" }} aria-hidden />
        <input className="input" style={{ paddingLeft: 30 }} placeholder="Search name, patient ID, phone or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search patients" />
      </div>
      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : !rows ? (
        <Skeleton height={320} borderRadius={16} />
      ) : rows.length === 0 ? (
        <Card><EmptyState title="No patients found" description={query ? "Try a different search." : "Register the first patient."} /></Card>
      ) : (
        <Card padding="0">
          <div className="table-wrapper">
            <table className="table">
              <thead><tr><th>Patient</th><th>Contact</th><th>Blood</th><th>Last seen by</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const adm = r.admissions[0];
                  const last = r.appointments[0];
                  const doc = last?.doctor.user.profile;
                  return (
                    <tr key={r.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>{r.firstName} {r.lastName}</div>
                        <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{r.patientId} · {gender(r.gender)} · {age(r.dateOfBirth)}y</div>
                      </td>
                      <td style={{ fontSize: 13 }}>{r.phone}</td>
                      <td>{blood(r.bloodGroup)}</td>
                      <td style={{ fontSize: 13 }}>{doc ? <>Dr. {doc.firstName} {doc.lastName}<div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>{last.doctor.specialization}</div></> : "—"}</td>
                      <td>
                        {adm ? (
                          <span className="badge badge-blue" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><BedDouble size={12} aria-hidden /> Admitted · {adm.room.roomNumber}</span>
                        ) : (
                          <span className="badge badge-gray">Outpatient</span>
                        )}
                      </td>
                      <td><Link href={`/patients/${r.id}`} style={{ fontSize: 12, fontWeight: 600, color: "var(--primary)" }}>View →</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pager.totalPages > 1 && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 12 }}>
              <span style={{ fontSize: 12, color: "var(--text-tertiary)" }}>Page {pager.page} of {pager.totalPages}</span>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <button className="btn btn-secondary btn-sm" disabled={page >= pager.totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
