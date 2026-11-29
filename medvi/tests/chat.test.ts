import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chat, finalizeChat, prepareChat, unsafeText, fallbackGuidance, runChatModel, publicReason } from '../server/chat';
import { chatDemo } from '../server/chat-demo';
import { ChatBody } from '../shared/chat';
import type { Profile } from '../shared/safety';

const adult: Profile = { ageGroup: 'adult', pregnant: false, conditions: [], conditionsKnown: true };
const body = (text: string, profile: Profile = adult, extra: ChatBody['messages'] = []): ChatBody => ({
  language: 'en', profile, messages: [...extra, { role: 'user', text }],
});
const guidance = (over: Record<string, unknown> = {}) => ({
  type: 'guidance', category: 'fever', message: 'You have had fever for two days.', options: [],
  urgency: 'home_watch', possible_causes: ['Common viral infections can cause fever.'], doctor: 'general',
  watch_for: ['It gets worse'], ask_doctor: ['a', 'b', 'c'], ...over,
});
const question = (over: Record<string, unknown> = {}) => ({
  type: 'question', category: 'fever', message: 'How many days?', options: ['1 day', '2 days', 'More'],
  urgency: 'home_watch', possible_causes: [], doctor: 'general', watch_for: [], ask_doctor: [], ...over,
});
const asked = (n: number): ChatBody['messages'] =>
  Array.from({ length: n }, (_, i) => [{ role: 'user' as const, text: `u${i}` }, { role: 'bot' as const, text: `b${i}` }]).flat();

describe('finalizeChat', () => {
  it('the model cannot lower the urgency floor (baby with fever)', () => {
    const out = finalizeChat(body('baby has fever', { ...adult, ageGroup: 'infant' }), guidance({ urgency: 'home_watch' }));
    expect(out.kind === 'guidance' && out.urgency).toBe('doctor_now');
  });
  it('the model can raise urgency', () => {
    const out = finalizeChat(body('fever'), guidance({ urgency: 'doctor_now' }));
    expect(out.kind === 'guidance' && out.urgency).toBe('doctor_now');
  });
  it('children always get a pediatrician', () => {
    const out = finalizeChat(body('fever', { ...adult, ageGroup: 'child' }), guidance({ doctor: 'general' }));
    expect(out.kind === 'guidance' && out.doctor).toBe('pediatrician');
  });
  it('medicine note is decided by code: plain adult fever gets it', () => {
    const out = finalizeChat(body('I have fever'), guidance());
    expect(out.kind === 'guidance' && out.medicine).toBe('paracetamol');
  });
  it('no medicine note for a child, a condition, pregnancy, or serious urgency', () => {
    for (const p of [{ ...adult, ageGroup: 'child' as const }, { ...adult, conditions: ['kidneyLiver' as const] }, { ...adult, pregnant: true }]) {
      const out = finalizeChat(body('I have fever', p), guidance());
      expect(out.kind === 'guidance' && out.medicine).toBeNull();
    }
    const urgent = finalizeChat(body('I have fever'), guidance({ urgency: 'doctor_now' }));
    expect(urgent.kind === 'guidance' && urgent.medicine).toBeNull();
  });
  it('no medicine note when the model category does not match what the user wrote', () => {
    const out = finalizeChat(body('my stomach hurts'), guidance({ category: 'headache' }));
    expect(out.kind === 'guidance' && out.medicine).toBeNull();
  });
  it('drops a single unsafe line but keeps the rest of the answer', () => {
    const out = finalizeChat(body('fever'), guidance({
      ask_doctor: ['What could be causing this?', 'Is it safe to take a medicine for fever?', 'Can I take paracetamol 500 mg?', 'Do I need tests?'],
      watch_for: ['It gets worse', 'Take an antibiotic'],
      possible_causes: ['Common viral infections', 'This is nothing to worry about'],
    }));
    expect(out.kind).toBe('guidance');
    if (out.kind !== 'guidance') return;
    expect(out.ask_doctor).toEqual(['What could be causing this?', 'Do I need tests?']);
    expect(out.watch_for).toEqual(['It gets worse']);
    expect(out.possible_causes).toEqual(['Common viral infections']);
  });
  it('an unsafe main message is blanked, the rest is kept', () => {
    for (const bad of ['Take paracetamol 500 mg', 'This is safe.', 'You have dengue']) {
      const out = finalizeChat(body('fever'), guidance({ message: bad }));
      expect(out.kind === 'guidance' && out.message).toBe('');
    }
  });
  it('an answer with no usable wording at all is rejected', () => {
    expect(() => finalizeChat(body('fever'), guidance({ message: 'Take paracetamol', possible_causes: ['Try an antibiotic'] }))).toThrow(/^BAD_/);
  });
  it('an unsafe question or unsafe options are rejected', () => {
    expect(() => finalizeChat(body('fever'), question({ message: 'Did you take paracetamol 500 mg?' }))).toThrow(/^BAD_/);
    expect(() => finalizeChat(body('fever'), question({ options: ['Crocin', 'x'] }))).toThrow(/^BAD_/);
  });
  it('allows a question while questions remain, and not after the limit', () => {
    expect(finalizeChat(body('fever'), question()).kind).toBe('question');
    expect(() => finalizeChat(body('fever', adult, asked(4)), question())).toThrow(/^BAD_/);
  });
  it('rejects questions with too few options and malformed output', () => {
    expect(() => finalizeChat(body('fever'), question({ options: ['only one'] }))).toThrow(/^BAD_/);
    expect(() => finalizeChat(body('fever'), { nonsense: true })).toThrow();
    expect(() => finalizeChat(body('fever'), guidance({ urgency: 'whenever' }))).toThrow();
    expect(() => finalizeChat(body('fever'), guidance({ possible_causes: [], message: '' }))).toThrow(/^BAD_/);
  });
});

