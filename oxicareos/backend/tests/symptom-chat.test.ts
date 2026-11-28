// Adapted from MediSamajh tests/chat.test.ts (same company): same safety expectations, local-model transport.
import { describe, expect, it } from 'vitest';
import { finalizeChat, prepareChat, unsafeText, fallbackGuidance, runChatModel, symptomChat } from '../src/lib/symptom/chat';
import { ChatBody } from '../src/lib/symptom/contract';
import type { Profile } from '../src/lib/symptom/safety';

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

describe('symptomChat() flow', () => {
  const never = async () => { throw new Error('the model must not be called'); };

  it('red flags are answered by code and never reach the AI', async () => {
    expect(await symptomChat(body('I have chest pain'), never)).toEqual({ kind: 'redflag', redFlag: { kind: 'emergency', id: 'chest_pain' } });
    const mental = await symptomChat(body('I want to end my life'), never);
    expect(mental.kind === 'redflag' && mental.redFlag.kind).toBe('mental');
    const hindi = await symptomChat({ ...body('सीने में दर्द हो रहा है'), language: 'hi' }, never);
    expect(hindi.kind).toBe('redflag');
  });
  it('a red flag in an EARLIER message still stops the conversation', async () => {
    const out = await symptomChat(body('fever', adult, [{ role: 'user', text: 'my father fainted' }, { role: 'bot', text: 'q' }]), never);
    expect(out.kind).toBe('redflag');
  });
  it('the model never sees phone numbers or names the person typed', async () => {
    let seen = '';
    await symptomChat(body('Name: Ravi Kumar, phone 9876543210, I have fever'), async (_s, payload) => {
      seen = payload;
      return JSON.stringify(question());
    });
    expect(seen).not.toContain('9876543210');
    expect(seen).not.toContain('Ravi Kumar');
  });
  it('a model failure after a question ends with code-only guidance, not a dead end', async () => {
    const out = await symptomChat(body('1 to 3 days', adult, [{ role: 'user', text: 'I have fever' }, { role: 'bot', text: 'q' }]), async () => 'not json');
    expect(out.kind === 'guidance' && out.fallback).toBe(true);
  });
  it('a model failure on the first message is reported, not guessed', async () => {
    await expect(symptomChat(body('I have fever'), async () => 'not json')).rejects.toThrow('AI_UNAVAILABLE');
  });
  it('fallback guidance has no AI wording and respects the urgency floor', () => {
    const f = fallbackGuidance(body('x', { ...adult, ageGroup: 'infant' }));
    expect(f.kind === 'guidance' && f.fallback).toBe(true);
    expect(f.kind === 'guidance' && f.urgency).toBe('doctor_now');
    expect(f.kind === 'guidance' && f.medicine).toBeNull();
  });
  it('fallback never gives a medicine note when the profile or words do not allow it', () => {
    for (const b of [body('I have fever', { ...adult, ageGroup: 'child' }), body('fever and stomach pain'), body('I have fever', { ...adult, conditions: ['ulcer'] })]) {
      const f = fallbackGuidance(b);
      expect(f.kind === 'guidance' && f.medicine).toBeNull();
    }
  });
});

describe('review fixes', () => {
  it('a wrong model category cannot lower the floor set by the person\'s own words', () => {
    const out = finalizeChat(body('I have fever', { ...adult, pregnant: true }), guidance({ category: 'other', urgency: 'home_watch' }));
    expect(out.kind === 'guidance' && out.urgency).toBe('doctor_soon');
  });
  it('rejects over-long questions and drops over-long options', () => {
    expect(() => finalizeChat(body('fever'), question({ message: 'x'.repeat(301) }))).toThrow(/^BAD_/);
    expect(() => finalizeChat(body('fever'), question({ options: ['a'.repeat(61), 'b'.repeat(61), 'ok'] }))).toThrow(/^BAD_QUESTION_OPTIONS/);
  });
  it('one caller gets one model call at a time', async () => {
    let release!: () => void;
    const slow = () => new Promise<string>((r) => { release = () => r(JSON.stringify(question())); });
    const first = symptomChat(body('I have fever'), slow, { key: '1.2.3.4' });
    await expect(symptomChat(body('I have fever'), slow, { key: '1.2.3.4' })).rejects.toThrow('BUSY');
    release();
    expect((await first).kind).toBe('question');
  });
});

describe('runChatModel', () => {
  it('a repeated question is rejected and the retry gives guidance', async () => {
    const history: ChatBody['messages'] = [{ role: 'user', text: 'fever' }, { role: 'bot', text: 'How many days?' }];
    const out = await runChatModel(body('2 days', adult, history), async (_s, payload) =>
      JSON.stringify(JSON.parse(payload).questions_left > 0 ? question({ message: 'How many days?' }) : guidance()));
    expect(out.kind).toBe('guidance');
  });
  it('a rejected follow-up question makes the retry ask for guidance instead of another question', async () => {
    const seen: number[] = [];
    const out = await runChatModel(body('fever', adult, asked(1)), async (_s, payload) => {
      const left = JSON.parse(payload).questions_left as number;
      seen.push(left);
      return JSON.stringify(left > 0 ? question({ message: 'Did you take paracetamol?' }) : guidance());
    });
    expect(out.kind).toBe('guidance');
    expect(seen).toEqual([3, 0]);
  });
  it('does not force guidance on the very first question', async () => {
    const seen: number[] = [];
    await expect(runChatModel(body('fever'), async (_s, payload) => {
      seen.push(JSON.parse(payload).questions_left);
      return JSON.stringify(question({ message: 'Did you take paracetamol?' }));
    })).rejects.toThrow(/^BAD_/);
    expect(seen.every((n) => n === 4)).toBe(true);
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

