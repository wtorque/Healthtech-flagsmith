"use client";

import type { Metadata } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Eye,
  EyeOff,
  Shield,
  Activity,
  Lock,
  Mail,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import { API_BASE } from "@/lib/api";
import { afterSignIn } from "@/lib/session";

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  // Demo sign-in details are shown only while the `show_demo_button` flag is ON.
  const [demo, setDemo] = useState<{ email: string; password: string } | null>(null);
  useEffect(() => {
    fetch(`${API_BASE}/public/triage/status`)
      .then((r) => r.json())
      .then((r) => setDemo(r?.data?.demoLogin ?? null))
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || "Login failed. Please check your credentials.");
        return;
      }

      // Store token and redirect
      localStorage.setItem("accessToken", data.data.accessToken);
      localStorage.setItem("user", JSON.stringify(data.data.user));
      window.location.href = afterSignIn(data.data.user.role, new URLSearchParams(window.location.search).get("next"));
    } catch {
      setError("Unable to connect to server. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const features = [
    "Unified patient management",
    "Real-time appointment scheduling",
    "Integrated billing & pharmacy",
    "Advanced analytics & reports",
  ];

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: "48px",
        maxWidth: "1100px",
        width: "100%",
        alignItems: "center",
      }}
    >
      {/* ── Left Panel — Brand ── */}
      <div style={{ padding: "8px" }}>
        {/* Logo */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "48px" }}>
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "14px",
              background: "linear-gradient(135deg, #2563EB 0%, #0D9488 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 8px 24px rgba(37,99,235,0.25)",
            }}
          >
            <Activity size={26} color="#fff" strokeWidth={2.5} />
          </div>
          <div>
            <div
              style={{
                fontSize: "20px",
                fontWeight: "800",
                fontFamily: "var(--font-manrope, Manrope, sans-serif)",
                color: "#0F172A",
                letterSpacing: "-0.02em",
              }}
            >
              Hospital OS
            </div>
            <div style={{ fontSize: "12px", color: "#64748B", fontWeight: "500", marginTop: "1px" }}>
              Enterprise Healthcare Platform
            </div>
          </div>
        </div>

        {/* Headline */}
        <h1
          style={{
            fontSize: "42px",
            fontWeight: "800",
            fontFamily: "var(--font-manrope, Manrope, sans-serif)",
            color: "#0F172A",
            lineHeight: "1.15",
            letterSpacing: "-0.03em",
            marginBottom: "20px",
          }}
        >
          Smarter Hospital
          <br />
          <span
            style={{
              background: "linear-gradient(135deg, #2563EB, #0D9488)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
            }}
          >
            Operations.
          </span>
        </h1>

        <p
          style={{
            fontSize: "15px",
            color: "#64748B",
            lineHeight: "1.7",
            marginBottom: "36px",
            maxWidth: "380px",
          }}
        >
          A unified operating system for modern hospitals. Manage patients,
          staff, appointments, billing, and analytics — all in one place.
        </p>

        {/* Feature list */}
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {features.map((feature) => (
            <div key={feature} style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <CheckCircle2 size={18} color="#0D9488" strokeWidth={2.5} />
              <span style={{ fontSize: "14px", color: "#475569", fontWeight: "500" }}>
                {feature}
              </span>
            </div>
          ))}
        </div>

        {/* Stats row */}
        <div
          style={{
            display: "flex",
            gap: "32px",
            marginTop: "48px",
            paddingTop: "32px",
            borderTop: "1px solid #E2E8F0",
          }}
        >
          {[
            { value: "500+", label: "Hospitals" },
            { value: "2M+", label: "Patients" },
            { value: "99.9%", label: "Uptime" },
          ].map((stat) => (
            <div key={stat.label}>
              <div
                style={{
                  fontSize: "24px",
                  fontWeight: "800",
                  fontFamily: "var(--font-manrope, Manrope, sans-serif)",
                  color: "#0F172A",
                  letterSpacing: "-0.02em",
                }}
              >
                {stat.value}
              </div>
              <div style={{ fontSize: "12px", color: "#94A3B8", fontWeight: "500", marginTop: "2px" }}>
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Right Panel — Login Form ── */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #E2E8F0",
          borderRadius: "24px",
          padding: "44px",
          boxShadow: "0 20px 40px rgba(0,0,0,0.06), 0 0 0 1px rgba(0,0,0,0.03)",
        }}
      >
        {/* Form header */}
        <div style={{ marginBottom: "32px" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "5px 12px",
              background: "#EFF6FF",
              border: "1px solid #BFDBFE",
              borderRadius: "100px",
              marginBottom: "16px",
            }}
          >
            <Shield size={13} color="#2563EB" />
            <span style={{ fontSize: "12px", fontWeight: "600", color: "#2563EB" }}>
              Secure Access
            </span>
          </div>
          <h2
            style={{
              fontSize: "26px",
              fontWeight: "800",
              fontFamily: "var(--font-manrope, Manrope, sans-serif)",
              color: "#0F172A",
              letterSpacing: "-0.02em",
              marginBottom: "6px",
            }}
          >
            Sign in to your account
          </h2>
          <p style={{ fontSize: "14px", color: "#94A3B8" }}>
            Enter your credentials to access the portal
          </p>
        </div>

        {/* Error alert */}
        {error && (
          <div
            style={{
              padding: "12px 16px",
              background: "#FEF2F2",
              border: "1px solid #FEE2E2",
              borderRadius: "12px",
              marginBottom: "20px",
              fontSize: "13px",
              color: "#DC2626",
              fontWeight: "500",
            }}
          >
            {error}
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* Email field */}
          <div>
            <label
              htmlFor="email"
              style={{
                display: "block",
                fontSize: "13px",
                fontWeight: "600",
                color: "#374151",
                marginBottom: "8px",
              }}
            >
              Email Address
            </label>
            <div style={{ position: "relative" }}>
              <Mail
                size={16}
                color="#94A3B8"
                style={{ position: "absolute", left: "14px", top: "50%", transform: "translateY(-50%)" }}
              />
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="doctor@hospital.com"
                style={{
                  width: "100%",
                  padding: "11px 14px 11px 42px",
                  background: "#FAFAFA",
                  border: "1px solid #E2E8F0",
                  borderRadius: "12px",
                  fontSize: "14px",
                  color: "#0F172A",
                  outline: "none",
                  transition: "all 150ms ease",
                  fontFamily: "inherit",
                }}
                onFocus={(e) => {
                  e.target.style.borderColor = "#2563EB";
                  e.target.style.background = "#fff";
                  e.target.style.boxShadow = "0 0 0 3px rgba(37,99,235,0.12)";
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = "#E2E8F0";
                  e.target.style.background = "#FAFAFA";
                  e.target.style.boxShadow = "none";
                }}
              />
            </div>
          </div>

          {/* Password field */}
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <label
                htmlFor="password"
                style={{ fontSize: "13px", fontWeight: "600", color: "#374151" }}
              >
                Password
              </label>
              <Link
                href="/forgot-password"
                style={{ fontSize: "12px", color: "#2563EB", fontWeight: "500" }}
              >
                Forgot password?
              </Link>
            </div>
            <div style={{ position: "relative" }}>
              <Lock
                size={16}
                color="#94A3B8"
                style={{ position: "absolute", left: "14px", top: "50%", transform: "translateY(-50%)" }}
              />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                style={{
                  width: "100%",
                  padding: "11px 44px 11px 42px",
                  background: "#FAFAFA",
                  border: "1px solid #E2E8F0",
                  borderRadius: "12px",
                  fontSize: "14px",
                  color: "#0F172A",
                  outline: "none",
                  transition: "all 150ms ease",
                  fontFamily: "inherit",
                }}
                onFocus={(e) => {
                  e.target.style.borderColor = "#2563EB";
                  e.target.style.background = "#fff";
                  e.target.style.boxShadow = "0 0 0 3px rgba(37,99,235,0.12)";
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = "#E2E8F0";
                  e.target.style.background = "#FAFAFA";
                  e.target.style.boxShadow = "none";
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: "absolute",
                  right: "14px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: "#94A3B8",
                  padding: "0",
                  display: "flex",
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {/* Submit button */}
          <button
            id="login-submit-btn"
            type="submit"
            disabled={isLoading}
            style={{
              width: "100%",
              padding: "13px",
              background: isLoading
                ? "#93C5FD"
                : "linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)",
              color: "#fff",
              border: "none",
              borderRadius: "12px",
              fontSize: "15px",
              fontWeight: "600",
              cursor: isLoading ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              transition: "all 200ms ease",
              fontFamily: "inherit",
              marginTop: "4px",
              boxShadow: isLoading ? "none" : "0 4px 14px rgba(37,99,235,0.3)",
            }}
          >
            {isLoading ? (
              <>
                <div
                  style={{
                    width: "16px",
                    height: "16px",
                    border: "2px solid rgba(255,255,255,0.4)",
                    borderTopColor: "#fff",
                    borderRadius: "50%",
                    animation: "spin 0.8s linear infinite",
                  }}
                />
                Signing in...
              </>
            ) : (
              <>
                Sign In
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        {/* Patients: self sign-up and the public symptom check */}
        <div style={{ marginTop: "20px", display: "grid", gap: "8px", textAlign: "center", fontSize: "13px", color: "#64748B" }}>
          <p>
            New patient?{" "}
            <Link href="/signup" style={{ color: "#2563EB", fontWeight: 600 }}>
              Create an account
            </Link>
          </p>
          <p>
            Not feeling well?{" "}
            <Link href="/triage" style={{ color: "#2563EB", fontWeight: 600 }}>
              Check your symptoms
            </Link>{" "}
            (no account needed)
          </p>
        </div>

        {/* Demo credentials */}
        {demo && <div
          style={{
            marginTop: "24px",
            padding: "14px 16px",
            background: "#F8FAFC",
            border: "1px solid #E2E8F0",
            borderRadius: "12px",
          }}
        >
          <p style={{ fontSize: "12px", fontWeight: "600", color: "#64748B", marginBottom: "8px" }}>
            Demo Credentials
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <p style={{ fontSize: "12px", color: "#94A3B8" }}>
              Admin: <span style={{ color: "#0F172A", fontWeight: "500" }}>{demo.email}</span>
            </p>
            <p style={{ fontSize: "12px", color: "#94A3B8" }}>
              Password: <span style={{ color: "#0F172A", fontWeight: "500" }}>{demo.password}</span>
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ marginTop: 10 }}
            onClick={() => {
              setEmail(demo.email);
              setPassword(demo.password);
            }}
          >
            Use demo admin login
          </button>
        </div>}

        {/* Footer */}
        <p style={{ textAlign: "center", marginTop: "24px", fontSize: "12px", color: "#94A3B8" }}>
          Protected by enterprise-grade security.{" "}
          <Link href="/privacy" style={{ color: "#2563EB" }}>
            Privacy Policy
          </Link>
        </p>
      </div>

      {/* Spin animation */}
      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
