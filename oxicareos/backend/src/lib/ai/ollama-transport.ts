import { AssistantError } from './types';

/**
 * The one place OxicareOS talks to Ollama. Shared by the patient AI assistant and the public
 * symptom check, so both get the same transport rules:
 *
 * - Loopback only. A remote OLLAMA_URL is refused unless AI_ALLOW_REMOTE_OLLAMA=true AND it is
 *   https, because health text would leave this machine.
 * - One deadline covers the request AND reading the body; the body size is capped.
 * - Errors are mapped to AssistantError codes; upstream text never reaches the caller.
 */

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 60000;

export function ollamaTimeoutMs(): number {
  const n = Number(process.env.OLLAMA_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS;
}

export function ollamaModel(): string {
  return process.env.AI_MODEL || 'qwen3.5:4b';
}

export function isLoopback(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '::1' || host === '[::1]' || host.startsWith('127.');
  } catch {
    return false;
  }
}

/** The base URL to use, or '' when policy refuses it. Read per call so tests and reloads see changes. */
export function resolveOllamaUrl(): string {
  const url = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  if (isLoopback(url)) return url;
  if (process.env.AI_ALLOW_REMOTE_OLLAMA === 'true' && url.startsWith('https://')) return url;
  return '';
}

export function ollamaEnabled(): boolean {
  return process.env.AI_PROVIDER?.toLowerCase() === 'ollama';
}

/**
 * POSTs a complete /api/chat body and returns `message.content` (a string; JSON when the body
 * sets `format`). Throws AssistantError on any failure.
 */
export async function ollamaChat(body: Record<string, unknown>, timeoutMs = ollamaTimeoutMs(), signal?: AbortSignal): Promise<string> {
  const url = resolveOllamaUrl();
  if (!url) {
    console.warn('[AI] OLLAMA_URL is not loopback; refusing it (set AI_ALLOW_REMOTE_OLLAMA=true and use https).');
    throw new AssistantError('UPSTREAM_ERROR', 'Ollama URL rejected by policy');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    let res: Response;
    try {
      res = await fetch(`${url}/api/chat`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (error) {
      throw (error as Error).name === 'AbortError'
        ? new AssistantError('TIMEOUT', 'Local model timed out')
        : new AssistantError('UPSTREAM_ERROR', 'Ollama is not reachable');
    }
    if (!res.ok) throw new AssistantError('UPSTREAM_ERROR', `Ollama returned ${res.status}`);

    let raw: string;
    try {
      raw = await res.text();
    } catch (error) {
      throw (error as Error).name === 'AbortError'
        ? new AssistantError('TIMEOUT', 'Local model timed out')
        : new AssistantError('UPSTREAM_ERROR', 'Ollama response was interrupted');
    }
    if (raw.length > MAX_BODY_BYTES) throw new AssistantError('INVALID_RESPONSE', 'Local model response too large');

    try {
      const content = (JSON.parse(raw) as { message?: { content?: unknown } }).message?.content;
      if (typeof content !== 'string') throw new Error('no content');
      return content;
    } catch {
      throw new AssistantError('INVALID_RESPONSE', 'Local model response did not match the contract');
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
