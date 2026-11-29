import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { protectText, isValidAadhaar } from '../src/lib/privacy';
import { parseReference, detectMedicines, checkInteractions, oneTypo, warningText } from '../src/lib/medicine-safety';
import { SAMPLE_REPORT, SAMPLE_PRESCRIPTION } from '../src/lib/samples';

const readJson = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8'));

test('lab sample hides personal data while preserving all ten results', () => {
  const p = protectText(SAMPLE_REPORT);
  for (const value of ['Ramesh Kumar Reddy', '9876543210', 'ramesh.reddy@example.com', '2345 6789 0124', 'Hyderabad', '500001']) assert.ok(!p.maskedText.includes(value));
  for (const tag of ['[NAME]', '[PHONE]', '[EMAIL]', '[AADHAAR]', '[ADDRESS]']) assert.ok(p.maskedText.includes(tag));
  assert.equal(p.count, 5);
  assert.ok(p.maskedText.includes('9.1 g/dL'));
  assert.ok(p.maskedText.includes('Vitamin B12: 180'));
  assert.equal(protectText(p.maskedText).maskedText, p.maskedText);
  assert.ok(p.maskedText.includes('(13.0-17.0)'));
  assert.ok(!protectText('Patient Name Example Person\nPhone: +91 98765 43210').maskedText.includes('Example Person'));
});

test('redacts checksum-invalid identifiers and common personal formats', () => {
  assert.equal(isValidAadhaar('2345 6789 0124'), true);
  assert.equal(isValidAadhaar('2345 6789 0125'), false);
  const p = protectText('Mr. Fiction Person\nS/o Example Parent\n+91 98765 43210\n123456789012\nABCDE1234F\nDOB: 01/02/1964\nPIN: 500001');
  for (const s of ['Fiction Person', 'Example Parent', '98765', '123456789012', 'ABCDE1234F', '01/02/1964', '500001']) assert.ok(!p.maskedText.includes(s), s);
});

// Test-only mappings and severities supplied by a synthetic fixture, not
// clinical reference data. Separate tests below cover the starter list.
const fixture = parseReference({
  brands: { Ecosprin: 'generic_a', Warf: 'generic_b', Dolo: 'generic_c', Glycomet: 'generic_d', Pantop: 'generic_e' },
}, {
  classes: { fixture_class: ['generic_b'] },
  interactions: [
    { drug1: 'generic_a', drug2: 'class:fixture_class', severity: 'major', risk: 'Fixture risk A', default_advice: 'Fixture advice A' },
    { drug1: 'generic_b', drug2: 'generic_c', severity: 'moderate', risk: 'Fixture risk B', default_advice: 'Fixture advice B' },
  ],
});

test('prescription pairs use only supplied rules, classes and severities', () => {
  const meds = detectMedicines(protectText(SAMPLE_PRESCRIPTION).maskedText, fixture);
  assert.equal(meds.length, 5);
  const result = checkInteractions(meds, fixture);
  assert.equal(result.length, 2);
  assert.ok(result.some(r => r.medicines.includes('Ecosprin') && r.medicines.includes('Warf') && r.severity === 'major'));
  assert.ok(result.some(r => r.medicines.includes('Warf') && r.medicines.includes('Dolo') && r.severity === 'moderate'));
  assert.deepEqual(checkInteractions([...meds].reverse(), fixture).map(r => r.severity).sort(), ['major', 'moderate']);
});

test('fuzzy lookup permits one typo only on long words and rejects ambiguity', () => {
  assert.ok(oneTypo('ecosprin', 'ecosprln'));
  assert.ok(oneTypo('ecosprin', 'ecospirn'));
  assert.equal(oneTypo('warf', 'war'), false);
  assert.equal(oneTypo('ecosprin', 'acosporn'), false);
  assert.ok(detectMedicines('Tab. Ecosprln 75 mg', fixture).some(m => m.generic === 'generic_a'));
  assert.equal(detectMedicines('Tab. War 5 mg', fixture)[0]?.generic, '');
});

test('empty and invalid references never produce a fabricated warning', () => {
  const empty = parseReference({ brands: {} }, { classes: {}, interactions: [] });
  const meds = detectMedicines(SAMPLE_PRESCRIPTION, empty);
  assert.equal(meds.length, 5);
  assert.ok(meds.every(m => m.generic === ''));
  assert.deepEqual(checkInteractions(meds, empty), []);
  assert.throws(() => parseReference({ brands: {} }, { classes: {}, interactions: [{ severity: 'safe' }] }));
});

test('six-digit lab values and ranges are preserved; only labeled PINs are hidden', () => {
  const text = 'Platelets: 250000 (150000-450000)\nWBC: 11800 (4000-11000)\nPIN: 500001\nPincode 500002\nPIN code: 500003';
  const p = protectText(text);
  assert.ok(p.maskedText.includes('250000 (150000-450000)'));
  assert.ok(p.maskedText.includes('11800 (4000-11000)'));
  for (const pin of ['500001', '500002', '500003']) assert.ok(!p.maskedText.includes(pin));
  assert.equal(p.count, 3);
});

