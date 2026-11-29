"use client";

import { API_BASE } from "@/lib/api";

export interface SessionUser {
  id: string;
  email: string;
  role: string;
  profile?: { firstName: string; lastName: string } | null;
}

export const STAFF_ROLES = ["ADMIN", "DOCTOR", "NURSE", "RECEPTIONIST", "PHARMACIST", "LAB_TECH"];

export function getSessionUser(): SessionUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("user");
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

/** Landing page for a role. Patients never land on staff screens. */
export function homeFor(role: string): string {
  switch (role) {
    case "PATIENT":
      return "/portal";
    case "DOCTOR":
      return "/workspace";
    case "NURSE":
      return "/rooms";
    case "LAB_TECH":
      return "/lab";
    case "PHARMACIST":
      return "/pharmacy/orders";
    default:
      // ADMIN, RECEPTIONIST and any other staff role.
      return "/dashboard";
  }
}

/**
 * Where to go after sign-in or sign-up. A `?next=` path is honoured only for patients and only
 * inside the portal, so it cannot become an open redirect or send a patient to staff screens.
 */
export function afterSignIn(role: string, next: string | null): string {
  if (role === "PATIENT" && next && (/^\/portal(\/[A-Za-z0-9/_-]*)?$/.test(next) || next === "/book/confirm")) return next;
  return homeFor(role);
}

const listeners = new Set<() => void>();
/** Lets per-user caches (flags, experiment assignments) reset on sign-out or account switch. */
export function onSessionEnd(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function signOut(): Promise<void> {
  const token = localStorage.getItem("accessToken");
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    // Sign-out must still complete locally when the API is unreachable.
  }
  listeners.forEach((fn) => fn());
  // Remove session data only; per-device UI preferences (theme, sidebar) survive sign-out.
  for (const key of ["accessToken", "user", "hospital-os-store"]) localStorage.removeItem(key);
  sessionStorage.clear();
  window.location.href = "/login";
}
