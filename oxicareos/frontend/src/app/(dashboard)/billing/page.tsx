"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { billingApi, firstApiError, patientApi, PAYMENT_METHODS, type PaymentMethod } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard } from "@/components/portal/common";
import { Sheet } from "@/ui";

// Billing desk (admin + reception; the API enforces the same). Totals shown here are the server's:
// payable = items − discount + tax, balance = payable − paid.

interface Bill {
  id: string;
  billId: string;
  status: string;
  createdAt: string;
  paidAmount: number;
  payable: number;
  balance: number;
  patient: { firstName: string; lastName: string; patientId: string };
}
interface PatientOption { id: string; patientId: string; firstName: string; lastName: string }
interface Line { description: string; category: string; quantity: string; unitPrice: string }

const STATUS: Record<string, { label: string; variant: "orange" | "blue" | "green" | "gray" }> = {
  PENDING: { label: "Pending", variant: "orange" },
  PARTIALLY_PAID: { label: "Partially paid", variant: "blue" },
  PAID: { label: "Paid", variant: "green" },
  CANCELLED: { label: "Cancelled", variant: "gray" },
};
const CATEGORIES = ["Consultation", "Room", "Procedure", "Lab", "Pharmacy", "Other"];
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const emptyLine = (): Line => ({ description: "", category: CATEGORIES[0], quantity: "1", unitPrice: "" });

function CreateBillSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [patientId, setPatientId] = useState("");
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [discount, setDiscount] = useState("");
  const [tax, setTax] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      patientApi.list({ search: q || undefined, limit: 50 }).then((r) => setPatients(r.data as PatientOption[])).catch(() => setPatients([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const subtotal = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);
  const total = subtotal - (Number(discount) || 0) + (Number(tax) || 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId) return setError("Choose a patient.");
    setBusy(true);
    setError("");
    try {
      await billingApi.create({
        patientId,
        items: lines.map((l) => ({ description: l.description.trim(), category: l.category, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) })),
        discount: Number(discount) || 0,
        tax: Number(tax) || 0,
      });
      toast("success", "Bill created");
      onDone();
    } catch (err) {
      setError(firstApiError(err, "Could not create the bill."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Create bill" size="lg">
      <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 10 }}>
          <label className="label">Find patient<input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, patient ID or phone" /></label>
          <label className="label">Patient *
            <select className="input" required value={patientId} onChange={(e) => setPatientId(e.target.value)}>
              <option value="">Select a patient</option>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.patientId})</option>)}
            </select>
          </label>
        </div>

        {lines.map((l, i) => (
          <fieldset key={i} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8, alignItems: "end" }}>
            <legend className="sr-only">Item {i + 1}</legend>
            <label className="label">Description<input className="input" required maxLength={200} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></label>
            <label className="label">Category
              <select className="input" value={l.category} onChange={(e) => setLine(i, { category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="label">Qty<input className="input" type="number" required min={1} step={1} value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></label>
            <label className="label">Unit price (₹)<input className="input" type="number" required min={0} step="0.01" value={l.unitPrice} onChange={(e) => setLine(i, { unitPrice: e.target.value })} /></label>
            {lines.length > 1 && (
              <Button type="button" variant="ghost" size="sm" aria-label={`Remove item ${i + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></Button>
            )}
          </fieldset>
        ))}
        <div><Button type="button" variant="secondary" size="sm" onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus size={13} /> Add item</Button></div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label className="label">Discount (₹)<input className="input" type="number" min={0} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
          <label className="label">Tax (₹)<input className="input" type="number" min={0} step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} /></label>
        </div>
        <p style={{ fontSize: 15, fontWeight: 700 }}>Payable: {rupees(total)}</p>
        {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Create bill</Button>
        </div>
      </form>
    </Sheet>
  );
}

function PaymentSheet({ bill, onClose, onDone }: { bill: Bill; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState(String(bill.balance));
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [transactionId, setTransactionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await billingApi.addPayment(bill.id, { amount: Number(amount), method, transactionId: transactionId.trim() || undefined });
      toast("success", "Payment recorded");
      onDone();
    } catch (err) {
      setError(firstApiError(err, "Could not record the payment."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Record payment" description={`${bill.billId} · ${bill.patient.firstName} ${bill.patient.lastName} · balance ${rupees(bill.balance)}`} size="sm">
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label className="label">Amount (₹) *<input className="input" type="number" required min="0.01" max={bill.balance} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="label">Method *
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m.replace(/_/g, " ")}</option>)}
          </select>
        </label>
        <label className="label">Reference / transaction ID<input className="input" maxLength={100} value={transactionId} onChange={(e) => setTransactionId(e.target.value)} /></label>
        {error && <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Record payment</Button>
        </div>
      </form>
    </Sheet>
  );
}

export default function BillingPage() {
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<Bill | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await billingApi.list({ page, status: status || undefined });
      setBills(res.data as Bill[]);
      setTotalPages((res as { pagination?: { totalPages: number } }).pagination?.totalPages || 1);
    } catch (e) {
      setError(firstApiError(e, "Could not load bills."));
    }
  }, [page, status]);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- fetch on filter change
  }, [load]);

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 16 }}>
      <PageHeader title="Billing" subtitle="Invoices and payments" actions={<Button size="sm" onClick={() => setCreating(true)}><Plus size={14} /> Create bill</Button>} />

      <label className="label" style={{ maxWidth: 220 }}>Status
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All bills</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </label>

      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : !bills ? (
        <Skeleton height={300} borderRadius={16} />
      ) : bills.length === 0 ? (
        <Card><EmptyState title="No bills" description={status ? "No bills with this status." : "Create the first bill."} /></Card>
      ) : (
        <div className="table-wrapper">
          <table className="table">
            <thead>
              <tr><th>Bill ID</th><th>Patient</th><th>Payable</th><th>Paid</th><th>Balance</th><th>Date</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {bills.map((b) => {
                const s = STATUS[b.status] ?? { label: b.status, variant: "gray" as const };
                return (
                  <tr key={b.id}>
                    <td style={{ fontSize: 13, fontFamily: "monospace" }}>{b.billId}</td>
                    <td style={{ fontSize: 13 }}><strong>{b.patient.firstName} {b.patient.lastName}</strong><div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>{b.patient.patientId}</div></td>
                    <td>{rupees(b.payable)}</td>
                    <td>{rupees(b.paidAmount)}</td>
                    <td style={{ fontWeight: 700 }}>{rupees(b.balance)}</td>
                    <td style={{ fontSize: 12 }}>{formatDate(b.createdAt)}</td>
                    <td><Badge variant={s.variant}>{s.label}</Badge></td>
                    <td>{b.balance > 0 && b.status !== "CANCELLED" && <Button size="sm" variant="secondary" onClick={() => setPaying(b)}>Record payment</Button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", fontSize: 13 }}>
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {totalPages}</span>
          <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}

      {creating && <CreateBillSheet onClose={() => setCreating(false)} onDone={() => { setCreating(false); void load(); }} />}
      {paying && <PaymentSheet bill={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); void load(); }} />}
    </div>
  );
}
