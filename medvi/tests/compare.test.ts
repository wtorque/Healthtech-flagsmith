import { test } from 'vitest';
import assert from 'node:assert/strict';
import { parseLabRows, compareReports, summarize, statusOf, gap } from '../src/lib/compare';
import { SAMPLE_REPORT, SAMPLE_REPORT_AFTER, SAMPLE_PRESCRIPTION } from '../src/lib/samples';

test('lab lines are read with value, unit and range; other lines are ignored', () => {
  const rows = parseLabRows(SAMPLE_REPORT);
  assert.equal(rows.length, 10);
  const hb = rows.find(r => r.key === 'hemoglobin')!;
  assert.deepEqual([hb.value, hb.unit, hb.low, hb.high], [9.1, 'g/dL', 13, 17]);
  const hba1c = rows.find(r => r.key === 'hba1c')!;
  assert.deepEqual([hba1c.low, hba1c.high], [null, 5.7]);
  // Age, phone, Aadhaar and address have no reference range.
  assert.ok(!rows.some(r => /age|phone|aadhaar|address/i.test(r.name)));
});

test('prescription doses are never mistaken for lab results', () => {
  assert.deepEqual(parseLabRows(SAMPLE_PRESCRIPTION), []);
  assert.deepEqual(parseLabRows('Tab. Warf 5 mg 0-0-1\nCap. Omez 20 mg 1-0-0'), []);
});

test('OCR-style lines without colons are read too', () => {
  const rows = parseLabRows('Haemoglobin 9.1 g/dL 13.0 - 17.0\nFasting Sugar 142 mg/dL 70-100');
  assert.deepEqual(rows.map(r => [r.key, r.value]), [['hemoglobin', 9.1], ['fastingsugar', 142]]);
});

test('status and distance from the normal range', () => {
  const low = { name: 'a', key: 'a', value: 9, unit: '', low: 12, high: 16 };
  assert.equal(statusOf(low), 'low');
  assert.ok(Math.abs(gap(low) - 0.25) < 1e-9);
  assert.equal(statusOf({ ...low, value: 14 }), 'normal');
  assert.equal(gap({ ...low, value: 14 }), 0);
  assert.equal(statusOf({ ...low, low: null, high: null }), null);
});

test('sample pair: improvements, a worsening, and the doctor message', () => {
  const result = compareReports(parseLabRows(SAMPLE_REPORT), parseLabRows(SAMPLE_REPORT_AFTER));
  const trend = (k: string) => result.rows.find(r => r.key === k)!.trend;
  assert.equal(trend('hemoglobin'), 'better');       // 9.1 -> 10.4, still low but closer
  assert.equal(trend('totalwbc'), 'better');         // high -> normal
  assert.equal(trend('vitaminb12'), 'better');       // low -> normal
  assert.equal(trend('serumcreatinine'), 'worse');   // 1.4 -> 1.5
  assert.equal(trend('platelets'), 'same');          // normal -> normal
  const s = summarize(result);
  assert.equal(s.worse, 1);
  assert.equal(s.needsDoctor, true);
});

test('when everything is normal the app only suggests mentioning it, and never says to skip the visit', () => {
  const a = 'Haemoglobin: 13.5 g/dL (13.0-17.0)\nFasting Sugar: 95 mg/dL (70-100)';
  const b = 'Haemoglobin: 14.0 g/dL (13.0-17.0)\nFasting Sugar: 90 mg/dL (70-100)';
  const s = summarize(compareReports(parseLabRows(a), parseLabRows(b)));
  assert.equal(s.needsDoctor, false);
});

test('tests missing from one report or with different units are skipped, not guessed', () => {
  const a = 'Haemoglobin: 9.1 g/dL (13.0-17.0)\nSodium: 140 mmol/L (135-145)';
  const b = 'Haemoglobin: 91 g/L (130-170)\nPotassium: 4.1 mmol/L (3.5-5.1)';
  const r = compareReports(parseLabRows(a), parseLabRows(b));
  assert.equal(r.rows.length, 0);
  assert.equal(r.skipped, 3);
});
