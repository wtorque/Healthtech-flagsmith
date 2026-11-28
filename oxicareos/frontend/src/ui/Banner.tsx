import * as React from "react";
import { Info, AlertTriangle, Siren, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = {
  // No live role for static banners: content present at mount isn't reliably announced anyway.
  info: { cls: "bg-surface border-sep", icon: Info, iconCls: "text-accent", role: undefined },
  success: { cls: "bg-ok-tint border-transparent", icon: CheckCircle2, iconCls: "text-ok", role: undefined },
  warning: { cls: "bg-warn-tint border-transparent", icon: AlertTriangle, iconCls: "text-warn", role: undefined },
  // Emergency styling is fixed and not themeable (design §11).
  emergency: { cls: "bg-critical-tint border-critical", icon: Siren, iconCls: "text-critical", role: "alert" },
} as const;

export function Banner({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof TONES;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  const Icon = t.icon;
  return (
    <div role={t.role ?? undefined} className={cn("flex gap-3 rounded-md border p-4 text-callout text-fg", t.cls, className)}>
      <Icon size={20} className={cn("mt-0.5 shrink-0", t.iconCls)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cn("text-fg-2", title && "mt-0.5")}>{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}
