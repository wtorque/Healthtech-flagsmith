"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader, Skeleton, Card, Button, EmptyState } from "@/components/ui";
import { portalApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { useFeature } from "@/lib/features";
import { useToast } from "@/components/ui/toast";
import { doctorName, type DoctorSummary } from "@/types/portal";
import { ErrorCard, Notice, StatusBadge } from "@/components/portal/common";
import { MedicineSafetyLink } from "@/components/portal/MedviHandoff";

interface Prescription {
  id: string;
  prescriptionId: string;
  status: string;
  diagnosis?: string | null;
  notes?: string | null;
  validUntil?: string | null;
  createdAt: string;
  doctor: DoctorSummary;
  items: { id: string; dosage: string; frequency: string; duration: string; instructions?: string | null; quantity: number; medicine: { name: string; unit: string } }[];
  medicineOrders: { id: string; orderId: string; status: string; pharmacistNote?: string | null; updatedAt: string }[];
}

const ORDER_STEPS = ["REQUESTED", "VERIFIED", "READY", "DISPENSED"];

function OrderTracker({ order, onCancel }: { order: Prescription["medicineOrders"][number]; onCancel: () => void }) {
  const idx = ORDER_STEPS.indexOf(order.status);
  const terminalBad = order.status === "REJECTED" || order.status === "CANCELLED";
  return (
    <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "var(--surface-2)", border: "1px solid var(--border-default)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>Pharmacy order {order.orderId}</span>
        <StatusBadge status={order.status} />
      </div>
      {!terminalBad && (
        <ol style={{ display: "flex", gap: 6, listStyle: "none", padding: 0, margin: 0 }} aria-label="Order progress">
          {ORDER_STEPS.map((s, i) => (
            <li key={s} style={{ flex: 1 }}>
              <div style={{ height: 4, borderRadius: 4, background: i <= idx ? "var(--secondary)" : "var(--surface-4)" }} />
              <div style={{ fontSize: 11, marginTop: 4, color: i <= idx ? "var(--text-primary)" : "var(--text-tertiary)" }}>
                {{ REQUESTED: "Requested", VERIFIED: "Verified", READY: "Ready for pickup", DISPENSED: "Collected" }[s]}
              </div>
            </li>
          ))}
        </ol>
      )}
      {order.pharmacistNote && <p style={{ fontSize: 12.5, marginTop: 8, color: "var(--text-secondary)" }}>Pharmacist: {order.pharmacistNote}</p>}
      {order.status === "REQUESTED" && <Button size="sm" variant="ghost" onClick={onCancel} style={{ marginTop: 8 }}>Cancel request</Button>}
    </div>
  );
}

export default function PatientPrescriptionsPage() {
  const toast = useToast();
  const { enabled: ordering } = useFeature("pharmacy_ordering");
  const [items, setItems] = useState<Prescription[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setItems((await portalApi.prescriptions()).data as Prescription[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load prescriptions.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  const order = async (id: string) => {
    setBusy(id);
    try {
      const res = await portalApi.orderPrescription(id);
      toast("success", res.message ?? "Order placed");
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not place order");
    } finally {
      setBusy(null);
    }
  };

  const cancel = async (orderId: string) => {
    try {
      await portalApi.cancelOrder(orderId);
      toast("info", "Order cancelled");
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not cancel");
    }
  };

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20 }}>
      <PageHeader
        title="Prescriptions & pharmacy"
        subtitle="Prescriptions from your doctors, and pharmacy orders for them."
        actions={
          // Medicines the patient is currently on: active, unexpired prescriptions.
          <MedicineSafetyLink
            names={(items ?? [])
              .filter((rx) => rx.status === "ACTIVE" && (!rx.validUntil || new Date(rx.validUntil) >= new Date()))
              .flatMap((rx) => rx.items.map((i) => i.medicine.name))}
          />
        }
      />
      {ordering && (
        <Notice>
          <strong>Demonstration workflow.</strong> Orders go to the hospital pharmacy for verification against your prescription. Actual dispensing depends on a licensed pharmacy partner and applicable prescription rules. Only prescribed medicines can be requested.
        </Notice>
      )}
      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : !items ? (
        <div style={{ display: "grid", gap: 12 }}>{[0, 1].map((i) => <Skeleton key={i} height={140} borderRadius={16} />)}</div>
      ) : items.length === 0 ? (
        <Card><EmptyState icon="💊" title="No prescriptions" description="Prescriptions issued by your doctor will appear here." /></Card>
      ) : (
        items.map((rx) => {
          const openOrder = rx.medicineOrders.find((o) => ["REQUESTED", "VERIFIED", "READY"].includes(o.status));
          const latest = rx.medicineOrders[0];
          const expired = rx.validUntil ? new Date(rx.validUntil) < new Date() : false;
          return (
            <Card key={rx.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>{rx.diagnosis ?? "Prescription"}</div>
                  <div style={{ fontSize: 12.5, color: "var(--text-tertiary)" }}>
                    {doctorName(rx.doctor)} · {formatDate(rx.createdAt)} · {rx.prescriptionId}
                    {rx.validUntil && ` · valid until ${formatDate(rx.validUntil)}`}
                  </div>
                </div>
                <StatusBadge status={expired && rx.status === "ACTIVE" ? "EXPIRED" : rx.status} />
              </div>
              <div className="table-wrapper">
                <table className="table">
                  <thead><tr><th>Medicine</th><th>Dosage</th><th>How often</th><th>Duration</th><th>Qty</th></tr></thead>
                  <tbody>
                    {rx.items.map((i) => (
                      <tr key={i.id}>
                        <td style={{ color: "var(--text-primary)", fontWeight: 500 }}>{i.medicine.name}{i.instructions && <div style={{ fontSize: 12, color: "var(--text-tertiary)" }}>{i.instructions}</div>}</td>
                        <td>{i.dosage}</td><td>{i.frequency}</td><td>{i.duration}</td><td>{i.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rx.notes && <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 10 }}>Doctor&apos;s notes: {rx.notes}</p>}
              {latest && <OrderTracker order={latest} onCancel={() => cancel(latest.id)} />}
              {ordering && rx.status === "ACTIVE" && !expired && !openOrder && (
                <Button style={{ marginTop: 14 }} onClick={() => order(rx.id)} loading={busy === rx.id}>
                  Request these medicines from the pharmacy
                </Button>
              )}
            </Card>
          );
        })
      )}
    </div>
  );
}
