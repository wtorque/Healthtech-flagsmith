import {
  AssistantClient,
  AssistantError,
  AssistantRequest,
  AssistantResponse,
  assistantResponseSchema,
} from './types';
import { OllamaAssistantClient } from './ollama-client';

export * from './types';

/**
 * HTTP client for the external OxicareOS AI Health Assistant service.
 *
 * The service is developed separately and its API is NOT yet available. This client
 * implements the contract proposed in docs/ai-assistant-contract.md. Until AI_SERVICE_URL is
 * set, `configured` is false and callers must show a "not configured" state — no reply is
 * ever fabricated.
 *
 * Boundary rules:
 * - Only data the patient consented to (AI_REPORT_CONTEXT) is sent as context.
 * - The patient is referenced by a pseudonymous subject ID, never by name or record number.
 * - The service is told it must not diagnose or prescribe (also enforced on its side).
 */

const SAFETY_POLICY = {
  mustNotDiagnose: true,
  mustNotPrescribeOrDose: true,
  mustRecommendClinicianForDecisions: true,
  mustEscalateEmergencies: true,
};

export class HttpAssistantClient implements AssistantClient {
  private readonly url?: string;
  private readonly key?: string;
  private readonly timeoutMs: number;

  constructor() {
    this.url = process.env.AI_SERVICE_URL?.replace(/\/$/, '') || undefined;
    this.key = process.env.AI_SERVICE_KEY || undefined;
    this.timeoutMs = Number(process.env.AI_SERVICE_TIMEOUT_MS ?? 20000);
  }

  get configured(): boolean {
    return Boolean(this.url && this.key);
  }

  async send(req: AssistantRequest): Promise<AssistantResponse> {
    if (!this.configured) throw new AssistantError('NOT_CONFIGURED', 'AI assistant service is not configured');

    let lastError: AssistantError | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(`${this.url}/v1/chat`, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key}`, 'X-Request-Id': req.conversationId },
          body: JSON.stringify({ ...req, safety: SAFETY_POLICY }),
        });
        if (res.status >= 500) {
          lastError = new AssistantError('UPSTREAM_ERROR', `AI service returned ${res.status}`);
          continue; // retry once on server errors
        }
        if (!res.ok) throw new AssistantError('UPSTREAM_ERROR', `AI service returned ${res.status}`);
        const parsed = assistantResponseSchema.safeParse(await res.json());
        if (!parsed.success) throw new AssistantError('INVALID_RESPONSE', 'AI service response did not match the contract');
        return parsed.data;
      } catch (error) {
        if (error instanceof AssistantError) throw error;
        lastError =
          (error as Error).name === 'AbortError'
            ? new AssistantError('TIMEOUT', 'AI service timed out')
            : new AssistantError('UPSTREAM_ERROR', 'AI service unreachable');
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError ?? new AssistantError('UPSTREAM_ERROR', 'AI service failed');
  }
}

let client: AssistantClient | undefined;
/**
 * AI_PROVIDER=ollama → local open-source model (no data leaves the host).
 * Anything else → the external service client, which stays "not configured" without
 * AI_SERVICE_URL/AI_SERVICE_KEY.
 */
export function getAssistantClient(): AssistantClient {
  if (!client) client = process.env.AI_PROVIDER?.toLowerCase() === 'ollama' ? new OllamaAssistantClient() : new HttpAssistantClient();
  return client;
}
export function setAssistantClient(c: AssistantClient | undefined): void {
  client = c;
}