describe('unsafeText', () => {
  it('flags doses and drug names but not ordinary words', () => {
    expect(unsafeText('500 mg')).toBe(true);
    expect(unsafeText('Crocin')).toBe(true);
    expect(unsafeText('Drink plenty of water and rest')).toBe(false);
    expect(unsafeText('More than 3 days')).toBe(false);
    expect(unsafeText('Doctors often check the blood pressure')).toBe(false);
  });
});

describe('prepareChat', () => {
  it('re-masks personal details the browser may have missed', () => {
    const safe = prepareChat(body('My phone is 9876543210 and I have fever'));
    expect(safe.messages[0]!.text).not.toContain('9876543210');
  });
});

describe('request schema', () => {
  it('requires the last message to be from the user and limits size', () => {
    expect(ChatBody.safeParse({ ...body('x'), messages: [{ role: 'bot', text: 'hi' }] }).success).toBe(false);
    expect(ChatBody.safeParse(body('x'.repeat(601))).success).toBe(false);
    expect(ChatBody.safeParse({ ...body('x'), profile: { ageGroup: 'adult', pregnant: false, conditions: ['nope'], conditionsKnown: true } }).success).toBe(false);
    expect(ChatBody.safeParse(body('fever')).success).toBe(true);
  });
});

describe('chat() flow', () => {
  beforeEach(() => { process.env.LLM_PROVIDER = 'mock'; });
  afterEach(() => { delete process.env.LLM_PROVIDER; });

  it('red flags are answered by code and never reach the AI', async () => {
    delete process.env.GEMINI_API_KEY; process.env.LLM_PROVIDER = 'none-at-all';
    const out = await chat(body('I have chest pain'));
    expect(out).toEqual({ kind: 'redflag', redFlag: { kind: 'emergency', id: 'chest_pain' } });
    const mental = await chat(body('I want to end my life'));
    expect(mental.kind === 'redflag' && mental.redFlag.kind).toBe('mental');
  });
  it('a red flag in an EARLIER message still stops the conversation', async () => {
    const out = await chat(body('fever', adult, [{ role: 'user', text: 'my father fainted' }, { role: 'bot', text: 'q' }]));
    expect(out.kind).toBe('redflag');
  });
  it('demo mode asks one question, then gives guidance, in every language', async () => {
    for (const language of ['en', 'hi', 'te'] as const) {
      const q = await chat({ ...body('I have fever'), language });
      expect(q.kind).toBe('question');
      const g = await chat({ language, profile: adult, messages: [{ role: 'user', text: 'I have fever' }, { role: 'bot', text: 'q' }, { role: 'user', text: '1 to 3 days' }] });
      expect(g.kind).toBe('guidance');
      expect(g.kind === 'guidance' && g.mode).toBe('demo');
    }
  });
  it('demo output passes the same safety checks', () => {
    for (const language of ['en', 'hi', 'te'] as const) {
      const b = { ...body('I have fever'), language };
      finalizeChat(b, chatDemo(b), 'demo');
      const b2 = { ...b, messages: [...b.messages, { role: 'bot' as const, text: 'q' }, { role: 'user' as const, text: 'x' }] };
      finalizeChat(b2, chatDemo(b2), 'demo');
    }
  });
  it('fallback guidance has no AI wording and respects the urgency floor', () => {
    const f = fallbackGuidance(body('x', { ...adult, ageGroup: 'infant' }));
    expect(f.kind === 'guidance' && f.fallback).toBe(true);
    expect(f.kind === 'guidance' && f.urgency).toBe('doctor_now');
    expect(f.kind === 'guidance' && f.medicine).toBeNull();
  });
  it('fallback for a plain adult fever still gives the code-gated medicine note and nothing from the AI', () => {
    const f = fallbackGuidance(body('I have fever'));
    expect(f.kind === 'guidance' && f.medicine).toBe('paracetamol');
    expect(f.kind === 'guidance' && f.urgency).toBe('doctor_soon');
    expect(f.kind === 'guidance' && f.message).toBe('');
  });
  it('fallback never gives a medicine note when the profile or words do not allow it', () => {
    for (const b of [body('I have fever', { ...adult, ageGroup: 'child' }), body('fever and stomach pain'), body('I have fever', { ...adult, conditions: ['ulcer'] })]) {
      const f = fallbackGuidance(b);
      expect(f.kind === 'guidance' && f.medicine).toBeNull();
    }
  });
});

