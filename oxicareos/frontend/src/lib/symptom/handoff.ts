"use client";

/**
 * Hand-off from the public symptom check to the consultation form.
 *
 * The summary lives in sessionStorage (this tab only, cleared when the tab closes) and is never
 * put in a URL. The patient sees and can edit it in the form before anything is sent.
 */

export type DoctorType =
  | "general" | "pediatrician" | "gynecologist" | "ent" | "skin" | "eye"
  | "orthopedic" | "dentist" | "psychiatrist" | "cardiologist" | "gastro" | "neurologist";
export type Urgency = "emergency" | "doctor_now" | "doctor_soon" | "home_watch";

export interface ConsultHandoff {
  reason: string;
  doctorType: DoctorType;
  urgency: Urgency;
  createdAt: number;
}

const KEY = "oxicare.symptomHandoff";
const MAX_AGE_MS = 15 * 60 * 1000; // stale summaries are dropped (shared devices)
const REASON_MAX = 1000; // the consultation form's limit

const URGENCY_LABEL: Record<Urgency, string> = {
  emergency: "Emergency",
  doctor_now: "See a doctor today",
  doctor_soon: "See a doctor in the next few days",
  home_watch: "Watch for 2 to 3 days",
};

/** Builds the reason text from what the person typed plus the guide's urgency and questions. */
export function buildReason(input: { userMessages: string[]; urgency: Urgency; doctorLabel: string; askDoctor: string[] }): string {
  const lines = [
    "From the OxiCareOS symptom check (not a diagnosis):",
    `What I described: ${input.userMessages.join(" · ")}`,
    `Suggested urgency: ${URGENCY_LABEL[input.urgency]}`,
    `Suggested doctor: ${input.doctorLabel}`,
  ];
  if (input.askDoctor.length) lines.push(`Questions I want to ask: ${input.askDoctor.join(" ")}`);
  const text = lines.join("\n");
  return text.length > REASON_MAX ? text.slice(0, REASON_MAX - 1) + "…" : text;
}

export function saveHandoff(h: Omit<ConsultHandoff, "createdAt">): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...h, createdAt: Date.now() }));
  } catch {
    /* storage blocked: the patient can still type the reason */
  }
}

/** Reads and REMOVES the hand-off, so it is used once. */
export function takeHandoff(): ConsultHandoff | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) return null;
    const h = JSON.parse(raw) as ConsultHandoff;
    if (typeof h.reason !== "string" || Date.now() - h.createdAt > MAX_AGE_MS) return null;
    return { ...h, reason: h.reason.slice(0, REASON_MAX) };
  } catch {
    return null;
  }
}

export function clearHandoff(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function hasHandoff(): boolean {
  try {
    return Boolean(sessionStorage.getItem(KEY));
  } catch {
    return false;
  }
}

const SPECIALTY_WORDS: Record<DoctorType, string[]> = {
  general: ["general", "physician", "medicine"],
  pediatrician: ["pediatric", "paediatric", "child"],
  gynecologist: ["gyn", "obstet", "women"],
  ent: ["ent", "otolaryng", "ear"],
  skin: ["derma", "skin"],
  eye: ["ophthal", "eye"],
  orthopedic: ["ortho", "bone"],
  dentist: ["dent"],
  psychiatrist: ["psychiat", "mental"],
  cardiologist: ["cardio", "heart"],
  gastro: ["gastro"],
  neurologist: ["neuro"],
};

/** Picks the doctor whose specialization best matches the suggested type; null if none fits. */
export function matchDoctor<T extends { id: string; specialization: string }>(doctors: T[], type: DoctorType): T | null {
  const words = SPECIALTY_WORDS[type];
  return doctors.find((d) => words.some((w) => d.specialization.toLowerCase().includes(w))) ?? null;
}
