"use client";

import { useCallback, useEffect, useState } from "react";
import { pharmacyApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard, Notice, StatusBadge } from "@/components/portal/common";

interface Order {
  id: string;
  orderId: string;
  status: string;
  patientNote?: string | null;
  pharmacistNote?: string | null;
  createdAt: string;
  patient: { firstName: string; lastName: string; patientId: string };
  prescription: {
    prescriptionId: string;
    status: string;
    validUntil?: string | null;
    doctor: { user: { profile: { firstName: string; lastName: string } | null } };
    items: { id: string; dosage: string; frequency: string; duration: string; quantity: number; medicine: { name: string; unit: string; stockQuantity: number } }[];
  };
}

const ACTIONS: Record<string, { status: string; label: string; variant?: "primary" | "secondary" | "danger" }[]> = {
  REQUESTED: [{ status: "VERIFIED", label: "Verify prescription" }, { status: "REJECTED", label: "Reject", variant: "danger" }],
  VERIFIED: [{ status: "READY", label: "Mark ready for pickup" }, { status: "REJECTED", label: "Reject", variant: "danger" }],
  READY: [{ status: "DISPENSED", label: "Dispense & deduct stock" }, { status: "REJECTED", label: "Reject", variant: "danger" }],
};

export default function PharmacyOrdersPage() {
  const toast = useToast();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    try {
      setOrders((await pharmacyApi.listOrders()).data as Order[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load orders.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  const act = async (o: Order, status: string) => {
    if (status === "REJECTED" && !notes[o.id]?.trim()) {
      toast("error", "Add a note for the patient explaining the rejection.");
      return;
    }
    setBusy(o.id + status);
    try {
      await pharmacyApi.updateOrderStatus(o.id, status, notes[o.id] || undefined);
      toast("success", `Order ${o.orderId} updated`);
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(null);
    }
  };

  const open = orders?.filter((o) => ACTIONS[o.status]) ?? [];
  const closed = orders?.filter((o) => !ACTIONS[o.status]) ?? [];

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <PageHeader title="Prescription orders" subtitle="Patient requests to fill prescriptions. Verify every order against the prescription before dispensing." />
      <Notice><strong>Demonstration workflow.</strong> Real-world fulfilment requires a licensed pharmacy partner and applicable prescription checks. Only medicines on a valid prescription can be ordered.</Notice>
      {error ? <ErrorCard message={error} onRetry={load} /> : !orders ? <Skeleton height={200} borderRadius={16} /> : (
        <>
          {open.length === 0 && <Card><EmptyState icon="📦" title="No open orders" description="New patient requests will appear here." /></Card>}
          {open.map((o) => {
            const short = o.prescription.items.filter((i) => i.medicine.stockQuantity < i.quantity);
            const d = o.prescription.doctor.user.profile;
            return (
              <Card key={o.id}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
                  <div>
                    <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>{o.orderId} · {o.patient.firstName} {o.patient.lastName} <span style={{ color: "var(--text-tertiary)", fontWeight: 400 }}>({o.patient.patientId})</span></div>
                    <div style={{ fontSize: 12.5, color: "var(--text-tertiary)" }}>
                      Requested {formatDate(o.createdAt)} · Rx {o.prescription.prescriptionId} by {d ? `Dr. ${d.firstName} ${d.lastName}` : "doctor"}
                      {o.prescription.validUntil && ` · valid until ${formatDate(o.prescription.validUntil)}`}
                    </div>
                  </div>
                  <StatusBadge status={o.status} />
                </div>
                <table className="table">
                  <thead><tr><th>Medicine</th><th>Dosage</th><th>Qty</th><th>In stock</th></tr></thead>
                  <tbody>
                    {o.prescription.items.map((i) => (
                      <tr key={i.id}>
                        <td style={{ color: "var(--text-primary)" }}>{i.medicine.name}</td>
                        <td>{i.dosage} · {i.frequency} · {i.duration}</td>
                        <td>{i.quantity}</td>
                        <td style={{ color: i.medicine.stockQuantity < i.quantity ? "var(--error)" : undefined }}>{i.medicine.stockQuantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {o.patientNote && <p style={{ fontSize: 13, marginTop: 10, color: "var(--text-secondary)" }}>Patient note: {o.patientNote}</p>}
                {short.length > 0 && <p role="alert" style={{ fontSize: 13, marginTop: 10, color: "var(--error)" }}>Insufficient stock for {short.map((i) => i.medicine.name).join(", ")}.</p>}
                <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap", alignItems: "center" }}>
                  <input className="input" style={{ maxWidth: 320 }} placeholder="Note to patient (required to reject)" value={notes[o.id] ?? ""} onChange={(e) => setNotes({ ...notes, [o.id]: e.target.value })} aria-label="Note to patient" />
                  {ACTIONS[o.status]!.map((a) => (
                    <Button key={a.status} size="sm" variant={a.variant ?? "primary"} loading={busy === o.id + a.status} disabled={a.status === "DISPENSED" && short.length > 0} onClick={() => act(o, a.status)}>
                      {a.label}
                    </Button>
                  ))}
                </div>
              </Card>
            );
          })}
          {closed.length > 0 && (
            <Card>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: "var(--text-primary)", marginBottom: 10 }}>Completed & closed</h2>
              <table className="table">
                <thead><tr><th>Order</th><th>Patient</th><th>Updated</th><th>Status</th></tr></thead>
                <tbody>
                  {closed.map((o) => (
                    <tr key={o.id}><td>{o.orderId}</td><td>{o.patient.firstName} {o.patient.lastName}</td><td>{formatDate(o.createdAt)}</td><td><StatusBadge status={o.status} /></td></tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
