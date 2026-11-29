"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, HeartPulse } from "lucide-react";
import { ApiError, authApi } from "@/lib/api";
import { afterSignIn } from "@/lib/session";
import { hasPendingTriage } from "@/lib/triage-storage";

// Patient self sign-up: the after-chat sign-in bridge for new visitors. Creates a PATIENT account only.
// Matches the light-only sign-in screen until its U4 redesign.

const field: React.CSSProperties = {
  width: "100%",
  minHeight: 44,
  padding: "10px 12px",
  border: "1px solid #CBD5E1",
  borderRadius: 10,
  fontSize: 15,
  background: "#FFFFFF",
  color: "#0F172A",
};
const labelStyle: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 600, color: "#334155", marginBottom: 6 };

export default function SignupPage() {
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    dateOfBirth: "",
    gender: "",
    password: "",
    acceptTerms: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!form.acceptTerms) return setError("Please accept the terms to continue.");
    setBusy(true);
    try {
      const res = await authApi.signup(form);
      const data = res.data as { accessToken: string; user: { role: string } };
      localStorage.setItem("accessToken", data.accessToken);
      localStorage.setItem("user", JSON.stringify(data.user));
      const next = new URLSearchParams(window.location.search).get("next") ?? (hasPendingTriage() ? "/book/confirm" : null);
      window.location.href = afterSignIn(data.user.role, next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the account. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const maxDob = new Date();
  maxDob.setFullYear(maxDob.getFullYear() - 18);

  return (
    <div
      style={{
        width: "100%",
        maxWidth: 520,
        background: "#FFFFFF",
        borderRadius: 20,
        padding: "32px 28px",
        boxShadow: "0 10px 40px rgba(15,23,42,0.08)",
        position: "relative",
        zIndex: 1,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
        <HeartPulse size={22} color="#2563EB" aria-hidden />
        <span style={{ fontWeight: 700, color: "#0F172A" }}>OxiCareOS</span>
      </div>
      <h1 style={{ fontSize: 24, fontWeight: 700, color: "#0F172A" }}>Create your patient account</h1>
      <p style={{ fontSize: 14, color: "#64748B", marginTop: 4 }}>
        Book consultations, see your reports and order prescribed medicines. Staff accounts are created by the hospital.
      </p>

      <form onSubmit={submit} style={{ display: "grid", gap: 14, marginTop: 20 }} noValidate>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <label htmlFor="firstName" style={labelStyle}>First name</label>
            <input id="firstName" style={field} autoComplete="given-name" required maxLength={60} value={form.firstName} onChange={set("firstName")} />
          </div>
          <div>
            <label htmlFor="lastName" style={labelStyle}>Last name</label>
            <input id="lastName" style={field} autoComplete="family-name" required maxLength={60} value={form.lastName} onChange={set("lastName")} />
          </div>
        </div>
        <div>
          <label htmlFor="email" style={labelStyle}>Email</label>
          <input id="email" type="email" style={field} autoComplete="email" required value={form.email} onChange={set("email")} />
        </div>
        <div>
          <label htmlFor="phone" style={labelStyle}>Mobile number</label>
          <input id="phone" type="tel" inputMode="tel" style={field} autoComplete="tel" placeholder="98765 43210" required value={form.phone} onChange={set("phone")} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <label htmlFor="dob" style={labelStyle}>Date of birth</label>
            <input id="dob" type="date" style={field} autoComplete="bday" required max={maxDob.toISOString().slice(0, 10)} value={form.dateOfBirth} onChange={set("dateOfBirth")} />
          </div>
          <div>
            <label htmlFor="gender" style={labelStyle}>Gender</label>
            <select id="gender" style={field} required value={form.gender} onChange={set("gender")}>
              <option value="">Select</option>
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="password" style={labelStyle}>Password</label>
          <input id="password" type="password" style={field} autoComplete="new-password" required minLength={10} value={form.password} onChange={set("password")} aria-describedby="pw-hint" />
          <p id="pw-hint" style={{ fontSize: 12, color: "#64748B", marginTop: 4 }}>At least 10 characters, with a letter and a number.</p>
        </div>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, color: "#475569" }}>
          <input type="checkbox" checked={form.acceptTerms} onChange={set("acceptTerms")} style={{ marginTop: 3 }} />
          <span>
            I agree that OxiCareOS stores my details to manage my care, as described in the privacy notice. I am 18 or older.
            Patients under 18 are registered by the hospital with a guardian.
          </span>
        </label>
        {error && <p role="alert" style={{ color: "#B42318", fontSize: 13 }}>{error}</p>}
        <button
          type="submit"
          disabled={busy}
          style={{
            minHeight: 48,
            borderRadius: 12,
            background: "#2563EB",
            color: "#FFFFFF",
            fontWeight: 600,
            fontSize: 15,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            opacity: busy ? 0.7 : 1,
            cursor: busy ? "wait" : "pointer",
          }}
        >
          {busy ? "Creating account…" : <>Create account <ArrowRight size={16} aria-hidden /></>}
        </button>
      </form>

      <p style={{ textAlign: "center", marginTop: 18, fontSize: 13, color: "#64748B" }}>
        Already have an account? <Link href="/login" style={{ color: "#2563EB", fontWeight: 600 }}>Sign in</Link>
        {" · "}
        <Link href="/triage" style={{ color: "#2563EB" }}>Check symptoms first</Link>
      </p>
    </div>
  );
}
