import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import app from '../src/server';
import { prisma } from '../src/lib/prisma';
import { EvaluatedFlags, FlagProvider, fallbackFlags, setFlagProvider } from '../src/lib/flagsmith/client';
import { FeatureName } from '../src/lib/flagsmith/features';
import { Traits } from '../src/lib/flagsmith/traits';

// Verification Gate 4 (backend): consented triage booking + AI doctor summary.

const bearer = (u: { id: string; email: string; role: string }) => `Bearer ${jwt.sign(u, process.env.JWT_SECRET!)}`;
let identityTraits: Traits[] = [];
function provider(env: Partial<Record<FeatureName, boolean>>, summaryForPilotOnly = true): FlagProvider {
  const make = (traits?: Traits): EvaluatedFlags => {
    const f = fallbackFlags();
    for (const [k, v] of Object.entries(env)) f[k as FeatureName] = { enabled: Boolean(v), value: k === 'triage_handoff_cta_experiment' ? 'book_nearest' : null, source: 'FLAGSMITH' };
    if (summaryForPilotOnly) f.doctor_ai_summary = { enabled: traits?.hospital_id === 'hosp_tst_09', value: null, source: 'FLAGSMITH' };
    return f;
  };
  return {
    configured: true, mode: 'local',
    getIdentityFlags: async (_s, traits) => { identityTraits.push(traits); return make(traits); },
    getEnvironmentFlags: async () => make(), trackExposure() {}, trackEvent() {},
  };
}

let patientAuth: string, doctorAuth: string, otherDoctorAuth: string, doctorId: string, patientId: string;

