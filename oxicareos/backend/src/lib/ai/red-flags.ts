/**
 * Deterministic emergency screen that runs BEFORE any text is sent to the AI service, and
 * runs even when the AI service is down or not configured. It does not diagnose: it only
 * recognises phrases that warrant immediate in-person care and returns fixed guidance.
 *
 * Numbers are India-first (OxicareOS locale). Make this configurable per facility before
 * deploying elsewhere.
 */
const PATTERNS: { category: string; re: RegExp }[] = [
  { category: 'cardiac', re: /\b(chest (pain|tightness|pressure)|heart attack|pain (spreading|radiating) to (my )?(arm|jaw))\b/i },
  { category: 'breathing', re: /\b(can'?t breathe|cannot breathe|difficulty breathing|struggling to breathe|short(ness)? of breath|choking|lips? (turning )?blue)\b/i },
  { category: 'stroke', re: /\b(stroke|face (is )?droop(ing)?|slurred speech|sudden (weakness|numbness)|can'?t (move|feel) (my )?(arm|leg|face))\b/i },
  { category: 'bleeding', re: /\b(severe|heavy|uncontrolled|won'?t stop) bleeding\b|\bvomit(ing)? blood\b|\bcoughing (up )?blood\b/i },
  { category: 'consciousness', re: /\b(unconscious|passed out|fainted|unresponsive|seizure|fits|convulsion)\b/i },
  { category: 'self_harm', re: /\b(suicid(e|al)|kill myself|end my life|self[- ]?harm|hurt myself|overdose)\b/i },
  { category: 'allergy', re: /\b(anaphyla(xis|ctic)|throat (is )?(closing|swelling)|tongue swelling)\b/i },
  { category: 'poisoning', re: /\b(poison(ed|ing)?|swallowed (bleach|chemicals?|pills))\b/i },
  // Common informal English variants.
  { category: 'cardiac', re: /\b(my )?chest (hurts|is hurting|is paining)\b/i },
  { category: 'breathing', re: /\b(breathless|can'?t breath|cannot breath|unable to breathe?)\b/i },
  { category: 'consciousness', re: /\b(fainting|blacked out|collapsed)\b/i },
  // Hinglish (romanised Hindi).
  { category: 'cardiac', re: /\b(seene|sine|chhati|chati) (me|mein|mai|main) (dard|dabav|jalan)\b/i },
  { category: 'breathing', re: /\bsaa?ns (nahi|nhi|nahin) (aa|le pa) (rahi|raha|rhi|rha)\b|\bsaa?ns lene (me|mein) (dikkat|takleef|taklif|pareshani)\b/i },
  { category: 'consciousness', re: /\b(behosh|behoshi|chakkar aakar gir)\b/i },
  { category: 'self_harm', re: /\b(khudkushi|aatmhatya|atmahatya|marna chahta|marna chahti|jeena nahi chahta|jeena nahi chahti)\b/i },
  { category: 'bleeding', re: /\b(khoon (ki ulti|ruk nahi raha|band nahi ho raha))\b/i },
  // Devanagari (no \b: JS word boundaries are ASCII-only).
  { category: 'cardiac', re: /(सीने|छाती) (में|मे) (दर्द|दबाव)/ },
  { category: 'breathing', re: /सांस (नहीं|नही) (आ|ले पा) (रही|रहा)|सांस लेने (में|मे) (दिक्कत|तकलीफ)/ },
  { category: 'consciousness', re: /बेहोश/ },
  { category: 'self_harm', re: /(आत्महत्या|खुदकुशी|मरना चाहता|मरना चाहती)/ },
];

export interface EmergencyScreen {
  emergency: boolean;
  categories: string[];
  guidance?: string;
}

export const EMERGENCY_GUIDANCE =
  'Your message mentions symptoms that can be a medical emergency. Do not wait for an online reply. ' +
  'Call 112 (national emergency) or 108 (ambulance) now, or go to the nearest emergency department. ' +
  'If you are thinking about harming yourself, call Tele-MANAS on 14416 or 1-800-891-4416 (24×7). ' +
  'If someone is with you, ask them to stay with you.';

export function screenForEmergency(text: string): EmergencyScreen {
  const categories = [...new Set(PATTERNS.filter((p) => p.re.test(text)).map((p) => p.category))];
  return categories.length ? { emergency: true, categories, guidance: EMERGENCY_GUIDANCE } : { emergency: false, categories: [] };
}