describe('direct chat with unknown age', () => {
  const unknown: Profile = { ageGroup: 'unknown', pregnant: false, conditions: [], conditionsKnown: true };
  it('request is accepted but no medicine note is ever shown', () => {
    expect(ChatBody.safeParse(body('I have fever', unknown)).success).toBe(true);
    const out = finalizeChat(body('I have fever', unknown), guidance());
    expect(out.kind === 'guidance' && out.medicine).toBeNull();
  });
});

describe('runChatModel', () => {
  const signal = new AbortController().signal;
  it('a rejected follow-up question makes the retry ask for guidance instead of another question', async () => {
    const seen: number[] = [];
    const out = await runChatModel(body('fever', adult, asked(1)), ['m1'], async (_model, payload) => {
      const left = JSON.parse(payload).questions_left as number;
      seen.push(left);
      return JSON.stringify(left > 0 ? question({ message: 'Did you take paracetamol?' }) : guidance());
    }, signal, 1);
    expect(out.kind).toBe('guidance');
    expect(seen).toEqual([3, 0]);
  });
  it('does not force guidance on the very first question', async () => {
    const seen: number[] = [];
    await expect(runChatModel(body('fever'), ['m1'], async (_m, payload) => {
      seen.push(JSON.parse(payload).questions_left);
      return JSON.stringify(question({ message: 'Did you take paracetamol?' }));
    }, signal, 1)).rejects.toThrow('EXPLANATION_UNAVAILABLE');
    expect(seen.every((n) => n === 4)).toBe(true);
  });
});

describe('publicReason', () => {
  it('never passes provider text on to the browser', () => {
    const r = publicReason('gemini-3.5-flash: provider HTTP 429: {"error":{"message":"You exceeded your current quota"}} | gemini-3.1-flash-lite: AbortError');
    expect(r).toBe('rate_limited,timeout');
    expect(publicReason('something odd with secret-looking text sk-123')).toBe('unavailable');
    expect(publicReason('')).toBeUndefined();
    expect(publicReason(undefined)).toBeUndefined();
  });
});
