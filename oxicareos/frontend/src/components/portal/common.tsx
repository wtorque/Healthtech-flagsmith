"use client";

import { AlertTriangle, Info } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";

export const STATUS_BADGE: Record<string, { label: string; variant: "blue" | "teal" | "green" | "orange" | "red" | "gray" }> = {
  REQUESTED: { label: "Requested", variant: "orange" },
  SCHEDULED: { label: "Scheduled", variant: "blue" },
  CONFIRMED: { label: "Confirmed", variant: "teal" },
  IN_PROGRESS: { label: "In progress", variant: "blue" },
  COMPLETED: { label: "Completed", variant: "green" },
  CANCELLED: { label: "Cancelled", variant: "gray" },
  NO_SHOW: { label: "No show", variant: "red" },
  ACTIVE: { label: "Active", variant: "teal" },
  EXPIRED: { label: "Expired", variant: "gray" },
  ORDERED: { label: "Ordered", variant: "orange" },
  SAMPLE_COLLECTED: { label: "Sample collected", variant: "blue" },
  PROCESSING: { label: "Processing", variant: "blue" },
  VERIFIED: { label: "Verified", variant: "blue" },
  READY: { label: "Ready for pickup", variant: "teal" },
  DISPENSED: { label: "Dispensed", variant: "green" },
  REJECTED: { label: "Rejected", variant: "red" },
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS_BADGE[status] ?? { label: status, variant: "gray" as const };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export function ErrorCard({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card>
      <div role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span style={{ color: "var(--error)", fontSize: 14 }}>{message}</span>
        {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Retry</Button>}
      </div>
    </Card>
  );
}

export function EmergencyBanner({ guidance }: { guidance: string }) {
  return (
    <div role="alert" style={{ display: "flex", gap: 12, padding: 16, borderRadius: 12, background: "rgba(220,38,38,0.12)", border: "1px solid var(--error)", color: "var(--text-primary)", fontSize: 14, lineHeight: 1.55 }}>
      <AlertTriangle size={20} style={{ color: "var(--error)", flexShrink: 0 }} aria-hidden />
      <span>{guidance}</span>
    </div>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 10, padding: "12px 14px", borderRadius: 12, background: "var(--surface-2)", border: "1px solid var(--border-default)", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
      <Info size={16} style={{ color: "var(--primary)", flexShrink: 0, marginTop: 1 }} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

export const sectionTitle: React.CSSProperties = { fontSize: 15, fontWeight: 700, color: "var(--text-primary)", marginBottom: 12, fontFamily: "var(--font-manrope)" };
