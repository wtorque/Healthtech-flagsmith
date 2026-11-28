import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chat, finalizeChat, prepareChat, unsafeText, fallbackGuidance } from '../server/chat';
import { chatDemo } from '../server/chat-demo';
import { ChatBody } from '../shared/chat';
import type { Profile } from '../shared/safety';

const adult: Profile = { ageGroup: 'adult', pregnant: false, conditions: [] };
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
  it('rejects medicine names, doses and false comfort in any field', () => {
    for (const bad of ['Take paracetamol 500 mg', 'This is safe.', 'There is nothing to worry about', 'You have dengue', 'Try an antibiotic']) {
      expect(() => finalizeChat(body('fever'), guidance({ message: bad }))).toThrow('BAD_CONTENT');
      expect(() => finalizeChat(body('fever'), guidance({ watch_for: [bad] }))).toThrow('BAD_CONTENT');
      expect(() => finalizeChat(body('fever'), question({ options: [bad, 'x'] }))).toThrow('BAD_CONTENT');
    }
  });
  it('allows a question while questions remain, and not after the limit', () => {
    expect(finalizeChat(body('fever'), question()).kind).toBe('question');
    expect(() => finalizeChat(body('fever', adult, asked(4)), question())).toThrow('BAD_FLOW');
  });
  it('rejects questions with too few options and malformed output', () => {
    expect(() => finalizeChat(body('fever'), question({ options: ['only one'] }))).toThrow('BAD_FLOW');
    expect(() => finalizeChat(body('fever'), { nonsense: true })).toThrow();
    expect(() => finalizeChat(body('fever'), guidance({ urgency: 'whenever' }))).toThrow();
    expect(() => finalizeChat(body('fever'), guidance({ possible_causes: [] }))).toThrow('BAD_FLOW');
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
    expect(ChatBody.safeParse({ ...body('x'), profile: { ageGroup: 'adult', pregnant: false, conditions: ['nope'] } }).success).toBe(false);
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
});

describe('direct chat with unknown age', () => {
  const unknown: Profile = { ageGroup: 'unknown', pregnant: false, conditions: [] };
  it('request is accepted but no medicine note is ever shown', () => {
    expect(ChatBody.safeParse(body('I have fever', unknown)).success).toBe(true);
    const out = finalizeChat(body('I have fever', unknown), guidance());
    expect(out.kind === 'guidance' && out.medicine).toBeNull();
  });
});
