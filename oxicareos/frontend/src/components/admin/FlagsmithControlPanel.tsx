"use client";

import { useCallback, useEffect, useState } from "react";
import { flagControlApi, firstApiError, type ControlFlag } from "@/lib/api";
import { useFlagsUpdated } from "@/lib/realtime";
import { Skeleton } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorCard } from "@/components/portal/common";
import { Button, Card, CardHeader, Switch } from "@/ui";

// Admin only (the API enforces it). Changes are written to Flagsmith and pushed to open screens.

const pretty = (value: string) => {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
};

function ValueEditor({ flag, onSaved }: { flag: ControlFlag; onSaved: (f: ControlFlag) => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => pretty(flag.value ?? ""));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const res = await flagControlApi.update(flag.name, { value: draft });
      onSaved(res.flag);
      toast("success", `${flag.name} saved`);
    } catch (e) {
      toast("error", firstApiError(e, "Could not save the value."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-footnote font-semibold text-accent-fg">Value</summary>
      <label className="sr-only" htmlFor={`value-${flag.name}`}>Value of {flag.name}</label>
      <textarea id={`value-${flag.name}`} className="input mt-2 w-full font-mono" rows={Math.min(8, draft.split("\n").length + 1)} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} />
      <div className="mt-2">
        <Button size="sm" loading={busy} onClick={() => void save()}>Save value</Button>
      </div>
    </details>
  );
}

export function FlagsmithControlPanel() {
  const toast = useToast();
  const [flags, setFlags] = useState<ControlFlag[] | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [confirmPause, setConfirmPause] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setFlags((await flagControlApi.list()).flags);
    } catch (e) {
      setError(firstApiError(e, "Could not load flags."));
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial load
  }, [load]);

  // Changes made by another administrator (or another tab).
  const onUpdate = useCallback((u: { featureName: string; enabled: boolean; value?: string | null }) => {
    setFlags((list) => list?.map((f) => (f.name === u.featureName ? { ...f, enabled: u.enabled, value: u.value === undefined ? f.value : u.value } : f)) ?? list);
  }, []);
  useFlagsUpdated(onUpdate);

  const patch = (name: string, change: Partial<ControlFlag>) => setFlags((list) => list?.map((f) => (f.name === name ? { ...f, ...change } : f)) ?? list);

  const toggle = async (flag: ControlFlag, enabled: boolean) => {
    setPending(flag.name);
    patch(flag.name, { enabled }); // optimistic
    try {
      const res = await flagControlApi.update(flag.name, { enabled });
      patch(flag.name, res.flag);
    } catch (e) {
      patch(flag.name, { enabled: flag.enabled });
      toast("error", firstApiError(e, `Could not change ${flag.name}.`));
    } finally {
      setPending(null);
    }
  };

  const paused = Boolean(flags?.find((f) => f.name === "ops_ai_paused")?.enabled);
  const emergency = async (pause: boolean) => {
    setPending("emergency");
    try {
      const res = await flagControlApi.emergencyAi(pause);
      patch("ops_ai_paused", { enabled: res.ops_ai_paused });
      toast("success", res.ops_ai_paused ? "All AI paused" : "AI resumed");
      setConfirmPause(false);
    } catch (e) {
      toast("error", firstApiError(e, "The AI switch did not change."));
    } finally {
      setPending(null);
    }
  };

  return (
    <Card>
      <CardHeader title="Mission Control (Flagsmith)" />
      {error ? (
        <ErrorCard message={error} onRetry={load} />
      ) : !flags ? (
        <Skeleton height={180} />
      ) : (
        <div className="grid gap-3">
          <div className={`rounded-md border p-3 ${paused ? "border-critical bg-critical-tint" : "border-sep bg-surface-2"}`}>
            <p className="text-callout font-semibold text-fg" role="status">{paused ? "All AI is paused (Ollama and Gemini)." : "AI is running."}</p>
            <p className="mt-0.5 text-footnote text-fg-2">Emergency screening and medicine safety checks keep working either way.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {paused ? (
                <Button size="sm" loading={pending === "emergency"} onClick={() => void emergency(false)}>Resume All AI</Button>
              ) : confirmPause ? (
                <>
                  <Button size="sm" variant="destructive" loading={pending === "emergency"} onClick={() => void emergency(true)}>Confirm: pause all AI now</Button>
                  <Button size="sm" variant="plain" onClick={() => setConfirmPause(false)}>Cancel</Button>
                </>
              ) : (
                <Button size="sm" variant="destructive" onClick={() => setConfirmPause(true)}>Emergency Pause All AI (Ollama + Gemini)</Button>
              )}
            </div>
          </div>
          <p className="text-footnote text-fg-2" role="status">
            {pending ? "Saving to Flagsmith…" : "Changes are saved at once. Allow up to 30 seconds for the apps to follow."}
          </p>
          <ul className="divide-y divide-sep">
            {flags.map((f) => (
              <li key={f.name} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-mono text-callout text-fg">{f.name}</p>
                    {f.description && <p className="text-footnote text-fg-3">{f.description}</p>}
                  </div>
                  <Switch checked={f.enabled} disabled={pending !== null} onCheckedChange={(v: boolean) => void toggle(f, v)} aria-label={`${f.name} ${f.enabled ? "on" : "off"}`} />
                </div>
                {f.value !== null && <ValueEditor key={`${f.name}:${f.value}`} flag={f} onSaved={(saved) => patch(saved.name, saved)} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