beforeAll(async () => {
  const dept = await prisma.department.upsert({ where: { code: 'TGEN' }, update: {}, create: { name: 'Test General', code: 'TGEN' } });
  const pilot = await prisma.hospital.upsert({ where: { code: 'hosp_tst_09' }, update: {}, create: { code: 'hosp_tst_09', name: 'Pilot', city: 'Hyderabad', address: 'P', latitude: 17.4, longitude: 78.4, emergencyPhone: '108', isPilot: true } });
  const other = await prisma.hospital.upsert({ where: { code: 'hosp_tst_08' }, update: {}, create: { code: 'hosp_tst_08', name: 'Other', city: 'Hyderabad', address: 'O', latitude: 17.41, longitude: 78.41, emergencyPhone: '108' } });
  const mkDoctor = async (hospitalId: string) => {
    const u = await prisma.user.create({ data: { email: `d-${randomUUID().slice(0, 8)}@t.local`, password: 'x', role: 'DOCTOR' } });
    const d = await prisma.doctor.create({ data: { userId: u.id, departmentId: dept.id, employeeId: `E-${randomUUID().slice(0, 8)}`, specialization: 'General Physician', qualification: 'MD', experience: 3, licenseNumber: `L-${randomUUID().slice(0, 8)}`, consultationFee: 400, hospitalId } });
    return { auth: bearer({ id: u.id, email: u.email, role: 'DOCTOR' }), id: d.id };
  };
  const main = await mkDoctor(pilot.id);
  doctorAuth = main.auth;
  doctorId = main.id;
  otherDoctorAuth = (await mkDoctor(other.id)).auth;
  const pu = await prisma.user.create({ data: { email: `p-${randomUUID().slice(0, 8)}@t.local`, password: 'x', role: 'PATIENT' } });
  const p = await prisma.patient.create({ data: { userId: pu.id, patientId: `HOS-T-${randomUUID().slice(0, 6)}`, firstName: 'Meera', lastName: 'Rao', dateOfBirth: new Date('1990-01-01'), gender: 'FEMALE', phone: '9123456780', allergies: '["Penicillin"]' } });
  patientId = p.id;
  patientAuth = bearer({ id: pu.id, email: pu.email, role: 'PATIENT' });
  setFlagProvider(provider({ triage_handoff_cta_experiment: true }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AI_PROVIDER;
});
afterAll(() => setFlagProvider(undefined));

const booking = (over: object = {}) => ({
  doctorId,
  slotTime: new Date(Date.now() + 26 * 3600_000).toISOString(),
  consentAccepted: true,
  brief: { described: 'fever for 2 days, call me on 9876543210', urgency: 'doctor_soon', tier: 2, specialty: 'general', questions: ['Do I need a blood test?'] },
  ...over,
});

describe('consented triage booking', () => {
  it('requires explicit consent', async () => {
    const res = await request(app).post('/api/v1/me/triage-bookings').set('Authorization', patientAuth).send(booking({ consentAccepted: false }));
    expect(res.status).toBe(400);
  });

  it('stores a re-masked brief, writes the consent audit and converts the experiment', async () => {
    const anonId = randomUUID();
    await request(app).get(`/api/v1/public/experiments/triage-cta/assignment?anonId=${anonId}`);
    await request(app).post('/api/v1/public/experiments/triage-cta/events').send({ anonId, eventName: 'exposure', clientEventId: randomUUID() });
    await request(app).post('/api/v1/public/experiments/triage-cta/events').send({ anonId, eventName: 'triage_cta_clicked', clientEventId: randomUUID() });
    const res = await request(app).post('/api/v1/me/triage-bookings').set('Authorization', patientAuth).send(booking({ anonId }));
    expect(res.status).toBe(201);
    const a = await prisma.appointment.findUniqueOrThrow({ where: { id: res.body.data.appointment.id } });
    expect(a.status).toBe('REQUESTED');
    expect(a.triageUrgencyTier).toBe(2);
    expect(a.triageConsentAt).not.toBeNull();
    expect(JSON.stringify(a.triageBrief)).not.toContain('9876543210');
    const log = await prisma.auditLog.findFirst({ where: { action: 'PATIENT_CONSENT_TRIAGE_HANDOFF', entityId: a.id } });
    expect(log?.category).toBe('CLINICAL_CONSENT');
    expect(await prisma.experimentEvent.count({ where: { experimentKey: 'triage_handoff_cta_experiment', eventName: 'triage_booking_confirmed' } })).toBe(1);
  });

  it('derives tier on the server: emergency wording forces tier 3, tier follows urgency', async () => {
    const lie = await request(app).post('/api/v1/me/triage-bookings').set('Authorization', patientAuth)
      .send(booking({ brief: { described: 'severe chest pain spreading to my left arm', urgency: 'home_watch', tier: 1, specialty: 'general', questions: [] } }));
    expect(lie.status).toBe(201);
    expect(lie.body.data.appointment.triageUrgencyTier).toBe(3);
    const mismatch = await request(app).post('/api/v1/me/triage-bookings').set('Authorization', patientAuth)
      .send(booking({ brief: { described: 'mild cough for a week', urgency: 'doctor_soon', tier: 3, specialty: 'general', questions: ['x'.repeat(260)] } }));
    expect(mismatch.status).toBe(201); // long question truncated, not rejected
    expect(mismatch.body.data.appointment.triageUrgencyTier).toBe(2);
  });

  it('does not count conversions without a CTA click, or twice for one patient', async () => {
    const before = await prisma.experimentEvent.count({ where: { experimentKey: 'triage_handoff_cta_experiment', eventName: 'triage_booking_confirmed' } });
    const anonId = randomUUID();
    await request(app).get(`/api/v1/public/experiments/triage-cta/assignment?anonId=${anonId}`);
    await request(app).post('/api/v1/public/experiments/triage-cta/events').send({ anonId, eventName: 'exposure', clientEventId: randomUUID() });
    await request(app).post('/api/v1/me/triage-bookings').set('Authorization', patientAuth).send(booking({ anonId })); // no click
    await request(app).post('/api/v1/public/experiments/triage-cta/events').send({ anonId, eventName: 'triage_cta_clicked', clientEventId: randomUUID() });
    await request(app).post('/api/v1/me/triage-bookings').set('Authorization', patientAuth).send(booking({ anonId })); // not first booking
    expect(await prisma.experimentEvent.count({ where: { experimentKey: 'triage_handoff_cta_experiment', eventName: 'triage_booking_confirmed' } })).toBe(before);
  });

  it('only patients can book', async () => {
    expect((await request(app).post('/api/v1/me/triage-bookings').set('Authorization', doctorAuth).send(booking())).status).toBe(403);
  });
});

describe('AI doctor summary', () => {
  let appointmentId: string;
  beforeAll(async () => {
    const res = await request(app).post('/api/v1/me/triage-bookings').set('Authorization', patientAuth).send(booking());
    appointmentId = res.body.data.appointment.id;
  });

  it('is gated by the pilot_hospitals segment through the hospital_id trait', async () => {
    identityTraits = [];
    const res = await request(app).post(`/api/v1/clinical/appointments/${appointmentId}/ai-summary`).set('Authorization', otherDoctorAuth);
    expect(res.status).toBe(404); // other hospital: flag off (and not their appointment)
    expect(identityTraits.some((t) => t.hospital_id === 'hosp_tst_08')).toBe(true);
  });

  it('returns 5 bullets from the local model, with no identifiers in the prompt', async () => {
    process.env.AI_PROVIDER = 'ollama';
    let sent = '';
    vi.stubGlobal('fetch', vi.fn(async (_u: unknown, init?: { body?: string }) => {
      sent = String(init?.body ?? '');
      const bullets = ['Fever for 2 days.', 'Triage urgency: see a doctor in a few days.', 'History: not available.', 'Out-of-range labs: not available.', 'Clarify: Take paracetamol 500 mg?'];
      return new Response(JSON.stringify({ message: { content: JSON.stringify({ bullets }) } }), { status: 200 });
    }));
    const res = await request(app).post(`/api/v1/clinical/appointments/${appointmentId}/ai-summary`).set('Authorization', doctorAuth);
    expect(res.status).toBe(200);
    expect(res.body.data.bullets).toHaveLength(4); // the dose line was dropped
    expect(res.body.data.recordsShared).toBe(false); // no consent → allergies not sent
    for (const pii of ['Meera', 'Rao', '9123456780', '9876543210', 'Penicillin']) expect(sent).not.toContain(pii);
    expect(sent).toContain('fever for 2 days');
  });

  it('respects the ops_ai_paused kill switch', async () => {
    process.env.AI_PROVIDER = 'ollama';
    setFlagProvider(provider({ ops_ai_paused: true }));
    const res = await request(app).post(`/api/v1/clinical/appointments/${appointmentId}/ai-summary`).set('Authorization', doctorAuth);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('AI_PAUSED');
    setFlagProvider(provider({ triage_handoff_cta_experiment: true }));
  });

  it('shows the consented brief in the doctor queue', async () => {
    const res = await request(app).get('/api/v1/clinical/queue').set('Authorization', doctorAuth);
    const item = res.body.data.find((a: { id: string }) => a.id === appointmentId);
    expect(item.triageUrgencyTier).toBe(2);
    expect(item.triageBrief.specialty).toBe('general');
    void patientId;
  });
});
