"use client";
import { cn } from "@/lib/utils";
import React from "react";

// ── Badge ─────────────────────────────────────
interface BadgeProps {
  children: React.ReactNode;
  variant?: "blue" | "teal" | "green" | "orange" | "red" | "gray";
  className?: string;
}
export function Badge({ children, variant = "gray", className }: BadgeProps) {
  return (
    <span className={cn(`badge badge-${variant}`, className)}>
      {children}
    </span>
  );
}

// ── Button ────────────────────────────────────
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  children: React.ReactNode;
}
export function Button({
  children, variant = "primary", size = "md",
  loading, className, disabled, ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        "btn",
        `btn-${variant}`,
        size === "sm" ? "btn-sm" : size === "lg" ? "btn-lg" : "",
        className
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <>
          <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
          Loading...
        </>
      ) : children}
    </button>
  );
}

// ── Input ─────────────────────────────────────
interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, id, className, ...props }, ref) => (
    <div>
      {label && <label htmlFor={id} className="label">{label}</label>}
      <input
        id={id}
        ref={ref}
        className={cn("input", error ? "border-red-500" : "", className)}
        {...props}
      />
      {error && (
        <p style={{ fontSize: "12px", color: "var(--error)", marginTop: "4px" }}>{error}</p>
      )}
    </div>
  )
);
Input.displayName = "Input";

// ── Card ──────────────────────────────────────
interface CardProps {
  children: React.ReactNode;
  className?: string;
  padding?: string;
  onClick?: () => void;
}
export function Card({ children, className, padding = "24px", onClick }: CardProps) {
  return (
    <div
      className={cn("card", className)}
      style={{ padding }}
      onClick={onClick}
    >
      {children}
    </div>
  );
}

// ── Spinner ───────────────────────────────────
export function Spinner({ size = 20 }: { size?: number }) {
  return (
    <div
      style={{
        width: size, height: size,
        border: `${size / 8}px solid var(--surface-3)`,
        borderTopColor: "var(--primary)",
        borderRadius: "50%",
        animation: "spin 0.7s linear infinite",
      }}
    />
  );
}

// ── Empty State ───────────────────────────────
interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}
export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div
      style={{
        display: "flex", flexDirection: "column", alignItems: "center",
        justifyContent: "center", padding: "60px 20px", gap: "12px", textAlign: "center",
      }}
    >
      {icon && (
        <div style={{ fontSize: "48px", marginBottom: "8px" }}>{icon}</div>
      )}
      <h3 style={{ fontSize: "16px", fontWeight: "600", color: "var(--text-primary)" }}>{title}</h3>
      {description && (
        <p style={{ fontSize: "13px", color: "var(--text-tertiary)", maxWidth: "320px" }}>{description}</p>
      )}
      {action && <div style={{ marginTop: "8px" }}>{action}</div>}
    </div>
  );
}

// ── Skeleton ──────────────────────────────────
export function Skeleton({ width = "100%", height = 16, borderRadius = 8 }: {
  width?: number | string;
  height?: number;
  borderRadius?: number;
}) {
  return (
    <div
      className="skeleton"
      style={{ width, height, borderRadius }}
    />
  );
}

// ── Stats Card ────────────────────────────────
interface StatCardProps {
  label: string;
  value: string;
  change?: string;
  trend?: "up" | "down" | "neutral";
  icon: React.ReactNode;
  color?: "blue" | "teal" | "green" | "orange" | "red";
}
export function StatCard({ label, value, change, trend, icon, color = "blue" }: StatCardProps) {
  return (
    <div className={`stat-card ${color}`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "16px" }}>
        <div style={{ padding: "10px", background: "var(--surface-2)", borderRadius: "10px" }}>
          {icon}
        </div>
      </div>
      <div style={{ fontSize: "26px", fontWeight: "800", fontFamily: "var(--font-manrope, Manrope)", color: "var(--text-primary)", letterSpacing: "-0.02em" }}>
        {value}
      </div>
      <div style={{ fontSize: "13px", color: "var(--text-tertiary)", marginTop: "4px" }}>{label}</div>
      {change && (
        <div style={{ fontSize: "12px", fontWeight: "600", color: trend === "up" ? "var(--success)" : trend === "down" ? "var(--error)" : "var(--warning)", marginTop: "10px" }}>
          {change}
        </div>
      )}
    </div>
  );
}

// ── Page Header ────────────────────────────────
interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}
export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div style={{ display: "flex", gap: "10px" }}>{actions}</div>}
    </div>
  );
}
