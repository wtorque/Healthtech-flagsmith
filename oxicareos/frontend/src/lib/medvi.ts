// Bridge to the MedVi app. Nothing that identifies a patient crosses it: only a mode, medicine
// names, flag changes going out and a booking urgency coming back.

export const MEDVI_URL = (process.env.NEXT_PUBLIC_MEDVI_URL || "http://localhost:5173").replace(/\/+$/, "");
export const MEDVI_ORIGIN = new URL(MEDVI_URL).origin;

export type MedviMode = "report" | "medicine" | "translator";
export type BookingUrgency = "tier1" | "tier2" | "tier3";

export const medviMode = (value: string | null): MedviMode => (value === "medicine" || value === "translator" ? value : "report");

/** Medicine names only: unique, no separators, capped. */
export function medicineNames(names: (string | null | undefined)[]): string[] {
  const clean = names.map((n) => (n ?? "").replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean);
  return [...new Set(clean)].slice(0, 20);
}

export function medviFrameSrc(mode: MedviMode, drugs: string[]): string {
  const query = new URLSearchParams({ embed: "1", mode });
  if (mode === "medicine" && drugs.length) query.set("drugs", medicineNames(drugs).join(","));
  return `${MEDVI_URL}/?${query}`;
}

/** The urgency of a booking request from our own MedVi frame, or null for anything else. */
export function bookingRequest(event: Pick<MessageEvent, "origin" | "source" | "data">, frame: unknown): BookingUrgency | null {
  if (event.origin !== MEDVI_ORIGIN || !frame || event.source !== frame) return null;
  const data = event.data as { type?: unknown; urgency?: unknown } | null;
  if (data?.type !== "OPEN_OXICARE_BOOKING") return null;
  return data.urgency === "tier1" || data.urgency === "tier3" ? data.urgency : "tier2";
}
