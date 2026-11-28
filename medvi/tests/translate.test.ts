import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { finalizeTranslation, translate, translateSystemPrompt } from '../server/translate';
import { TranslateBody, numberTokens, numbersMatch } from '../shared/translate';

describe('numbers survive translation', () => {
  it('reads numbers in any of the three scripts the same way', () => {
    expect(numberTokens('५०० mg दिन में २ बार')).toEqual(['2', '500']);
    expect(numberTokens('రోజుకు ౩ సార్లు, ౫ రోజులు')).toEqual(['3', '5']);
    expect(numberTokens('Rs 1,000 and 2.5 mg')).toEqual(['1000', '2.5']);
  });
  it('matches the same numbers in different order and script', () => {
    expect(numbersMatch('Take 500 mg twice a day for 5 days', 'दिन में 2 बार, ५ दिन तक 500 mg')).toBe(false); // "twice" is a word: 2 appears only in the translation
    expect(numbersMatch('500 mg for 5 days', '५ दिन के लिए ५०० mg')).toBe(true);
    expect(numbersMatch('no numbers here', 'यहाँ कोई संख्या नहीं')).toBe(true);
  });
  it('catches a changed dose', () => {
    expect(numbersMatch('Take 500 mg', '50 mg लें')).toBe(false);
    expect(numbersMatch('for 5 days', 'for 15 days')).toBe(false);
    expect(numbersMatch('for 5 days', 'for days')).toBe(false);
  });
});

describe('finalizeTranslation', () => {
  it('accepts a plain translation and reports number mismatches', () => {
    expect(finalizeTranslation('I have pain for 3 days', { translation: '  मुझे 3 दिन से दर्द है ' })).toEqual({ translation: 'मुझे 3 दिन से दर्द है', numbersOk: true, mode: 'ai' });
    expect(finalizeTranslation('for 3 days', { translation: '5 दिन' }).numbersOk).toBe(false);
  });
  it('rejects empty or runaway answers', () => {
    expect(() => finalizeTranslation('hello', { translation: '   ' })).toThrow('BAD_EMPTY');
    expect(() => finalizeTranslation('hi', { translation: 'x'.repeat(500) })).toThrow('BAD_LENGTH');
    expect(() => finalizeTranslation('hi', { nope: 1 })).toThrow();
  });
});

describe('request schema', () => {
  it('needs two different languages and a bounded text', () => {
    expect(TranslateBody.safeParse({ from: 'hi', to: 'en', text: 'दर्द है' }).success).toBe(true);
    expect(TranslateBody.safeParse({ from: 'en', to: 'en', text: 'x' }).success).toBe(false);
    expect(TranslateBody.safeParse({ from: 'en', to: 'xx', text: 'x' }).success).toBe(false);
    expect(TranslateBody.safeParse({ from: 'en', to: 'hi', text: '' }).success).toBe(false);
    expect(TranslateBody.safeParse({ from: 'en', to: 'hi', text: 'x'.repeat(801) }).success).toBe(false);
  });
  it('the prompt names the languages and forbids answering', () => {
    const p = translateSystemPrompt('te', 'en');
    expect(p).toContain('Telugu'); expect(p).toContain('English'); expect(p).toMatch(/Do NOT answer/);
  });
});

describe('translate() in demo mode', () => {
  beforeEach(() => { process.env.LLM_PROVIDER = 'mock'; });
  afterEach(() => { delete process.env.LLM_PROVIDER; });
  it('is marked as demo and masks personal details before anything else', async () => {
    const out = await translate({ from: 'en', to: 'hi', text: 'My phone is 9876543210 and I have pain' });
    expect(out.mode).toBe('demo');
    expect(out.translation).not.toContain('9876543210');
  });
});
