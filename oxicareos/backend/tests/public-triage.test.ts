import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'crypto';
import app from '../src/server';
import { prisma } from '../src/lib/prisma';
import { EvaluatedFlags, FlagProvider, fallbackFlags, setFlagProvider } from '../src/lib/flagsmith/client';
import { FeatureName } from '../src/lib/flagsmith/features';
import { DEFAULT_RANKING_WEIGHTS } from '../src/lib/flagsmith/remote-config';
import { rankDoctors, specialtyMatch, type DoctorCandidate } from '../src/lib/hospitals/match';

// Public front door: doctor ranking and the guest experiment endpoints.

type Over = Partial<Record<FeatureName, { enabled: boolean; value?: string | null }>>;
function provider(over: Over = {}): FlagProvider {
  const make = (): EvaluatedFlags => {
    const f = fallbackFlags();
    for (const [k, v] of Object.entries(over)) f[k as FeatureName] = { enabled: v!.enabled, value: v!.value ?? null, source: 'FLAGSMITH' };
    return f;
  };
  return { configured: true, mode: 'local', getIdentityFlags: async () => make(), getEnvironmentFlags: async () => make(), trackExposure() {}, trackEvent() {} };
}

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
afterAll(() => setFlagProvider(undefined));

describe('front door status', () => {
  it('follows guest_triage_entry and show_demo_button', async () => {
    const get = () => request(app).get('/api/v1/public/triage/status');
    setFlagProvider(provider({ guest_triage_entry: { enabled: false }, show_demo_button: { enabled: false } }));
    expect((await get()).body.data).toEqual({ enabled: false, demoLogin: null });
    setFlagProvider(provider({ guest_triage_entry: { enabled: true }, show_demo_button: { enabled: true } }));
    expect((await get()).body.data).toMatchObject({ enabled: true, demoLogin: { email: 'admin@hospital.com' } });
  });
});

describe('symptom chat', () => {
  it('is no longer offered by this API: it lives in MedVi', async () => {
    expect((await request(app).post('/api/v1/public/triage/chat').send({ messages: [] })).status).toBe(404);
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
