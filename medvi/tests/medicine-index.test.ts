import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { parseReference, parseMedicineIndex, lookupBrand, detectMedicines, checkInteractions } from '../src/lib/medicine-safety';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const ref = parseReference(read('brand_map.json'), read('interactions.json'));
const index = parseMedicineIndex(JSON.parse(gunzipSync(readFileSync(new URL('../data/medicine_index.json.gz', import.meta.url))).toString()))!;

test('the index loads and covers well over 100,000 brands', () => {
  assert.ok(index);
  assert.ok(Object.keys(index.brands).length > 100_000);
});

test('brand lookup: combinations, strengths, ambiguous and unknown brands', () => {
  assert.deepEqual(lookupBrand(index, 'Augmentin'), ['amoxicillin', 'clavulanic acid']);
  assert.deepEqual(lookupBrand(index, 'Combiflam'), ['ibuprofen', 'paracetamol']);
  assert.deepEqual(lookupBrand(index, 'Pantop', '40'), ['pantoprazole']);
  assert.equal(lookupBrand(index, 'Pantop'), null, 'a brand with different versions is not guessed');
  assert.equal(lookupBrand(index, 'Zzzznotabrand'), null);
  assert.deepEqual(lookupBrand(index, 'Thyronorm'), ['levothyroxine']);
});

test('combination medicines are checked ingredient by ingredient', () => {
  const meds = detectMedicines('Tab. Combiflam 400 mg\nTab. Warf 5 mg', ref, index);
  assert.ok(meds.some(m => m.generic === 'ibuprofen + paracetamol'));
  const warnings = checkInteractions(meds, ref);
  const byKey = warnings.map(w => `${w.medicines.map(s => s.toLowerCase()).sort().join('+')}:${w.severity}`).sort();
  assert.deepEqual(byKey, ['combiflam+warf:major', 'combiflam+warf:moderate']);
});

test('without the index the curated single-ingredient result still works', () => {
  const meds = detectMedicines('Tab. Combiflam 400 mg\nTab. Warf 5 mg', ref);
  assert.equal(checkInteractions(meds, ref).length, 1);
});

test('a brand only in the big dataset is found on a prescription line, with its strength', () => {
  const meds = detectMedicines('1) Tab. Taxim-O 200 mg', ref, index);
  assert.deepEqual(meds.map(m => m.generic), ['cefixime']);
});

test('ordinary words are never read as medicines, even if they are brand names', () => {
  assert.equal(lookupBrand(index, 'The')?.length, 1, 'The is a real brand in the dataset');
  const text = 'LAB REPORT. The patient takes the tablets daily, once in the morning. Pan India lab.';
  assert.deepEqual(detectMedicines(text, ref, index), []);
});

test('unknown prescription names stay unmatched instead of being guessed', () => {
  const meds = detectMedicines('Tab. Zzzznotabrand 10 mg', ref, index);
  assert.deepEqual(meds, [{ name: 'Zzzznotabrand', generic: '' }]);
});

test('the sample prescription still gives exactly the two expected warnings with the index', async () => {
  const { SAMPLE_PRESCRIPTION } = await import('../src/lib/samples');
  const { protectText } = await import('../src/lib/privacy');
  const meds = detectMedicines(protectText(SAMPLE_PRESCRIPTION).maskedText, ref, index);
  const warnings = checkInteractions(meds, ref);
  assert.deepEqual(warnings.map(w => [w.medicines.map(s => s.toLowerCase()).sort().join('+'), w.severity]).sort(),
    [['dolo+warf', 'moderate'], ['ecosprin+warf', 'major']]);
});
