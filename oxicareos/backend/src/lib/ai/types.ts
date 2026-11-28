import { z } from 'zod';

/** Types and errors shared by every AssistantClient implementation. */

export interface AssistantMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantReportContext {
  title: string;
  category: string;
  date: string;
  results?: string | null;
  normalRange?: string | null;
  unit?: string | null;
}

export interface AssistantRequest {
  conversationId: string;
  subjectId: string;
  locale: string;
  messages: AssistantMessage[];
  context?: { reports: AssistantReportContext[]; allergies: string[]; chronicConditions: string[] };
}

export const assistantResponseSchema = z.object({
  reply: z.string().min(1).max(8000),
  emergency: z.boolean().optional().default(false),
  disclaimer: z.string().max(1000).optional(),
  suggestConsultation: z.boolean().optional().default(false),
});

export type AssistantResponse = z.infer<typeof assistantResponseSchema>;

export class AssistantError extends Error {
  constructor(
    public code: 'NOT_CONFIGURED' | 'TIMEOUT' | 'UPSTREAM_ERROR' | 'INVALID_RESPONSE',
    message: string,
  ) {
    super(message);
  }
}

export interface AssistantClient {
  readonly configured: boolean;
  send(req: AssistantRequest): Promise<AssistantResponse>;
}
