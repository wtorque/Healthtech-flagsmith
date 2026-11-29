/**
 * Every Flagsmith feature OxicareOS reads. Keep this list in sync with docs/flagsmith-setup.md.
 *
 * `fallbackEnabled` is what users get when Flagsmith is unreachable or not configured.
 * Core workflow features fall back to ON (they are still protected by backend RBAC);
 * AI features fall back to OFF.
 *
 * Flags control availability and rollout only. They never grant access to data.
 */
export const FEATURES = {
  patient_ai_assistant: { fallbackEnabled: false, description: 'Patient AI health assistant' },
  patient_report_access_experiment: { fallbackEnabled: false, description: 'A/B experiment on report access UX' },
  doctor_ai_summary: { fallbackEnabled: false, description: 'AI-generated patient summary for doctors' },
  diagnostic_booking: { fallbackEnabled: true, description: 'Patients schedule sample collection for ordered tests' },
  pharmacy_ordering: { fallbackEnabled: true, description: 'Patients request prescribed medicines' },
  // ── Guest triage (public; evaluated from the environment or an anonymous identity) ──
  guest_triage_entry: { fallbackEnabled: true, description: 'Public symptom check front door' },
  triage_ai_config: { fallbackEnabled: true, description: 'Remote config (JSON): triage AI provider, turns, temperature' },
  hospital_ranking_weights: { fallbackEnabled: true, description: 'Remote config (JSON): nearest-doctor ranking weights and radius' },
  triage_handoff_cta_experiment: { fallbackEnabled: false, description: 'A/B experiment on the booking call-to-action after triage' },
  // ── Operations ──
  ops_ai_paused: { fallbackEnabled: false, description: 'Kill switch: pause all AI; deterministic rules keep working' },
  legacy_static_modules: { fallbackEnabled: false, description: 'Old staff pages that still show sample data' },
  // ── MedVi bridge ──
  medvi_report_explainer: { fallbackEnabled: true, description: 'Embedded MedVi report explainer and translator' },
  medvi_medicine_safety: { fallbackEnabled: true, description: 'Embedded MedVi medicine safety check' },
  show_demo_button: { fallbackEnabled: false, description: 'Quick demo sign-in on the login page' },
} as const;

export type FeatureName = keyof typeof FEATURES;

export const FEATURE_NAMES = Object.keys(FEATURES) as FeatureName[];

export function isFeatureName(name: string): name is FeatureName {
  return Object.prototype.hasOwnProperty.call(FEATURES, name);
}
