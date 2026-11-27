// Medicine detection and interaction checks. Decisions come ONLY from the
// reference files in /data, never from the AI.
import { z } from 'zod';
import type { Interaction, Medicine } from '../../shared/schema';

const Brand = z.union([z.string().min(1), z.object({
  generic: z.string().min(1),
  classes: z.array(z.string()).optional(),
  class: z.string().optional(),
})]);
const Translations = z.object({ hi: z.string().min(1), te: z.string().min(1) });
const Rule = z.object({
  id: z.string().optional(),
  drug1: z.string().optional(), drug2: z.string().optional(),
  medicines: z.tuple([z.string(), z.string()]).optional(),
  pair: z.tuple([z.string(), z.string()]).optional(),
  severity: z.enum(['major', 'moderate']),
  risk: z.string().min(1), default_advice: z.string().min(1),
  risk_translations: Translations.optional(),
}).refine(v => !!((v.drug1 && v.drug2) || v.medicines || v.pair));
const BrandFile = z.object({ brands: z.record(z.string(), Brand) });
const InteractionFile = z.object({
  classes: z.record(z.string(), z.union([z.array(z.string()), z.object({ members: z.array(z.string()) })])),
  interactions: z.array(Rule),
  default_advice_translations: Translations.optional(),
});
export interface Reference {
  brands: z.infer<typeof BrandFile>['brands'];
  classes: z.infer<typeof InteractionFile>['classes'];
  interactions: z.infer<typeof InteractionFile>['interactions'];
  default_advice_translations?: z.infer<typeof Translations>;
}
export type LocalInteraction = Interaction & {
  risk_translations?: z.infer<typeof Translations>;
  advice_translations?: z.infer<typeof Translations>;
};

export function warningText(it: LocalInteraction, lang: 'en' | 'hi' | 'te') {
  return {
    risk: lang === 'en' ? it.risk : it.risk_translations?.[lang] || it.risk,
    advice: lang === 'en' ? it.default_advice : it.advice_translations?.[lang] || it.default_advice,
  };
}

export function parseReference(brands: unknown, interactions: unknown): Reference {
  return { ...BrandFile.parse(brands), ...InteractionFile.parse(interactions) };
}

export async function loadReference(): Promise<Reference> {
  // The references are the only files downloaded here; never upload a document.
  const responses = await Promise.all([
    fetch('/data/brand_map.json', { cache: 'no-store' }),
    fetch('/data/interactions.json', { cache: 'no-store' }),
  ]);
  if (responses.some(r => !r.ok)) throw new Error('REFERENCE_UNAVAILABLE');
  try { return parseReference(await responses[0]!.json(), await responses[1]!.json()); }
  catch { throw new Error('REFERENCE_INVALID'); }
}

// The large brand list built by scripts/build-medicine-index.mjs: a brand (and
// "brand strength") mapped to its active ingredients, including combinations.
export interface MedicineIndex { salts: string[]; brands: Record<string, string> }
const indexKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function parseMedicineIndex(data: unknown): MedicineIndex | null {
  const d = data as { salts?: unknown; brands?: unknown } | null;
  return d && Array.isArray(d.salts) && d.brands && typeof d.brands === 'object' ? d as MedicineIndex : null;
}
export async function loadMedicineIndex(): Promise<MedicineIndex | null> {
  try {
    const res = await fetch('/data/medicine_index.json');
    return res.ok ? parseMedicineIndex(await res.json()) : null;
  } catch { return null; }
}
// "brand strength" is tried first, then "brand". Unknown or ambiguous brands give null.
export function lookupBrand(index: MedicineIndex, name: string, strength?: string): string[] | null {
  const fam = indexKey(name.trim().split(/\s+/)[0] ?? '');
  if (!fam) return null;
  const hit = (strength && index.brands[`${fam} ${strength}`]) || index.brands[fam];
  if (!hit) return null;
  const ingredients = hit.split(',').map(i => index.salts[Number(i)]).filter((s): s is string => !!s);
  return ingredients.length ? ingredients : null;
}
export const referenceEmpty = (r: Reference) => !Object.keys(r.brands).length || !r.interactions.length;
const normalize = (s: string) => s.toLowerCase().replace(/^class[:\s]+/i, '').replace(/[^\p{L}\p{N}]/gu, '');
const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join(' ');

// Exactly one insertion/deletion/substitution or transposition, never fuzzy for
// short names. Ambiguous matches are rejected rather than guessed.
export function oneTypo(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const changed = [...a].map((v, i) => v === b[i] ? -1 : i).filter(i => i >= 0);
    return changed.length === 1 || (changed.length === 2 && changed[1] === changed[0]! + 1 && a[changed[0]!] === b[changed[1]!] && a[changed[1]!] === b[changed[0]!]);
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let i = 0, j = 0, skipped = false;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) { i++; j++; }
    else if (!skipped) { skipped = true; j++; } else return false;
  }
  return true;
}

