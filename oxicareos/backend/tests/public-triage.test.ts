import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'crypto';
import app from '../src/server';
import { prisma } from '../src/lib/prisma';
import { EvaluatedFlags, FlagProvider, fallbackFlags, setFlagProvider } from '../src/lib/flagsmith/client';
import { FeatureName } from '../src/lib/flagsmith/features';
import { DEFAULT_RANKING_WEIGHTS } from '../src/lib/flagsmith/remote-config';
import { rankDoctors, specialtyMatch, type DoctorCandidate } from '../src/lib/hospitals/match';

// Verification Gate 3 (docs/blueprint/tasks.md): public triage, kill switch, ranking, privacy.

type Over = Partial<Record<FeatureName, { enabled: boolean; value?: string | null }>>;
function provider(over: Over = {}): FlagProvider {
  const make = (): EvaluatedFlags => {
    const f = fallbackFlags();
    for (const [k, v] of Object.entries(over)) f[k as FeatureName] = { enabled: v!.enabled, value: v!.value ?? null, source: 'FLAGSMITH' };
    return f;
  };
  return { configured: true, mode: 'local', getIdentityFlags: async () => make(), getEnvironmentFlags: async () => make(), trackExposure() {}, trackEvent() {} };
}

const adult = { ageGroup: 'adult', pregnant: false, conditions: [], conditionsKnown: true };
const chat = (text: string, language = 'en') => ({ language, profile: adult, messages: [{ role: 'user', text }] });

beforeAll(async () => {
  const dept = await prisma.department.upsert({ where: { code: 'TGEN' }, update: {}, create: { name: 'Test General', code: 'TGEN' } });
  const near = await prisma.hospital.upsert({ where: { code: 'hosp_tst_01' }, update: {}, create: { code: 'hosp_tst_01', name: 'Near Clinic', city: 'Hyderabad', address: 'A', latitude: 17.386, longitude: 78.487, emergencyPhone: '108' } });
  const far = await prisma.hospital.upsert({ where: { code: 'hosp_tst_02' }, update: {}, create: { code: 'hosp_tst_02', name: 'Far Hospital', city: 'Hyderabad', address: 'B', latitude: 17.45, longitude: 78.39, emergencyPhone: '108' } });
  const mk = async (spec: string, hospitalId: string, hoursToSlot: number, n: number) => {
    const u = await prisma.user.create({ data: { email: `doc${n}-${randomUUID().slice(0, 6)}@t.local`, password: 'x', role: 'DOCTOR', profile: { create: { firstName: 'Doc', lastName: String(n) } } } });
    await prisma.doctor.create({ data: { userId: u.id, departmentId: dept.id, employeeId: `TD-${randomUUID().slice(0, 8)}`, specialization: spec, qualification: 'MD', experience: 5, licenseNumber: `TL-${randomUUID().slice(0, 8)}`, consultationFee: 500, hospitalId, nextAvailableSlot: new Date(Date.now() + hoursToSlot * 3600_000) } });
  };
  await mk('ENT Specialist', far.id, 2, 1); // right specialty, far, soon
  await mk('General Physician', near.id, 1, 2); // general, near
});

beforeEach(() => setFlagProvider(provider({ guest_triage_entry: { enabled: true } })));
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AI_PROVIDER;
});
afterAll(() => setFlagProvider(undefined));

describe('public triage chat', () => {
  it.each([
    ['en', 'my chest pain is spreading to my left arm'],
    ['hi', 'सीने में दर्द हो रहा है'],
    ['en', 'saans nahi aa rahi'], // Hinglish
    ['te', 'ఛాతీ నొప్పి ఉంది'],
  ])('Tier 3 for %s red flag, even with ops_ai_paused', async (language, text) => {
    setFlagProvider(provider({ guest_triage_entry: { enabled: true }, ops_ai_paused: { enabled: true } }));
    const res = await request(app).post('/api/v1/public/triage/chat').send(chat(text, language));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ kind: 'redflag', tier: 3, aiPaused: true });
  });

  it('kill switch: deterministic guidance and the model is never called', async () => {
    process.env.AI_PROVIDER = 'ollama';
    const fetchSpy = vi.fn(async () => { throw new Error('model must not be called'); });
    vi.stubGlobal('fetch', fetchSpy);
    setFlagProvider(provider({ guest_triage_entry: { enabled: true }, ops_ai_paused: { enabled: true } }));
    const res = await request(app).post('/api/v1/public/triage/chat').send(chat('I have fever since yesterday'));
    expect(res.body.data).toMatchObject({ kind: 'guidance', fallback: true, tier: 2, aiPaused: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rules_only remote config also skips the model', async () => {
    process.env.AI_PROVIDER = 'ollama';
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    setFlagProvider(provider({ guest_triage_entry: { enabled: true }, triage_ai_config: { enabled: true, value: '{"provider":"rules_only"}' } }));
    const res = await request(app).post('/api/v1/public/triage/chat').send(chat('I have a headache'));
    expect(res.body.data.fallback).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('raw PII never reaches the AI provider', async () => {
    process.env.AI_PROVIDER = 'ollama';
    let sent = '';
    vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: { body?: string }) => {
      sent = String(init?.body ?? '');
      const content = JSON.stringify({ type: 'question', category: 'fever', message: 'How many days?', options: ['1 day', '2 days'], urgency: 'home_watch', possible_causes: [], doctor: 'general', watch_for: [], ask_doctor: [] });
      return new Response(JSON.stringify({ message: { content } }), { status: 200 });
    }));
    const res = await request(app).post('/api/v1/public/triage/chat').send(chat('Name: Ravi Kumar, phone 9876543210, ravi@x.in, I have fever'));
    expect(res.body.data.kind).toBe('question');
    expect(sent).toContain('fever');
    for (const pii of ['Ravi Kumar', '9876543210', 'ravi@x.in']) expect(sent).not.toContain(pii);
  });

  it('enforces the 10 kb body limit and never echoes bad JSON', async () => {
    const big = await request(app).post('/api/v1/public/triage/chat').set('Content-Type', 'application/json').send(JSON.stringify({ messages: 'x'.repeat(12_000) }));
    expect(big.status).toBe(413);
    const bad = await request(app).post('/api/v1/public/triage/chat').set('Content-Type', 'application/json').send('{"secret-text": ');
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).not.toContain('secret-text');
  });

  it('is hidden when guest_triage_entry is off', async () => {
    setFlagProvider(provider({ guest_triage_entry: { enabled: false } }));
    expect((await request(app).post('/api/v1/public/triage/chat').send(chat('fever'))).status).toBe(404);
  });
});

