"use client";

/**
 * Bridge between the guest symptom check and the signed-in booking (docs/blueprint/brain.md §3.2).
 *
 * The pending booking lives in sessionStorage (this tab only) for at most 15 minutes, so it
 * survives the sign-in redirect but not a shared device's next visitor. It holds MASKED text only
 * and is wiped as soon as the booking is committed, or on "start over". It never goes in a URL.
 */

export type Urgency = "emergency" | "doctor_now" | "doctor_soon" | "home_watch";

export interface PendingTriage {
  brief: {
    described: string;
    urgency: Urgency;
    tier: 1 | 2 | 3;
    specialty: string;
    specialtyLabel?: string;
    questions: string[];
  };
  doctor: { id: string; name: string; specialization: string; fee: number; slot: string | null };
  hospital: { code: string; name: string; address: string; distanceKm: number };
  anonId?: string;
  createdAt: number;
}

const KEY = "oxicare.pendingTriage";
const TTL_MS = 15 * 60 * 1000;

export function savePendingTriage(p: Omit<PendingTriage, "createdAt">): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...p, createdAt: Date.now() }));
  } catch {
    /* storage blocked: the visitor can still book from the portal */
  }
}

export function readPendingTriage(): PendingTriage | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingTriage;
    if (!p?.brief?.described || Date.now() - p.createdAt > TTL_MS) {
      sessionStorage.removeItem(KEY);
      return null;
    }
    return p;
  } catch {
    return null;
  }
}

export function wipePendingTriage(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export const hasPendingTriage = (): boolean => readPendingTriage() !== null;

/** Anonymous id for the guest experiment: random, per tab, never linked to a person. */
export function guestId(): string {
  try {
    let id = sessionStorage.getItem("oxicare.anonId");
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem("oxicare.anonId", id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}
