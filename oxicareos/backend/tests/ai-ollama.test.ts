import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistantError, AssistantRequest } from '../src/lib/ai/assistant-client';
import {
  buildOllamaBody,
  enforceOutputPolicy,
  GUARDRAIL_SYSTEM_PROMPT,
  OllamaAssistantClient,
  SAFE_MEDICATION_REPLY,
} from '../src/lib/ai/ollama-client';
import { redactIdentifiers } from '../src/lib/ai/redact';
import { screenForEmergency } from '../src/lib/ai/red-flags';

const request: AssistantRequest = {
  conversationId: '7d9f0c2a-1111-4222-8333-944444444444',
  subjectId: 'sub_0123456789abcdef0123456789abcdef',
  locale: 'en-IN',
  messages: [{ role: 'user', content: 'What does LDL mean?' }],
  context: {
    reports: [{ title: 'Lipid Profile', category: 'BLOOD', date: '2026-11-24', results: 'LDL 138', normalRange: 'LDL <100', unit: 'mg/dL' }],
    allergies: ['Penicillin'],
    chronicConditions: [],
  },
};

function ollamaReply(content: unknown, status = 200) {
  return new Response(JSON.stringify({ message: { role: 'assistant', content } }), { status });
}

afterEach(() => vi.unstubAllGlobals());

describe('Ollama assistant provider', () => {
  it('sends no identifiers, disables thinking and includes the guardrail prompt', () => {
    const body = buildOllamaBody(request, 'qwen3.5:4b');
    const wire = JSON.stringify(body);
    expect(wire).not.toContain(request.subjectId);
    expect(wire).not.toContain(request.conversationId);
    expect(body.think).toBe(false);
    expect(body.stream).toBe(false);
    expect(body.messages[0]).toEqual({ role: 'system', content: GUARDRAIL_SYSTEM_PROMPT });
    expect(GUARDRAIL_SYSTEM_PROMPT).toMatch(/Never diagnose/);
    expect(GUARDRAIL_SYSTEM_PROMPT).toMatch(/Never prescribe/);
    expect(GUARDRAIL_SYSTEM_PROMPT).toMatch(/doctor/);
    expect(body.messages[1]).toMatchObject({ role: 'user' }); // report data never has the system role
    expect(body.messages[1].content).toContain('LDL 138');
    expect(body.messages.filter((m) => m.role === 'system')).toHaveLength(1);
  });

  it('tells the model it has no report data when the patient did not consent', () => {
    const body = buildOllamaBody({ ...request, context: undefined }, 'm');
    expect(body.messages[1].content).toMatch(/NOT shared report data/);
    expect(JSON.stringify(body)).not.toContain('LDL 138');
  });

  it('keeps at most the last 20 turns', () => {
    const messages = Array.from({ length: 30 }, (_, i) => ({ role: 'user' as const, content: `m${i}` }));
    const body = buildOllamaBody({ ...request, messages }, 'm');
    expect(body.messages).toHaveLength(23);
    expect(body.messages[3].content).toBe('m10');
  });

  it('parses a valid structured reply', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ollamaReply(JSON.stringify({ reply: ' LDL is… ', emergency: false, suggestConsultation: true }))));
    const res = await new OllamaAssistantClient().send(request);
    expect(res).toMatchObject({ reply: 'LDL is…', emergency: false, suggestConsultation: true });
  });

  it('maps malformed output to INVALID_RESPONSE', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ollamaReply('not json')));
    await expect(new OllamaAssistantClient().send(request)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('maps an unreachable server to UPSTREAM_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const err = await new OllamaAssistantClient().send(request).catch((e) => e);
    expect(err).toBeInstanceOf(AssistantError);
    expect(err.code).toBe('UPSTREAM_ERROR');
  });

  it('maps an abort to TIMEOUT', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
    await expect(new OllamaAssistantClient().send(request)).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});

describe('AI output policy', () => {
  const base = { reply: '', emergency: false, suggestConsultation: false };
  it('replaces replies that contain doses', () => {
    for (const reply of ['Take atorvastatin 10 mg at night.', 'Have 2 tablets now.', 'Use it twice a day.']) {
      expect(enforceOutputPolicy({ ...base, reply }, false).reply).toBe(SAFE_MEDICATION_REPLY);
    }
  });
  it('keeps explanations that use lab units', () => {
    const reply = 'Your LDL is 138 mg/dL; the goal is under 100 mg per decilitre. Haemoglobin 13.5 g/dL is normal. Retest once a year.';
    expect(enforceOutputPolicy({ ...base, reply }, false).reply).toBe(reply);
  });
  it('forces a consultation suggestion when report context was sent', () => {
    expect(enforceOutputPolicy({ ...base, reply: 'LDL means…' }, true).suggestConsultation).toBe(true);
  });
});

describe('identifier redaction', () => {
  it('removes known and pattern identifiers but keeps lab values', () => {
    const text = 'Name: Priya Sharma, UHID: HOS-2024-0001, Ph: +91 98765 43210, priya@x.in. LDL 138 42 160 100 mg/dL';
    const out = redactIdentifiers(text, { names: ['Priya', 'Sharma'], values: ['HOS-2024-0001'] });
    expect(out).not.toMatch(/Priya|Sharma|HOS-2024|98765|priya@/i);
    expect(out).toContain('LDL 138 42 160 100 mg/dL');
  });
});

describe('emergency screen variants', () => {
  it.each(['my chest hurts', 'I feel breathless', 'seene mein dard ho raha hai', 'saans nahi aa rahi', 'सीने में दर्द है', 'aatmhatya ke vichar'])(
    'flags %s',
    (text) => expect(screenForEmergency(text).emergency).toBe(true),
  );
  it('does not flag ordinary questions', () => {
    expect(screenForEmergency('What does my cholesterol report mean?').emergency).toBe(false);
  });
});

describe('Ollama transport hardening', () => {
  afterEach(() => {
    delete process.env.OLLAMA_URL;
    delete process.env.OLLAMA_TIMEOUT_MS;
  });
  it('refuses a non-loopback OLLAMA_URL without opt-in', async () => {
    process.env.OLLAMA_URL = 'http://10.0.0.5:11434';
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await expect(new OllamaAssistantClient().send(request)).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('ignores a non-numeric timeout instead of timing out instantly', async () => {
    process.env.OLLAMA_TIMEOUT_MS = 'abc';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ollamaReply(JSON.stringify({ reply: 'ok', emergency: false, suggestConsultation: false }))));
    await expect(new OllamaAssistantClient().send(request)).resolves.toMatchObject({ reply: 'ok' });
  });
  it('rejects oversized bodies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x'.repeat(70 * 1024))));
    await expect(new OllamaAssistantClient().send(request)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