function dictionary(r: Reference) {
  const entries = new Map<string, { name: string; generic: string }>();
  const add = (name: string, generic: string) => entries.set(words(name), { name, generic });
  for (const [name, brand] of Object.entries(r.brands)) {
    const generic = typeof brand === 'string' ? brand : brand.generic;
    add(name, generic); add(generic, generic);
  }
  for (const members of Object.values(r.classes)) {
    for (const generic of Array.isArray(members) ? members : members.members) add(generic, generic);
  }
  const classNames = new Set(Object.keys(r.classes).map(normalize));
  for (const rule of r.interactions) for (const name of rule.medicines || rule.pair || [rule.drug1!, rule.drug2!]) {
    if (!classNames.has(normalize(name)) && !/^class:/i.test(name)) add(name, name);
  }
  return entries;
}

// A curated brand maps to ONE ingredient. When the big dataset knows the same brand
// and its list contains that ingredient, use the full list (Combiflam = ibuprofen + paracetamol).
function richerGeneric(index: MedicineIndex | null | undefined, name: string, generic: string): string {
  const ingredients = index ? lookupBrand(index, name) : null;
  return ingredients && ingredients.length > 1 && ingredients.some(s => normalize(s) === normalize(generic))
    ? ingredients.join(' + ') : generic;
}
const ingredientsOf = (generic: string) => generic.split('+').map(s => s.trim()).filter(Boolean);

export function detectMedicines(text: string, r: Reference, index?: MedicineIndex | null): Medicine[] {
  const dict = dictionary(r), tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const maxWords = Math.max(1, ...[...dict.keys()].map(k => k.split(' ').length));
  const found = new Map<string, Medicine>();
  for (let i = 0; i < tokens.length; i++) {
    for (let n = Math.min(maxWords, tokens.length - i); n >= 1; n--) {
      const candidate = tokens.slice(i, i + n).join(' ');
      const exact = dict.get(candidate);
      const matches = exact ? [exact] : [...dict.entries()].filter(([key]) => key.split(' ').length === n && oneTypo(normalize(candidate), normalize(key))).map(([, v]) => v);
      const generics = new Set(matches.map(m => normalize(m.generic)));
      if (matches.length && generics.size === 1) {
        const match = matches[0]!;
        const generic = richerGeneric(index, match.name, match.generic);
        found.set(normalize(generic), { name: match.name, generic });
        i += n - 1; break;
      }
    }
  }
  // Preserve explicit prescription names when references are not supplied.
  // Empty generic means unmatched, never a guessed brand/generic mapping.
  // The big dataset is used ONLY for names written as a prescription line (Tab./Cap./Syp./Inj.),
  // never for any word in the text: some brand names are ordinary words ("The", "Daily").
  for (const m of text.matchAll(/(?:^|\n)\s*(?:\d+[.)]\s*)?(?:tab(?:let)?|cap(?:sule)?|syp|inj)\.?\s+([A-Za-z][A-Za-z -]*?)(?=\s+\d|\n|$)(?:\s+(\d+(?:\.\d+)?))?/gi)) {
    const name = m[1]!.trim();
    const match = dict.get(words(name));
    const fuzzy = [...dict.values()].filter(v => oneTypo(normalize(v.name), normalize(name)));
    if (match || fuzzy.length) continue;
    const ingredients = index ? lookupBrand(index, name, m[2]) : null;
    if (ingredients) {
      const generic = ingredients.join(' + ');
      if (!found.has(normalize(generic))) found.set(normalize(generic), { name, generic });
      continue;
    }
    if (![...found.values()].some(v => normalize(v.name) === normalize(name))) found.set(`unknown:${normalize(name)}`, { name, generic: '' });
  }
  return [...found.values()].slice(0, 30);
}

export function checkInteractions(medicines: Medicine[], r: Reference): LocalInteraction[] {
  const classes = new Map(Object.entries(r.classes).map(([k, v]) => [normalize(k), Array.isArray(v) ? v : v.members]));
  for (const brand of Object.values(r.brands)) if (typeof brand !== 'string') {
    for (const cls of [...(brand.classes || []), ...(brand.class ? [brand.class] : [])]) {
      const key = normalize(cls);
      classes.set(key, [...(classes.get(key) || []), brand.generic]);
    }
  }
  function matches(generic: string, term: string, seen = new Set<string>()): boolean {
    const key = normalize(term);
    if (seen.has(key)) return false;
    if (!classes.has(key)) return normalize(generic) === key;
    seen.add(key);
    return classes.get(key)!.some(member => matches(generic, member, new Set(seen)));
  }
  const result: LocalInteraction[] = [];
  for (let i = 0; i < medicines.length; i++) for (let j = i + 1; j < medicines.length; j++) {
    const a = medicines[i]!, b = medicines[j]!;
    if (!a.generic || !b.generic || normalize(a.generic) === normalize(b.generic)) continue;
    // A combination medicine ("ibuprofen + paracetamol") is checked ingredient by ingredient.
    const ingA = ingredientsOf(a.generic), ingB = ingredientsOf(b.generic);
    r.interactions.forEach((rule, k) => {
      const [x, y] = rule.medicines || rule.pair || [rule.drug1!, rule.drug2!];
      const hit = ingA.some(ga => ingB.some(gb => (matches(ga, x) && matches(gb, y)) || (matches(ga, y) && matches(gb, x))));
      if (hit) {
        result.push({
          id: `${k}-${i}-${j}`, medicines: [a.name, b.name], severity: rule.severity, risk: rule.risk, default_advice: rule.default_advice,
          risk_translations: rule.risk_translations, advice_translations: r.default_advice_translations,
        });
      }
    });
  }
  return result;
}
