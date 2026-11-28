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
  // Public (no account) features are evaluated from environment flags only: no identity, no traits.
  symptom_chat: { fallbackEnabled: false, description: 'Public symptom check (local AI, code-decided safety)' },
  symptom_chat_voice: { fallbackEnabled: false, description: 'On-device voice input in the symptom check' },
  patient_signup: { fallbackEnabled: false, description: 'Patient self sign-up' },
} as const;

export type FeatureName = keyof typeof FEATURES;

export const FEATURE_NAMES = Object.keys(FEATURES) as FeatureName[];

export function isFeatureName(name: string): name is FeatureName {
  return Object.prototype.hasOwnProperty.call(FEATURES, name);
}
