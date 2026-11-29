// Request/response contract for POST /api/v1/symptom-chat.
// Port of MediSamajh shared/chat.ts (zod v4 → v3). The AI only writes questions and wording;
// urgency floors, doctor type for children and any medicine mention are decided by code (safety.ts).
import { z } from 'zod';
import type { GeneralMedicine, RedFlag, SymptomCategory, Urgency } from './safety';

export const LANGS = ['en', 'hi', 'te'] as const;
export type Lang = (typeof LANGS)[number];

export const DOCTORS = [
  'general', 'pediatrician', 'gynecologist', 'ent', 'skin', 'eye',
  'orthopedic', 'dentist', 'psychiatrist', 'cardiologist', 'gastro', 'neurologist',
] as const;
export type DoctorType = (typeof DOCTORS)[number];

const AGE = ['infant', 'child', 'adult', 'senior', 'unknown'] as const;
const CONDITION = ['bloodThinner', 'kidneyLiver', 'ulcer', 'allergyPainMeds', 'diabetes', 'heartBP', 'other'] as const;
const CATEGORY = ['headache', 'fever', 'body_pain', 'loose_motion', 'vomiting', 'cough_cold', 'other'] as const;
const URGENCY = ['emergency', 'doctor_now', 'doctor_soon', 'home_watch'] as const;

export const ChatMessage = z.object({
  role: z.enum(['user', 'bot']),
  text: z.string().trim().min(1).max(600),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

export const ChatProfile = z.object({
  ageGroup: z.enum(AGE),
  pregnant: z.boolean(),
  conditions: z.array(z.enum(CONDITION)).max(CONDITION.length),
  // true only if the person was asked. An empty list with false means "not asked", not "none".
  conditionsKnown: z.boolean(),
});

export const ChatBody = z
  .object({
    language: z.enum(LANGS),
    profile: ChatProfile,
    messages: z.array(ChatMessage).min(1).max(14),
  })
  .refine((b) => b.messages[b.messages.length - 1]?.role === 'user', { message: 'last message must be from the user' });
export type ChatBody = z.infer<typeof ChatBody>;

export const MAX_QUESTIONS = 4;

/** What the model must return. Flat on purpose: simpler JSON schema for a small local model. */
export const ChatModelOutput = z.object({
  type: z.enum(['question', 'guidance']),
  category: z.enum(CATEGORY),
  message: z.string(),
  options: z.array(z.string()),
  urgency: z.enum(URGENCY),
  possible_causes: z.array(z.string()),
  doctor: z.enum(DOCTORS),
  watch_for: z.array(z.string()),
  ask_doctor: z.array(z.string()),
});
export type ChatModelOutput = z.infer<typeof ChatModelOutput>;

/** JSON schema handed to Ollama's `format` (mirrors ChatModelOutput). */
export const CHAT_MODEL_JSON_SCHEMA = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['question', 'guidance'] },
    category: { type: 'string', enum: [...CATEGORY] },
    message: { type: 'string' },
    options: { type: 'array', items: { type: 'string' } },
    urgency: { type: 'string', enum: [...URGENCY] },
    possible_causes: { type: 'array', items: { type: 'string' } },
    doctor: { type: 'string', enum: [...DOCTORS] },
    watch_for: { type: 'array', items: { type: 'string' } },
    ask_doctor: { type: 'array', items: { type: 'string' } },
  },
  required: ['type', 'category', 'message', 'options', 'urgency', 'possible_causes', 'doctor', 'watch_for', 'ask_doctor'],
} as const;

export type ChatResponse =
  | { kind: 'redflag'; redFlag: RedFlag }
  | { kind: 'question'; message: string; options: string[] }
  | {
      kind: 'guidance';
      /** true when the model could not be used; the client shows fixed "please see a doctor" text. */
      fallback: boolean;
      category: SymptomCategory;
      urgency: Urgency;
      doctor: DoctorType;
      message: string;
      possible_causes: string[];
      watch_for: string[];
      ask_doctor: string[];
      medicine: GeneralMedicine | null;
    };
