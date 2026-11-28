// Request and response contract for POST /api/chat (symptom guide), shared by browser and server.
// The AI only writes questions and plain-language wording. Urgency floors, doctor type for children,
// and any medicine mention are decided by code (shared/safety.ts), never by the model.
import { z } from 'zod';
import { LANGS } from './schema';
import { AGE_GROUPS, CONDITIONS, SYMPTOM_CATEGORIES, type GeneralMedicine, type RedFlag, type Urgency } from './safety';

export const DOCTORS = [
  'general', 'pediatrician', 'gynecologist', 'ent', 'skin', 'eye',
  'orthopedic', 'dentist', 'psychiatrist', 'cardiologist', 'gastro', 'neurologist',
] as const;
export type DoctorType = (typeof DOCTORS)[number];

export const ChatMessage = z.object({
  role: z.enum(['user', 'bot']),
  text: z.string().min(1).max(600),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

export const ChatProfile = z.object({
  ageGroup: z.enum([...AGE_GROUPS, 'unknown']),
  pregnant: z.boolean(),
  conditions: z.array(z.enum(CONDITIONS)).max(CONDITIONS.length),
  // true only if the person was asked. An empty list with false means "not asked", not "none".
  conditionsKnown: z.boolean(),
});

export const ChatBody = z.object({
  language: z.enum(LANGS),
  profile: ChatProfile,
  messages: z.array(ChatMessage).min(1).max(14),
}).refine((b) => b.messages[b.messages.length - 1]?.role === 'user', { message: 'last message must be from the user' });
export type ChatBody = z.infer<typeof ChatBody>;

export const MAX_QUESTIONS = 4;

// What the model must return. Flat on purpose: simpler for the provider's JSON schema.
export const ChatModelOutput = z.object({
  type: z.enum(['question', 'guidance']),
  category: z.enum(SYMPTOM_CATEGORIES),
  message: z.string(),
  options: z.array(z.string()),
  urgency: z.enum(['emergency', 'doctor_now', 'doctor_soon', 'home_watch']),
  possible_causes: z.array(z.string()),
  doctor: z.enum(DOCTORS),
  watch_for: z.array(z.string()),
  ask_doctor: z.array(z.string()),
});
export type ChatModelOutput = z.infer<typeof ChatModelOutput>;

export type ChatResponse =
  | { kind: 'redflag'; redFlag: RedFlag }
  | { kind: 'question'; message: string; options: string[]; mode: 'ai' | 'demo' }
  | {
    kind: 'guidance'; mode: 'ai' | 'demo';
    /** true when the model could not be used; the client shows fixed, translated "please see a doctor" text. */
    fallback: boolean;
    category: (typeof SYMPTOM_CATEGORIES)[number];
    urgency: Urgency;
    doctor: DoctorType;
    message: string;
    possible_causes: string[];
    watch_for: string[];
    ask_doctor: string[];
    medicine: GeneralMedicine | null;
    /** Only with fallback: a log-safe failure code (no text from the person or the model), for diagnosis. */
    reason?: string;
  };
