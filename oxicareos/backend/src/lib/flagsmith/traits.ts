/**
 * The ONLY traits OxicareOS ever sends to Flagsmith. Anything else is dropped.
 * No names, emails, ages, conditions, symptoms, report contents or record IDs.
 */
export const ALLOWED_TRAIT_KEYS = ['user_type', 'platform', 'experiment_cohort'] as const;
export type TraitKey = (typeof ALLOWED_TRAIT_KEYS)[number];
export type Traits = Partial<Record<TraitKey, string>>;

const ALLOWED_PLATFORMS = new Set(['web', 'mobile_web', 'ios', 'android']);

export function buildTraits(input: { role: string; platform?: string; isSynthetic: boolean }): Traits {
  const platform = input.platform && ALLOWED_PLATFORMS.has(input.platform) ? input.platform : 'web';
  return {
    user_type: input.role.toLowerCase(),
    platform,
    experiment_cohort: input.isSynthetic ? 'synthetic' : 'real',
  };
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
