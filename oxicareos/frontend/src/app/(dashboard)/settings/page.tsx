"use client";

import { useCallback, useEffect, useState } from "react";
import { authApi } from "@/lib/api";
import { PageHeader, Skeleton } from "@/components/ui";
import { ErrorCard } from "@/components/portal/common";
import { useToast } from "@/components/ui/toast";
import { FlagsmithControlPanel } from "@/components/admin/FlagsmithControlPanel";
import { Button, Card, CardHeader, ThemeSwitcher } from "@/ui";

// Account settings. Only settings the system really supports are shown here: profile details are
// managed by the hospital administrator, so they are read-only.

interface Me {
  id: string;
  email: string;
  role: string;
  profile?: { firstName?: string | null; lastName?: string | null; phone?: string | null; city?: string | null } | null;
  doctor?: { specialization?: string | null; department?: { name: string } | null } | null;
}

const roleLabel = (r: string) => r.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** Same rule as the API: at least 10 characters with a letter and a digit. */
function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (!/[A-Za-z]/.test(pw)) return "Include at least one letter.";
  if (!/\d/.test(pw)) return "Include at least one number.";
  return null;
}

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="grid gap-0.5 border-b-[0.5px] border-sep py-2.5 last:border-b-0 sm:grid-cols-[160px_1fr] sm:gap-4">
      <dt className="text-footnote text-fg-3">{label}</dt>
      <dd className="break-words text-callout text-fg">{value || "—"}</dd>
    </div>
  );
}

function ChangePasswordForm() {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [touched, setTouched] = useState(false);

  const nextProblem = next ? passwordProblem(next) : null;
  const mismatch = confirm.length > 0 && confirm !== next;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (busy) return;
    const problem = passwordProblem(next);
    if (!current) return setError("Enter your current password.");
    if (problem) return setError(problem);
    if (next !== confirm) return setError("The new passwords do not match.");
    setBusy(true);
    setError("");
    try {
      const res = await authApi.changePassword(current, next);
      // The API revokes older tokens and returns a fresh one; keep this tab signed in with it.
      const token = (res.data as { accessToken?: string } | undefined)?.accessToken;
      if (token) localStorage.setItem("accessToken", token);
      setCurrent("");
      setNext("");
      setConfirm("");
      setTouched(false);
      toast("success", res.message ?? "Password changed.");
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="grid max-w-md gap-3">
      <div>
        <label htmlFor="pw-current" className="label">Current password</label>
        <input id="pw-current" type="password" className="input" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </div>
      <div>
        <label htmlFor="pw-new" className="label">New password</label>
        <input
          id="pw-new"
          type="password"
          className="input"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          aria-describedby="pw-rules"
          aria-invalid={(touched || next.length > 0) && !!nextProblem}
          required
        />
        <p id="pw-rules" className={`mt-1 text-footnote ${nextProblem && next ? "text-critical" : "text-fg-3"}`}>
          {nextProblem && next ? nextProblem : "At least 10 characters, with a letter and a number."}
        </p>
      </div>
      <div>
        <label htmlFor="pw-confirm" className="label">Confirm new password</label>
        <input
          id="pw-confirm"
          type="password"
          className="input"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          aria-invalid={mismatch}
          aria-describedby={mismatch ? "pw-mismatch" : undefined}
          required
        />
        {mismatch && <p id="pw-mismatch" className="mt-1 text-footnote text-critical">Passwords do not match.</p>}
      </div>
      {error && <p role="alert" className="text-footnote text-critical">{error}</p>}
      <p className="text-footnote text-fg-3">Changing your password signs you out on your other devices.</p>
      <div>
        <Button type="submit" loading={busy}>Change password</Button>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setMe((await authApi.me()).data as Me);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Could not load your profile.");
    }
  }, []);
  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- initial load
  }, [load]);

  const name = me?.profile ? [me.profile.firstName, me.profile.lastName].filter(Boolean).join(" ") : "";

  return (
    <div className="animate-fadeIn grid max-w-3xl gap-4">
      <PageHeader title="Settings" subtitle="Your account, password and appearance." />

      <Card>
        <CardHeader title="Profile" />
        {error ? (
          <ErrorCard message={error} onRetry={load} />
        ) : !me ? (
          <Skeleton height={150} />
        ) : (
          <>
            <dl>
              <Field label="Name" value={name} />
              <Field label="Email" value={me.email} />
              <Field label="Role" value={roleLabel(me.role)} />
              <Field label="Phone" value={me.profile?.phone} />
              {me.doctor && <Field label="Specialisation" value={[me.doctor.specialization, me.doctor.department?.name].filter(Boolean).join(" · ")} />}
            </dl>
            <p className="mt-3 text-footnote text-fg-3">To correct these details, ask your hospital administrator.</p>
          </>
        )}
      </Card>

      {me?.role === "ADMIN" && <FlagsmithControlPanel />}

      <Card>
        <CardHeader title="Password" />
        <ChangePasswordForm />
      </Card>

      <Card>
        <CardHeader title="Appearance" />
        <p className="mb-3 text-footnote text-fg-2">Saved on this device.</p>
        <ThemeSwitcher />
      </Card>

      <Card>
        <CardHeader title="Not available yet" />
        <p className="text-callout text-fg-2">
          Two-factor sign-in and notification preferences are not available yet. In-app notifications are always on.
        </p>
      </Card>
    </div>
  );
}
