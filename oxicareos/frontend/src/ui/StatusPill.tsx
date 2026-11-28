import * as React from "react";
import { CheckCircle2, AlertTriangle, XCircle, Info, Circle, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

export type Tone = "ok" | "warn" | "critical" | "info" | "neutral" | "accent" | "pending";

const TONES: Record<Tone, { cls: string; Icon: typeof Info }> = {
  ok: { cls: "bg-ok-tint text-ok", Icon: CheckCircle2 },
  warn: { cls: "bg-warn-tint text-warn", Icon: AlertTriangle },
  critical: { cls: "bg-critical-tint text-critical", Icon: XCircle },
  info: { cls: "bg-accent-tint text-accent-fg", Icon: Info },
  accent: { cls: "bg-accent-tint text-accent-fg", Icon: Circle },
  pending: { cls: "bg-accent-tint text-accent-fg", Icon: Clock },
  neutral: { cls: "bg-neutral-tint text-fg-2", Icon: Circle },
};

/** Status is never colour alone: every pill carries an icon and a word (design §2.4). */
export function StatusPill({ tone, children, icon, className }: { tone: Tone; children: React.ReactNode; icon?: React.ReactNode; className?: string }) {
  const { cls, Icon } = TONES[tone];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-caption font-semibold", cls, className)}>
      {icon ?? <Icon size={12} strokeWidth={2.5} aria-hidden />}
      {children}
    </span>
  );
}
