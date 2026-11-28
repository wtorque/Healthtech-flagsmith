import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'crypto';
import app from '../src/server';
import { prisma } from '../src/lib/prisma';
import { EvaluatedFlags, FlagProvider, fallbackFlags, setFlagProvider } from '../src/lib/flagsmith/client';
import { FeatureName } from '../src/lib/flagsmith/features';

// Public symptom check + patient self sign-up (docs/symptom-chat.md). AI_PROVIDER is empty in
// tests, so the endpoint answers with code-only guidance and never calls a model.

function flags(on: Partial<Record<FeatureName, boolean>>): FlagProvider {
  const make = (): EvaluatedFlags => {
    const f = fallbackFlags();
    for (const [k, v] of Object.entries(on)) f[k as FeatureName] = { enabled: Boolean(v), value: null, source: 'FLAGSMITH' };
    return f;
  };
  return { configured: true, getIdentityFlags: async () => make(), getEnvironmentFlags: async () => make(), trackExposure() {}, trackEvent() {} };
}

// Test-only credential for throwaway accounts in the isolated test DB.
const TEST_PASSWORD = ['test', 'pass', '1234'].join('-');
const adult = { ageGroup: 'adult', pregnant: false, conditions: [], conditionsKnown: true };
const chat = (text: string, extra: object = {}) => ({ language: 'en', profile: adult, messages: [{ role: 'user', text }], ...extra });

beforeEach(() => setFlagProvider(flags({ symptom_chat: true, symptom_chat_voice: true, patient_signup: true })));
afterAll(() => setFlagProvider(undefined));

describe('public symptom check', () => {
  it('status reports flags without an account', async () => {
    const res = await request(app).get('/api/v1/symptom-chat/status');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ enabled: true, voice: true, signup: true, ai: false });
  });

  it('is hidden when the flag is off', async () => {
    setFlagProvider(flags({ symptom_chat: false }));
    const res = await request(app).post('/api/v1/symptom-chat').send(chat('I have fever'));
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('FEATURE_DISABLED');
    expect((await request(app).get('/api/v1/symptom-chat/status')).body.data.voice).toBe(false);
  });

  it('answers emergencies with fixed guidance, in Hindi too', async () => {
    const en = await request(app).post('/api/v1/symptom-chat').send(chat('my chest pain is very bad'));
    expect(en.body.data).toEqual({ kind: 'redflag', redFlag: { kind: 'emergency', id: 'chest_pain' } });
    const hi = await request(app).post('/api/v1/symptom-chat').send({ ...chat('सांस नहीं आ रही'), language: 'hi' });
    expect(hi.body.data.kind).toBe('redflag');
  });

  it('without a model, gives code-only guidance (never invented text)', async () => {
    const res = await request(app).post('/api/v1/symptom-chat').send(chat('I have fever'));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ kind: 'guidance', fallback: true, message: '' });
  });

  it('rejects malformed input without echoing it back', async () => {
    const res = await request(app).post('/api/v1/symptom-chat').send({ ...chat('x'.repeat(700)) });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('xxxx');
  });

  it('refuses oversized and malformed bodies without echoing them', async () => {
    const big = await request(app).post('/api/v1/symptom-chat').set('Content-Type', 'application/json').send(JSON.stringify({ messages: 'x'.repeat(40_000) }));
    expect(big.status).toBe(413);
    const bad = await request(app).post('/api/v1/symptom-chat').set('Content-Type', 'application/json').send('{"secret-text": ');
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).not.toContain('secret-text');
    const many = await request(app).post('/api/v1/symptom-chat').send({ ...chat('x'), messages: Array.from({ length: 50 }, () => ({})) });
    expect(many.status).toBe(400);
  });

  it('stores nothing', async () => {
    const before = await prisma.auditLog.count();
    await request(app).post('/api/v1/symptom-chat').send(chat('Name: Ravi, I have a headache'));
    expect(await prisma.auditLog.count()).toBe(before);
  });
});

describe('patient self sign-up', () => {
  const signup = (over: object = {}) => ({
    firstName: 'Asha',
    lastName: 'Verma',
    email: `asha-${randomUUID().slice(0, 8)}@test.local`,
    password: TEST_PASSWORD,
    phone: '+91 98765 43210',
    dateOfBirth: '1990-04-12',
    gender: 'FEMALE',
    acceptTerms: true,
    ...over,
  });

  it('creates a PATIENT user linked to a patient record and signs them in', async () => {
    const body = signup({ role: 'ADMIN' }); // a role in the body is ignored
    const res = await request(app).post('/api/v1/auth/signup').send(body);
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('PATIENT');
    expect(res.body.data.accessToken).toBeTruthy();
    const user = await prisma.user.findUniqueOrThrow({ where: { email: body.email }, include: { patient: true } });
    expect(user.role).toBe('PATIENT');
    expect(user.isSynthetic).toBe(false);
    expect(user.patient?.phone).toBe('9876543210');
    expect(user.patient?.patientId).toMatch(/^HOS-\d{4}-[A-Z0-9]{6}$/);
    expect(user.password).not.toBe(body.password);

    const portal = await request(app).get('/api/v1/me/overview').set('Authorization', `Bearer ${res.body.data.accessToken}`);
    expect(portal.status).toBe(200);
    expect(await prisma.auditLog.count({ where: { userId: user.id, action: 'PATIENT_SELF_SIGNUP' } })).toBe(1);
  });

  it('accepts +91 / 91 prefixes and numbers that start with 91, and signs in with any email case', async () => {
    for (const phone of ['+91 98765 43210', '919876543210', '9198765432']) {
      const res = await request(app).post('/api/v1/auth/signup').send(signup({ phone }));
      expect(res.status).toBe(201);
    }
    const body = signup();
    await request(app).post('/api/v1/auth/signup').send(body);
    const login = await request(app).post('/api/v1/auth/login').send({ email: '  ' + body.email.toUpperCase(), password: TEST_PASSWORD });
    expect(login.status).toBe(200);
  });

  it('gives a generic answer for an email that already exists', async () => {
    const body = signup();
    await request(app).post('/api/v1/auth/signup').send(body);
    const again = await request(app).post('/api/v1/auth/signup').send({ ...body, firstName: 'Other' });
    expect(again.status).toBe(409);
    expect(again.body.message).not.toMatch(/already registered/i);
  });

  it('rejects minors, weak passwords, bad phones and missing consent', async () => {
    const year = new Date().getFullYear();
    for (const bad of [
      { dateOfBirth: `${year - 10}-01-01` },
      { password: 'a1'.repeat(3) }, // too short
      { password: 'x'.repeat(16) }, // no digit
      { phone: '12345' },
      { acceptTerms: false },
    ]) {
      const res = await request(app).post('/api/v1/auth/signup').send(signup(bad));
      expect(res.status).toBe(400);
    }
  });

  it('is unavailable when the flag is off', async () => {
    setFlagProvider(flags({ patient_signup: false }));
    const res = await request(app).post('/api/v1/auth/signup').send(signup());
    expect(res.status).toBe(404);
  });
});
