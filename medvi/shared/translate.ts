// Request and response contract for POST /api/translate (doctor-patient interpreter).
// The AI only translates. Whether the numbers survived the translation is checked by code.
import { z } from 'zod';
import { LANGS } from './schema';

export const MAX_TRANSLATE_CHARS = 800;

export const TranslateBody = z.object({
  from: z.enum(LANGS),
  to: z.enum(LANGS),
  text: z.string().trim().min(1).max(MAX_TRANSLATE_CHARS),
}).refine((b) => b.from !== b.to, { message: 'languages must differ' });
export type TranslateBody = z.infer<typeof TranslateBody>;

export interface TranslateResponse {
  translation: string;
  /** false when the numbers in the translation differ from the numbers in the original: show a warning. */
  numbersOk: boolean;
  mode: 'ai' | 'demo';
}

const DIGIT_SETS = ['०१२३४५६७८९', '౦౧౨౩౪౫౬౭౮౯'];

/** All numbers in a text, written the same way (Hindi and Telugu digits become 0-9, "1,000" becomes 1000). Sorted. */
export function numberTokens(text: string): string[] {
  let t = text;
  for (const set of DIGIT_SETS) t = t.replace(new RegExp(`[${set}]`, 'g'), (d) => String(set.indexOf(d)));
  t = t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  return (t.match(/\d+(?:\.\d+)?/g) ?? []).sort();
}

/** True when both texts contain exactly the same numbers (doses, days, times, amounts). Number WORDS are not checked. */
export function numbersMatch(original: string, translation: string): boolean {
  const a = numberTokens(original);
  const b = numberTokens(translation);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
