import { test } from 'vitest';
import assert from 'node:assert/strict';
import { describeError, finalize, prepare, withModelFallback } from '../server/explain';
import { demoOutput } from '../server/demo';
import { ExplainResponse, type ExplainBody } from '../shared/schema';
import { SAMPLE_REPORT } from '../src/lib/samples';

const body: ExplainBody = {
  maskedText: 'Tab. Ecosprin 75 mg\nTab. Warf 5 mg',
  language: 'hi',
  medicines: [{ name: 'Ecosprin', generic: 'aspirin' }, { name: 'Warf', generic: 'warfarin' }],
  interactions: [{ id: '0-0-1', medicines: ['Ecosprin', 'Warf'], severity: 'major', risk: 'Bleeding risk.', default_advice: 'Ask your doctor.' }],
};
const modelAnswer = {
  summary: 'सार', findings: [],
  urgency: { level: 'yellow', reason: 'कारण' },
  questions_for_doctor: ['1', '2', '3'],
  medicine_notes: [{ name: 'Ecosprin', note: 'n1' }, { name: 'Warf', note: 'n2' }],
  // The model tries to downgrade severity: it must be ignored.
  interaction_explanations: [{ id: '0-0-1', severity: 'moderate', explanation: 'खून बह सकता है', advice: 'डॉक्टर से पूछें' }],
};

test('server re-masks personal details the browser may have missed', () => {
  const safe = prepare({ ...body, maskedText: 'Patient Name: Asha Devi\nPhone 9876543210\nTab. Warf 5 mg' });
  assert.ok(!safe.maskedText.includes('Asha Devi'));
  assert.ok(!safe.maskedText.includes('9876543210'));
  assert.ok(safe.maskedText.includes('Tab. Warf 5 mg'));
});

test('model output cannot change interaction severity', () => {
  const out = finalize(body, modelAnswer);
  assert.equal(out.interaction_explanations[0]!.severity, 'major');
  assert.equal(out.mode, 'ai');
  ExplainResponse.parse(out);
});

test('English warnings stay verbatim from the reference file', () => {
  const out = finalize({ ...body, language: 'en' }, modelAnswer);
  assert.equal(out.interaction_explanations[0]!.explanation, 'Bleeding risk.');
  assert.equal(out.interaction_explanations[0]!.advice, 'Ask your doctor.');
});

test('model output with missing or invented items is rejected', () => {
  assert.throws(() => finalize(body, { ...modelAnswer, medicine_notes: [modelAnswer.medicine_notes[0]] }));
  assert.throws(() => finalize(body, { ...modelAnswer, interaction_explanations: [] }));
  assert.throws(() => finalize(body, { ...modelAnswer, questions_for_doctor: ['only one'] }));
  assert.throws(() => finalize(body, { ...modelAnswer, urgency: { level: 'purple', reason: '' } }));
});

test('demo mode reads lab lines and is clearly marked as demo', () => {
  for (const language of ['en', 'hi', 'te'] as const) {
    const out = demoOutput(prepare({ maskedText: SAMPLE_REPORT, language, medicines: [], interactions: [] }));
    ExplainResponse.parse(out);
    assert.equal(out.mode, 'demo');
    assert.equal(out.findings.length, 10);
    assert.equal(out.findings.filter(f => f.status !== 'normal').length, 9);
    assert.equal(out.urgency.level, 'yellow');
  }
});

test('AI error descriptions for logs never contain report or model text', () => {
  let zodError: unknown;
  try { finalize(body, { ...modelAnswer, summary: 42, urgency: { level: 'purple', reason: 'Asha Devi has diabetes' } }); } catch (e) { zodError = e; }
  const zodText = describeError(zodError);
  assert.match(zodText, /schema at: .*urgency\.level/);
  assert.ok(!zodText.includes('Asha') && !zodText.includes('diabetes') && !zodText.includes('purple'));
  assert.equal(describeError(new SyntaxError('Unexpected token A in "Asha Devi"')), 'model output was not valid JSON');
  assert.equal(describeError(new Error('BAD_IDS')), 'model output failed check BAD_IDS');
  assert.equal(describeError(Object.assign(new Error('models/x is not found'), { status: 404 })), 'provider HTTP 404: models/x is not found');
  assert.equal(describeError(new TypeError('secret detail')), 'TypeError');
});

const providerError = (status: number) => Object.assign(new Error(`status ${status}`), { status });

test('an overloaded model falls through to the next one', async () => {
  const tried: string[] = [];
  const out = await withModelFallback(['a', 'b', 'c'], async model => {
    tried.push(model);
    if (model === 'a') throw providerError(503);
    if (model === 'b') throw providerError(429);
    return 'ok';
  }, new AbortController().signal, 0);
  assert.equal(out, 'ok');
  assert.deepEqual(tried, ['a', 'b', 'c']);
});

test('a bad answer is retried once on the same model before moving on', async () => {
  const tried: string[] = [];
  const out = await withModelFallback(['a', 'b'], async model => {
    tried.push(model);
    if (model === 'a') throw new SyntaxError('bad json');
    return 'ok';
  }, new AbortController().signal, 0);
  assert.equal(out, 'ok');
  assert.deepEqual(tried, ['a', 'a', 'b']);
});

test('a rejected key stops at once instead of trying every model', async () => {
  const tried: string[] = [];
  await assert.rejects(withModelFallback(['a', 'b'], async model => {
    tried.push(model);
    throw providerError(403);
  }, new AbortController().signal, 0), /EXPLANATION_UNAVAILABLE/);
  assert.deepEqual(tried, ['a']);
});

test('when every model fails the caller gets EXPLANATION_UNAVAILABLE', async () => {
  await assert.rejects(withModelFallback(['a', 'b'], async () => { throw providerError(503); },
    new AbortController().signal, 0), /EXPLANATION_UNAVAILABLE/);
});

test('a model that runs out of its own time limit is skipped, not retried', async () => {
  const calls: string[] = [];
  const out = await withModelFallback(['slow', 'fast'], async (m) => {
    calls.push(m);
    if (m === 'slow') { const e = new Error('timed out'); e.name = 'TimeoutError'; throw e; }
    return 'ok';
  }, new AbortController().signal, 1);
  assert.equal(out, 'ok');
  assert.deepEqual(calls, ['slow', 'fast']);
});
