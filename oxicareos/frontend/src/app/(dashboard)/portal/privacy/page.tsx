"use client";

import { useCallback, useEffect, useState } from "react";
import * as Switch from "@radix-ui/react-switch";
import { PageHeader, Skeleton, Card } from "@/components/ui";
import { portalApi } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { ErrorCard, Notice } from "@/components/portal/common";
import { ThemeSwitcher } from "@/ui/theme/ThemeSwitcher";

interface Consent { scope: string; granted: boolean; grantedAt: string | null; revokedAt: string | null }

const COPY: Record<string, { title: string; body: string }> = {
  SHARE_RECORDS_WITH_CARE_TEAM: {
    title: "Share my records with my care team",
    body: "Doctors you have an appointment with can see your medical history, reports and uploaded documents. Every access is logged.",
  },
  AI_ASSISTANT: {
    title: "Use the AI health assistant",
    body: "Your questions are sent to the OxicareOS AI assistant service. It explains information but does not diagnose or prescribe.",
  },
  AI_REPORT_CONTEXT: {
    title: "Let the AI assistant read my reports",
    body: "Your completed lab results, allergies and conditions are included so the assistant can explain them. Your name and IDs are never sent.",
  },
};

export default function PrivacyPage() {
  const toast = useToast();
  const [items, setItems] = useState<Consent[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      setItems((await portalApi.consents()).data as Consent[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load consents.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [load]);

  const toggle = async (scope: string, granted: boolean) => {
    setItems((list) => list?.map((c) => (c.scope === scope ? { ...c, granted } : c)) ?? null);
    try {
      await portalApi.setConsent(scope, granted);
      toast("success", granted ? "Consent granted" : "Consent withdrawn");
      await load();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not update consent");
      await load();
    }
  };

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 20, maxWidth: 820 }}>
      <PageHeader title="Privacy & settings" subtitle="You decide who can see your health information." />
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>Appearance</div>
            <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 2 }}>Follow your device, or always use light or dark.</p>
          </div>
          <ThemeSwitcher />
        </div>
      </Card>
      <Notice>
        Product experiments in OxicareOS (for example, testing a clearer reports page) only use a pseudonymous ID and your account type. Your medical records, symptoms and name are never shared with the experimentation service.
      </Notice>
      {error ? <ErrorCard message={error} onRetry={load} /> : !items ? <Skeleton height={220} borderRadius={16} /> : (
        <Card padding="8px 24px">
          {items.map((c, i) => (
            <div key={c.scope} style={{ display: "flex", gap: 16, alignItems: "center", padding: "18px 0", borderBottom: i < items.length - 1 ? "1px solid var(--border-subtle)" : "none" }}>
              <div style={{ flex: 1 }}>
                <label htmlFor={`consent-${c.scope}`} style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)" }}>{COPY[c.scope]?.title ?? c.scope}</label>
                <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4 }}>{COPY[c.scope]?.body}</p>
                <p style={{ fontSize: 12, color: "var(--text-tertiary)", marginTop: 4 }}>
                  {c.granted && c.grantedAt ? `Granted ${formatDate(c.grantedAt)}` : c.revokedAt ? `Withdrawn ${formatDate(c.revokedAt)}` : "Not granted"}
                </p>
              </div>
              <Switch.Root
                id={`consent-${c.scope}`}
                checked={c.granted}
                onCheckedChange={(v) => toggle(c.scope, v)}
                disabled={c.scope === "AI_REPORT_CONTEXT" && !items.find((x) => x.scope === "AI_ASSISTANT")?.granted}
                style={{ width: 42, height: 24, borderRadius: 999, background: c.granted ? "var(--primary)" : "var(--surface-4)", position: "relative", border: "none", cursor: "pointer", flexShrink: 0 }}
              >
                <Switch.Thumb style={{ display: "block", width: 18, height: 18, borderRadius: "50%", background: "#fff", transform: `translateX(${c.granted ? 21 : 3}px)`, transition: "transform 150ms" }} />
              </Switch.Root>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