test('colonless Patient Name is hidden without treating table headers as personal names', () => {
  const p = protectText('Test Name Haemoglobin\nMedicine Name Ecosprin\nPatient Name Example Person');
  assert.ok(p.maskedText.includes('Test Name Haemoglobin'));
  assert.ok(p.maskedText.includes('Medicine Name Ecosprin'));
  assert.ok(p.maskedText.includes('Patient Name [NAME]'));
  assert.equal(p.count, 1);
});

const realBrands = readJson('brand_map.json');
const realRules = readJson('interactions.json');
const realRef = parseReference(realBrands, realRules);

test('real starter reference gives exactly the two expected prescription warnings', () => {
  assert.equal(Object.keys(realRef.brands).length, 123);
  assert.equal(Object.keys(realRef.classes).length, 6);
  assert.equal(realRef.interactions.length, 31);
  for (const rule of realRef.interactions) assert.equal(rule.default_advice, 'Do not stop or change any medicine on your own. Show this warning to your doctor or pharmacist before taking these together.');
  for (const [brand, generic] of Object.entries(realBrands.brands as Record<string, string>)) {
    const meds = detectMedicines(`Tab. ${brand.toUpperCase()} 40 mg`, realRef);
    assert.ok(meds.some(m => m.generic === generic), brand);
  }
  const meds = detectMedicines(protectText(SAMPLE_PRESCRIPTION).maskedText, realRef);
  assert.equal(meds.length, 5);
  const warnings = checkInteractions(meds, realRef);
  assert.deepEqual(warnings.map(w => [w.medicines.map(s => s.toLowerCase()).sort().join('+'), w.severity]).sort(), [
    ['dolo+warf', 'moderate'], ['ecosprin+warf', 'major'],
  ]);
  const lab = protectText(SAMPLE_REPORT).maskedText;
  assert.deepEqual(detectMedicines(lab, realRef), []);
  for (const line of SAMPLE_REPORT.split('\n').filter(line => /^(Haemoglobin|Total WBC|Platelets|RBC|MCV|Fasting|HbA1c|Serum|Total Cholesterol|Vitamin)/.test(line))) assert.ok(lab.includes(line), line);
});

test('every rule has fixed local-language risk and shared advice; severities never change', () => {
  for (const rule of realRules.interactions) {
    assert.match(rule.risk_translations.hi, /[ऀ-ॿ]/);
    assert.match(rule.risk_translations.te, /[ఀ-౿]/);
    const it = {
      id: 'test', medicines: ['a', 'b'] as [string, string], severity: rule.severity,
      risk: rule.risk, default_advice: rule.default_advice,
      risk_translations: rule.risk_translations, advice_translations: realRules.default_advice_translations,
    };
    assert.equal(warningText(it, 'en').risk, rule.risk);
    assert.equal(warningText(it, 'en').advice, rule.default_advice);
    for (const lang of ['hi', 'te'] as const) {
      assert.equal(warningText(it, lang).risk, rule.risk_translations[lang]);
      assert.equal(warningText(it, lang).advice, realRules.default_advice_translations[lang]);
    }
  }
});

test('class-based rules: a four-medicine prescription gives exactly four warnings', () => {
  const meds = detectMedicines('Tab. Warf 5 mg, Tab. Clopitab 75 mg, Tab. Zerodol 100 mg, Tab. Daxid 50 mg', realRef);
  assert.equal(meds.length, 4);
  const warnings = checkInteractions(meds, realRef);
  assert.deepEqual(warnings.map(w => [w.medicines.slice().sort().join('+'), w.severity]).sort(), [
    ['clopitab+warf', 'major'], ['clopitab+zerodol', 'moderate'],
    ['daxid+zerodol', 'moderate'], ['warf+zerodol', 'major'],
  ]);
});

test('ordinary report and instruction words are not mistaken for medicines', () => {
  const text = 'Patient name age male phone email address LAB REPORT Test Name Normal below high low blood platelet count tablet tablets capsule daily once twice doctor medicine';
  assert.deepEqual(detectMedicines(text, realRef), []);
  assert.equal(realBrands.brands.rablet, undefined);
});

test('every class member pair of every rule keeps the file-based severity', () => {
  for (const rule of realRef.interactions) {
    const resolve = (term: string) => {
      const cls = realRef.classes[term];
      return cls ? (Array.isArray(cls) ? cls : cls.members) : [term];
    };
    for (const a of resolve(rule.drug1!)) for (const b of resolve(rule.drug2!)) {
      const warnings = checkInteractions([{ name: a, generic: a }, { name: b, generic: b }], realRef);
      assert.ok(warnings.some(w => w.risk === rule.risk && w.severity === rule.severity), `${a}+${b}`);
    }
  }
});
