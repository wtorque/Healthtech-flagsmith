// Request and response contract for POST /api/explain, shared by browser and server.
import { z } from 'zod';

export const LANGS = ['en', 'hi', 'te'] as const;
export type Lang = (typeof LANGS)[number];

export const Medicine = z.object({
  name: z.string().max(100),
  // Empty string means "not matched in the local reference". Never a guess.
  generic: z.string().max(100),
});
export type Medicine = z.infer<typeof Medicine>;

export const Interaction = z.object({
  id: z.string().max(100),
  medicines: z.tuple([z.string().max(100), z.string().max(100)]),
  severity: z.enum(['major', 'moderate']),
  risk: z.string().max(2000),
  default_advice: z.string().max(2000),
});
export type Interaction = z.infer<typeof Interaction>;

export const ExplainBody = z.object({
  maskedText: z.string().min(1).max(30000),
  language: z.enum(LANGS),
  medicines: z.array(Medicine).max(30),
  interactions: z.array(Interaction).max(100),
});
export type ExplainBody = z.infer<typeof ExplainBody>;

// What the model must return. Kept separate from ExplainResponse so the
// model never controls fields such as `mode`.
export const ModelOutput = z.object({
  summary: z.string(),
  findings: z.array(z.object({
    test: z.string(),
    value: z.string(),
    range: z.string(),
    status: z.enum(['low', 'normal', 'high']),
    meaning: z.string(),
  })),
  urgency: z.object({
    level: z.enum(['green', 'yellow', 'red']),
    reason: z.string(),
  }),
  questions_for_doctor: z.array(z.string()).length(3),
  medicine_notes: z.array(z.object({ name: z.string(), note: z.string() })),
  interaction_explanations: z.array(z.object({
    id: z.string(),
    severity: z.enum(['major', 'moderate']),
    explanation: z.string(),
    advice: z.string(),
  })),
});
export type ModelOutput = z.infer<typeof ModelOutput>;

export const ExplainResponse = ModelOutput.extend({
  // 'demo' = fixed offline sample (LLM_PROVIDER=mock), shown with a banner.
  mode: z.enum(['ai', 'demo']),
});
export type ExplainResponse = z.infer<typeof ExplainResponse>;

export type ApiErrorCode =
  | 'INVALID_REQUEST' | 'BUSY' | 'RATE_LIMITED' | 'TIMEOUT'
  | 'AI_NOT_CONFIGURED' | 'AI_PAUSED' | 'EXPLANATION_UNAVAILABLE' | 'REQUEST_TOO_LARGE';
