/**
 * The ONLY traits OxicareOS ever sends to Flagsmith (docs/blueprint/brain.md §4). Anything else is
 * dropped. No names, emails, phones, ages, conditions, symptoms, report contents or record IDs.
 *
 * - role:              lower-case role (patient, doctor, …, guest)
 * - hospital_id:       the hospital's public code (e.g. hosp_hyd_01), staff only; drives `pilot_hospitals`
 * - preferred_lang:    en | hi | te
 * - auth_method:       password | guest
 * - experiment_cohort: real | synthetic. Kept on purpose so simulated traffic can be excluded in Flagsmith
 *                      too (honest metrics); it is not personal data.
 */
export const ALLOWED_TRAIT_KEYS = ['role', 'hospital_id', 'preferred_lang', 'auth_method', 'experiment_cohort'] as const;
export type TraitKey = (typeof ALLOWED_TRAIT_KEYS)[number];
export type Traits = Partial<Record<TraitKey, string>>;

const LANGS = new Set(['en', 'hi', 'te']);
const HOSPITAL_CODE = /^hosp_[a-z]{3}_\d{2}$/;

export function buildTraits(input: {
  role: string;
  isSynthetic: boolean;
  /** Accepted for older callers; no longer sent. */
  platform?: string;
  hospitalCode?: string | null;
  preferredLang?: string | null;
  authMethod?: 'password' | 'guest';
}): Traits {
  const traits: Traits = {
    role: input.role.toLowerCase(),
    auth_method: input.authMethod ?? (input.role === 'GUEST' ? 'guest' : 'password'),
    experiment_cohort: input.isSynthetic ? 'synthetic' : 'real',
  };
  if (input.preferredLang && LANGS.has(input.preferredLang)) traits.preferred_lang = input.preferredLang;
  if (input.hospitalCode && HOSPITAL_CODE.test(input.hospitalCode)) traits.hospital_id = input.hospitalCode;
  return traits;
}

/** Defensive filter applied right before any SDK call. */
export function sanitizeTraits(traits: Record<string, unknown>): Traits {
  const out: Traits = {};
  for (const key of ALLOWED_TRAIT_KEYS) {
    const v = traits[key];
    if (typeof v === 'string' && v.length <= 32) out[key] = v;
  }
  return out;
}
