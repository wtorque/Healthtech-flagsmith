import { z } from 'zod';
import type { EvaluatedFlag } from './client';

/**
 * Typed Remote Config read from Flagsmith flag VALUES. A missing, disabled or malformed value
 * falls back to the defaults below, so a bad edit in the dashboard can never break the app.
 */

export const TriageAiConfig = z.object({
  provider: z.enum(['ollama', 'rules_only']).catch('ollama'),
  max_guest_turns: z.number().int().min(1).max(14).catch(8),
  temperature: z.number().min(0).max(1).catch(0.2),
});
export type TriageAiConfig = z.infer<typeof TriageAiConfig>;
export const DEFAULT_TRIAGE_AI_CONFIG: TriageAiConfig = { provider: 'ollama', max_guest_turns: 8, temperature: 0.2 };

export const HospitalRankingWeights = z.object({
  specialty: z.number().min(0).max(1).catch(0.45),
  distance: z.number().min(0).max(1).catch(0.35),
  slot: z.number().min(0).max(1).catch(0.2),
  radius_km: z.number().min(1).max(200).catch(20),
});
export type HospitalRankingWeights = z.infer<typeof HospitalRankingWeights>;
export const DEFAULT_RANKING_WEIGHTS: HospitalRankingWeights = { specialty: 0.45, distance: 0.35, slot: 0.2, radius_km: 20 };

function parse<T>(flag: EvaluatedFlag | undefined, schema: z.ZodType<T, z.ZodTypeDef, unknown>, fallback: T): { value: T; source: 'FLAGSMITH' | 'DEFAULT' } {
  if (!flag || !flag.enabled || flag.source !== 'FLAGSMITH' || flag.value === null || flag.value === undefined) {
    return { value: fallback, source: 'DEFAULT' };
  }
  try {
    const raw = typeof flag.value === 'string' ? JSON.parse(flag.value) : flag.value;
    const parsed = schema.safeParse({ ...(fallback as object), ...(raw as object) });
    return parsed.success ? { value: parsed.data, source: 'FLAGSMITH' } : { value: fallback, source: 'DEFAULT' };
  } catch {
    return { value: fallback, source: 'DEFAULT' };
  }
}

export const triageAiConfig = (flag?: EvaluatedFlag) => parse<TriageAiConfig>(flag, TriageAiConfig, DEFAULT_TRIAGE_AI_CONFIG);
export const rankingWeights = (flag?: EvaluatedFlag) => parse<HospitalRankingWeights>(flag, HospitalRankingWeights, DEFAULT_RANKING_WEIGHTS);
