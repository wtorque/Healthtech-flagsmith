// Browser client for the single server endpoint.
import type { ApiErrorCode, ExplainBody, ExplainResponse } from '../../shared/schema';
import type { ChatBody, ChatResponse } from '../../shared/chat';
import type { TranslateBody, TranslateResponse } from '../../shared/translate';

export class ApiError extends Error {
  constructor(public code: ApiErrorCode | 'NETWORK') { super(code); }
}

export async function explainReport(body: ExplainBody, signal: AbortSignal): Promise<ExplainResponse> {
  let res: Response;
  try {
    res = await fetch('/api/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ApiError('NETWORK');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError((data?.error as ApiErrorCode) || 'EXPLANATION_UNAVAILABLE');
  return data as ExplainResponse;
}

export async function sendChat(body: ChatBody, signal: AbortSignal): Promise<ChatResponse> {
  let res: Response;
  try {
    res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ApiError('NETWORK');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError((data?.error as ApiErrorCode) || 'EXPLANATION_UNAVAILABLE');
  return data as ChatResponse;
}

export async function translateText(body: TranslateBody, signal: AbortSignal): Promise<TranslateResponse> {
  let res: Response;
  try {
    res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ApiError('NETWORK');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError((data?.error as ApiErrorCode) || 'EXPLANATION_UNAVAILABLE');
  return data as TranslateResponse;
}