describe('nearest doctor ranking', () => {
  const doc = (id: string, spec: string, lat: number, lng: number, hours: number): DoctorCandidate => ({
    id, name: id, specialization: spec, consultationFee: 400, rating: 4.5, nextAvailableSlot: new Date(Date.now() + hours * 3600_000),
    hospital: { code: 'h', name: 'h', address: 'a', latitude: lat, longitude: lng, emergencyPhone: '108' },
  });
  const origin = { lat: 17.385, lng: 78.4867 };
  const list = [doc('ent-far', 'ENT Specialist', 17.45, 78.39, 2), doc('gp-near', 'General Physician', 17.386, 78.487, 1), doc('cardio', 'Cardiologist', 17.386, 78.487, 1)];

  it('drops doctors who cannot help and prefers the right specialty by default', () => {
    const r = rankDoctors(list, origin, 'ent', DEFAULT_RANKING_WEIGHTS);
    expect(r.map((d) => d.id)).toEqual(['ent-far', 'gp-near']);
    expect(specialtyMatch('ENT Specialist', 'ent')).toBe(1);
    expect(specialtyMatch('Gentle Care', 'ent')).toBe(0); // "ent" only as a whole word
  });

  it('changing the weights re-orders the results', () => {
    const r = rankDoctors(list, origin, 'ent', { specialty: 0.05, distance: 0.9, slot: 0.05, radius_km: 20 });
    expect(r[0].id).toBe('gp-near');
  });

  it('API reads weights from Flagsmith remote config', async () => {
    const q = '/api/v1/public/hospitals/match?specialty=ent&lat=17.385&lng=78.4867';
    const byDefault = await request(app).get(q);
    expect(byDefault.body.data.weightsSource).toBe('DEFAULT');
    expect(byDefault.body.data.results[0].specialization).toBe('ENT Specialist');
    setFlagProvider(provider({ hospital_ranking_weights: { enabled: true, value: '{"specialty":0.05,"distance":0.9,"slot":0.05}' } }));
    const remote = await request(app).get(q);
    expect(remote.body.data.weightsSource).toBe('FLAGSMITH');
    expect(remote.body.data.results[0].specialization).toBe('General Physician');
  });

  it('finds the nearest emergency department and falls back to the city centre', async () => {
    const res = await request(app).get('/api/v1/public/hospitals/nearest?city=hyderabad');
    expect(res.body.data.origin.from).toBe('city');
    expect(res.body.data.hospital.emergencyPhone).toBe('108');
    expect((await request(app).get('/api/v1/public/hospitals/match?specialty=wizard&city=x')).status).toBe(400);
  });
});

describe('guest CTA experiment', () => {
  it('assigns guests through Flagsmith and records exposure once', async () => {
    setFlagProvider(provider({ triage_handoff_cta_experiment: { enabled: true, value: 'share_and_book' } }));
    const anonId = randomUUID();
    const a = await request(app).get(`/api/v1/public/experiments/triage-cta/assignment?anonId=${anonId}`);
    expect(a.body.data).toMatchObject({ variant: 'B', tracked: true });
    const ev = { anonId, eventName: 'exposure', clientEventId: randomUUID(), renderedVariant: 'B' };
    expect((await request(app).post('/api/v1/public/experiments/triage-cta/events').send(ev)).body.data.recorded).toBe(true);
    expect((await request(app).post('/api/v1/public/experiments/triage-cta/events').send({ ...ev, clientEventId: randomUUID() })).body.data.recorded).toBe(false);
  });

  it('control and untracked when the experiment flag is off', async () => {
    const a = await request(app).get(`/api/v1/public/experiments/triage-cta/assignment?anonId=${randomUUID()}`);
    expect(a.body.data).toMatchObject({ variant: 'A', tracked: false });
    expect((await request(app).get('/api/v1/public/experiments/triage-cta/assignment?anonId=nope')).status).toBe(400);
  });
});
