import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import app from '../src/server';
import { prisma } from '../src/lib/prisma';
import { EvaluatedFlags, FlagProvider, fallbackFlags, setFlagProvider } from '../src/lib/flagsmith/client';
import { FeatureName } from '../src/lib/flagsmith/features';
import { Traits } from '../src/lib/flagsmith/traits';
import { subjectIdFor } from '../src/lib/flagsmith/subject';
import { AssistantClient, setAssistantClient } from '../src/lib/ai/assistant-client';

// ── Fake Flagsmith ─────────────────────────────────────────────────────────

class FakeFlagsmith implements FlagProvider {
  configured = true;
  available = true;
  overrides: Partial<Record<FeatureName, Partial<EvaluatedFlags[FeatureName]>>> = {};
  identityCalls: { subjectId: string; traits: Traits }[] = [];
  exposures: { feature: string; subjectId: string; value: string }[] = [];
  events: { event: string; subjectId: string }[] = [];

  private evaluate(): EvaluatedFlags {
    if (!this.available) return fallbackFlags();
    const flags = fallbackFlags();
    for (const name of Object.keys(flags) as FeatureName[]) {
      flags[name] = { ...flags[name], source: 'FLAGSMITH', ...this.overrides[name] };
    }
    return flags;
  }
  async getIdentityFlags(subjectId: string, traits: Traits) {
    this.identityCalls.push({ subjectId, traits });
    return this.evaluate();
  }
  async getEnvironmentFlags() {
    return this.evaluate();
  }
  trackExposure(feature: FeatureName, subjectId: string, value: string) {
    this.exposures.push({ feature, subjectId, value });
  }
  trackEvent(event: string, subjectId: string) {
    this.events.push({ event, subjectId });
  }
}

let flagsmith: FakeFlagsmith;
function useFlags(overrides: FakeFlagsmith['overrides'] = {}) {
  flagsmith = new FakeFlagsmith();
  flagsmith.overrides = {
    patient_report_access_experiment: { enabled: true, value: 'B' },
    pharmacy_ordering: { enabled: true },
    diagnostic_booking: { enabled: true },
    patient_ai_assistant: { enabled: true },
    ...overrides,
  };
  setFlagProvider(flagsmith);
}

// ── Fixtures ───────────────────────────────────────────────────────────────

const EXP = 'patient_report_access_experiment';
const token = (u: { id: string; email: string; role: string }) => `Bearer ${jwt.sign(u, process.env.JWT_SECRET!)}`;

type Fixture = { id: string; email: string; role: string; auth: string };
let admin: Fixture, doctorUser: Fixture, nurse: Fixture;
let doctorId: string;
const patients: { user: Fixture; patientId: string; labId: string }[] = [];

async function makeUser(role: string, isSynthetic = false): Promise<Fixture> {
  const email = `${role.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`;
  const u = await prisma.user.create({ data: { email, password: 'x', role, isSynthetic } });
  return { id: u.id, email, role, auth: token({ id: u.id, email, role }) };
}

async function makePatient(i: number) {
  const user = await makeUser('PATIENT');
  const p = await prisma.patient.create({
    data: {
      patientId: `HOS-TEST-${i}-${randomUUID().slice(0, 4)}`,
      firstName: `Pat${i}`,
      lastName: 'Test',
      dateOfBirth: new Date('1990-01-01'),
      gender: 'FEMALE',
      phone: '9999999999',
      userId: user.id,
    },
  });
  const lab = await prisma.labTest.create({
    data: {
      testId: `LAB-TEST-${randomUUID().slice(0, 8)}`,
      patientId: p.id,
      testName: 'Lipid Profile',
      testCode: 'LIPID',
      category: 'BLOOD',
      price: 600,
      status: 'COMPLETED',
      completedAt: new Date(),
      results: 'LDL 138',
      orderedById: doctorUser.id,
    },
  });
  return { user, patientId: p.id, labId: lab.id };
}

beforeAll(async () => {
  admin = await makeUser('ADMIN');
  nurse = await makeUser('NURSE');
  doctorUser = await makeUser('DOCTOR');
  const dept = await prisma.department.create({ data: { name: `Cardio-${randomUUID().slice(0, 4)}`, code: randomUUID().slice(0, 6) } });
  const doc = await prisma.doctor.create({
    data: {
      userId: doctorUser.id,
      departmentId: dept.id,
      employeeId: `DOC-${randomUUID().slice(0, 6)}`,
      specialization: 'Cardiologist',
      qualification: 'MD',
      experience: 10,
      licenseNumber: randomUUID(),
      consultationFee: 500,
    },
  });
  doctorId = doc.id;
  for (let i = 0; i < 4; i++) patients.push(await makePatient(i));
  await prisma.diagnosticTest.create({ data: { code: 'CBC', name: 'Complete Blood Count', category: 'BLOOD', price: 350 } });
});

afterEach(() => {
  setFlagProvider(undefined);
  setAssistantClient(undefined);
});

// ── RBAC & scoping ─────────────────────────────────────────────────────────

describe('authorization boundaries', () => {
  it('blocks patients from every staff module', async () => {
    const auth = patients[0].user.auth;
    for (const path of ['/patients', '/lab', '/staff', '/billing', '/pharmacy/medicines', '/appointments', '/doctors', '/chat/users', '/dashboard/recent-appointments']) {
      const res = await request(app).get(`/api/v1${path}`).set('Authorization', auth);
      expect(res.status, path).toBe(403);
    }
  });

  it('keeps staff out of patient-scoped routes', async () => {
    const res = await request(app).get('/api/v1/me/reports').set('Authorization', admin.auth);
    expect(res.status).toBe(403);
  });

  it('requires an admin to register accounts', async () => {
    const body = { email: 'x@test.local', password: 'Password123', firstName: 'Ev', lastName: 'Il', role: 'ADMIN' };
    expect((await request(app).post('/api/v1/auth/register').send(body)).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/register').set('Authorization', nurse.auth).send(body)).status).toBe(403);
  });

  it('lists only the caller’s own reports', async () => {
    useFlags();
    const res = await request(app).get('/api/v1/me/reports').set('Authorization', patients[0].user.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.map((r: { id: string }) => r.id)).toEqual([`lab_${patients[0].labId}`]);
  });

  it('treats another patient’s report as not found', async () => {
    useFlags();
    const res = await request(app).get(`/api/v1/me/reports/lab_${patients[1].labId}`).set('Authorization', patients[0].user.auth);
    expect(res.status).toBe(404);
  });

  it('rejects mass assignment on patient update', async () => {
    const res = await request(app)
      .patch(`/api/v1/patients/${patients[0].patientId}`)
      .set('Authorization', nurse.auth)
      .send({ userId: admin.id });
    expect(res.status).toBe(200);
    const p = await prisma.patient.findUnique({ where: { id: patients[0].patientId } });
    expect(p!.userId).toBe(patients[0].user.id);
  });
});

// ── Feature flags ──────────────────────────────────────────────────────────

describe('feature flags', () => {
  it('returns evaluated flags to the browser without values or keys', async () => {
    useFlags();
    const res = await request(app).get('/api/v1/features').set('Authorization', patients[0].user.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.flags.pharmacy_ordering).toEqual({ enabled: true, source: 'FLAGSMITH' });
    expect(JSON.stringify(res.body)).not.toMatch(/ser\./);
  });

  it('sends only pseudonymous identities and allowlisted traits to Flagsmith', async () => {
    useFlags();
    await request(app).get('/api/v1/features').set('Authorization', patients[0].user.auth).set('X-Client-Platform', 'web');
    const call = flagsmith.identityCalls[0];
    expect(call.subjectId).toBe(subjectIdFor(patients[0].user.id));
    expect(call.subjectId).not.toContain(patients[0].user.id);
    expect(call.traits).toEqual({ role: 'patient', auth_method: 'password', experiment_cohort: 'real' });
  });

  it('disabled rollout hides the endpoint (404), it does not grant or deny data', async () => {
    useFlags({ pharmacy_ordering: { enabled: false } });
    const res = await request(app).post(`/api/v1/me/prescriptions/${randomUUID()}/order`).set('Authorization', patients[0].user.auth).send({});
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('FEATURE_DISABLED');
  });

  it('falls back safely when Flagsmith is unavailable', async () => {
    useFlags();
    flagsmith.available = false;
    const res = await request(app).get('/api/v1/features').set('Authorization', patients[0].user.auth);
    expect(res.body.data.flags.patient_ai_assistant).toEqual({ enabled: false, source: 'FALLBACK' });
    expect(res.body.data.flags.pharmacy_ordering).toEqual({ enabled: true, source: 'FALLBACK' });
  });
});

// ── Experiment ─────────────────────────────────────────────────────────────

describe('patient_report_access_experiment', () => {
  const assign = (auth: string) => request(app).get(`/api/v1/experiments/${EXP}/assignment`).set('Authorization', auth);
  const send = (auth: string, body: Record<string, unknown>) =>
    request(app).post(`/api/v1/experiments/${EXP}/events`).set('Authorization', auth).send({ clientEventId: randomUUID(), ...body });

  it('assigns from Flagsmith and keeps the assignment stable', async () => {
    const p = patients[0].user;
    useFlags({ patient_report_access_experiment: { enabled: true, value: 'B' } });
    const first = await assign(p.auth);
    expect(first.body.data).toMatchObject({ variant: 'B', tracked: true, reason: 'ASSIGNED', source: 'FLAGSMITH' });

    // Flagsmith split changes, and later Flagsmith goes down: the user keeps B.
    useFlags({ patient_report_access_experiment: { enabled: true, value: 'A' } });
    expect((await assign(p.auth)).body.data).toMatchObject({ variant: 'B', tracked: true, source: 'STORED' });
    flagsmith.available = false;
    expect((await assign(p.auth)).body.data).toMatchObject({ variant: 'B', tracked: true });

    const rows = await prisma.experimentAssignment.count({ where: { subjectId: subjectIdFor(p.id) } });
    expect(rows).toBe(1);
  });

  it('gives control and tracks nothing when Flagsmith is unavailable for a new user', async () => {
    const p = patients[2].user;
    useFlags();
    flagsmith.available = false;
    expect((await assign(p.auth)).body.data).toMatchObject({ variant: 'A', tracked: false, reason: 'FLAGSMITH_UNAVAILABLE' });
    expect(await prisma.experimentAssignment.count({ where: { subjectId: subjectIdFor(p.id) } })).toBe(0);
    expect((await send(p.auth, { eventName: 'exposure', renderedVariant: 'A' })).body.data).toEqual({ recorded: false, reason: 'NOT_ASSIGNED' });
  });

  it('stops the experiment when the flag is switched off', async () => {
    useFlags({ patient_report_access_experiment: { enabled: false } });
    expect((await assign(patients[3].user.auth)).body.data).toMatchObject({ variant: 'A', tracked: false, reason: 'INACTIVE' });
  });

  it('respects Flagsmith experiment enrolment', async () => {
    useFlags({ patient_report_access_experiment: { enabled: true, value: 'B', inExperiment: false } });
    expect((await assign(patients[3].user.auth)).body.data).toMatchObject({ variant: 'A', tracked: false, reason: 'NOT_ENROLLED' });
  });

  it('does not let staff into the experiment', async () => {
    useFlags();
    expect((await assign(nurse.auth)).body.data).toMatchObject({ tracked: false, reason: 'INELIGIBLE' });
  });

  it('records exposure once, server-side variant, mirrored to Flagsmith', async () => {
    const p = patients[0].user;
    useFlags();
    expect((await send(p.auth, { eventName: 'exposure', renderedVariant: 'A' })).body.data).toEqual({ recorded: false, reason: 'VARIANT_MISMATCH' });
    expect((await send(p.auth, { eventName: 'exposure', renderedVariant: 'B' })).body.data.recorded).toBe(true);
    expect((await send(p.auth, { eventName: 'exposure', renderedVariant: 'B' })).body.data).toEqual({ recorded: false, reason: 'DUPLICATE' });
    expect(flagsmith.exposures).toEqual([{ feature: EXP, subjectId: subjectIdFor(p.id), value: 'B' }]);
  });

  it('makes client event retries idempotent', async () => {
    const p = patients[0].user;
    useFlags();
    const clientEventId = randomUUID();
    expect((await send(p.auth, { eventName: 'report_list_viewed', clientEventId, properties: { resultCount: 1 } })).body.data.recorded).toBe(true);
    expect((await send(p.auth, { eventName: 'report_list_viewed', clientEventId })).body.data).toEqual({ recorded: false, reason: 'DUPLICATE' });
  });

  it('does not accept conversions from the browser', async () => {
    useFlags();
    const res = await send(patients[0].user.auth, { eventName: 'report_access_completed' });
    expect(res.status).toBe(400);
  });

  it('records report_access_completed when the server delivers a report', async () => {
    const p = patients[0];
    useFlags();
    const res = await request(app).get(`/api/v1/me/reports/lab_${p.labId}`).set('Authorization', p.user.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.results).toBe('LDL 138');
    await vi.waitFor(async () => {
      const n = await prisma.experimentEvent.count({ where: { subjectId: subjectIdFor(p.user.id), eventName: 'report_access_completed' } });
      expect(n).toBe(1);
    });
    expect(flagsmith.events.map((e) => e.event)).toContain('report_access_completed');
  });

  it('ignores conversions from users who were never exposed', async () => {
    const p = patients[1];
    useFlags({ patient_report_access_experiment: { enabled: true, value: 'A' } });
    await assign(p.user.auth); // assigned, but the report UI never rendered
    await request(app).get(`/api/v1/me/reports/lab_${p.labId}`).set('Authorization', p.user.auth);
    await new Promise((r) => setTimeout(r, 100));
    expect(await prisma.experimentEvent.count({ where: { subjectId: subjectIdFor(p.user.id) } })).toBe(0);
  });

  it('stores no health data in experiment tables', async () => {
    const events = await prisma.experimentEvent.findMany();
    const blob = JSON.stringify(events) + JSON.stringify(await prisma.experimentAssignment.findMany());
    for (const sensitive of ['LDL', 'Lipid', 'Pat0', patients[0].user.id, patients[0].patientId, patients[0].labId]) {
      expect(blob).not.toContain(sensitive);
    }
  });

  it('serves results to admins only, computed from stored events', async () => {
    useFlags();
    expect((await request(app).get(`/api/v1/experiments/${EXP}/results`).set('Authorization', patients[0].user.auth)).status).toBe(403);
    const res = await request(app).get(`/api/v1/experiments/${EXP}/results`).set('Authorization', admin.auth);
    expect(res.status).toBe(200);
    const { B, A } = res.body.data.results.variants;
    expect(B).toMatchObject({ assigned: 1, exposed: 1, converted: 1, conversionRate: 1 });
    expect(A).toMatchObject({ assigned: 1, exposed: 0, converted: 0, conversionRate: null });
    expect(res.body.data.results.interpretation).toMatch(/^Insufficient data/);
    expect(res.body.data.population).toBe('real');
  });

  it('keeps synthetic traffic out of real results', async () => {
    useFlags();
    const bot = await makeUser('PATIENT', true);
    await prisma.patient.create({
      data: { patientId: `HOS-SYN-${randomUUID().slice(0, 4)}`, firstName: 'Syn', lastName: 'Thetic', dateOfBirth: new Date('1990-01-01'), gender: 'MALE', phone: '9999999999', userId: bot.id },
    });
    await assign(bot.auth);
    await send(bot.auth, { eventName: 'exposure', renderedVariant: 'B' });
    const real = await request(app).get(`/api/v1/experiments/${EXP}/results`).set('Authorization', admin.auth);
    const synthetic = await request(app).get(`/api/v1/experiments/${EXP}/results?population=synthetic`).set('Authorization', admin.auth);
    expect(real.body.data.results.variants.B.exposed).toBe(1);
    expect(synthetic.body.data.results.variants.B.exposed).toBe(1);
    expect(synthetic.body.data.population).toBe('synthetic');
  });
});

// ── Clinical workflow ──────────────────────────────────────────────────────

describe('doctor record access', () => {
  it('requires a care relationship and patient consent', async () => {
    const p = patients[3];
    const url = `/api/v1/clinical/patients/${p.patientId}/record`;
    expect((await request(app).get(url).set('Authorization', doctorUser.auth)).body.code).toBe('NO_CARE_RELATIONSHIP');

    await prisma.appointment.create({
      data: { appointmentId: `APT-T-${randomUUID().slice(0, 6)}`, patientId: p.patientId, doctorId, scheduledAt: new Date(), status: 'CONFIRMED' },
    });
    expect((await request(app).get(url).set('Authorization', doctorUser.auth)).body.code).toBe('CONSENT_REQUIRED');

    await request(app).put('/api/v1/me/consents/SHARE_RECORDS_WITH_CARE_TEAM').set('Authorization', p.user.auth).send({ granted: true });
    const ok = await request(app).get(url).set('Authorization', doctorUser.auth);
    expect(ok.status).toBe(200);
    expect(ok.body.data.userId).toBeUndefined();
    expect(await prisma.auditLog.count({ where: { action: 'VIEW_PATIENT_RECORD', entityId: p.patientId } })).toBe(1);
  });

  it('runs the prescription → pharmacy order workflow', async () => {
    const p = patients[3];
    const med = await prisma.medicine.create({
      data: { name: 'Atorvastatin 20mg', category: 'Lipid', unit: 'tablet', stockQuantity: 50, purchasePrice: 10, sellingPrice: 20, requiresPrescription: true },
    });
    const rx = await request(app)
      .post('/api/v1/clinical/prescriptions')
      .set('Authorization', doctorUser.auth)
      .send({ patientId: p.patientId, items: [{ medicineId: med.id, dosage: '20 mg', frequency: 'OD', duration: '30 days', quantity: 30 }] });
    expect(rx.status).toBe(201);

    useFlags();
    const order = await request(app).post(`/api/v1/me/prescriptions/${rx.body.data.id}/order`).set('Authorization', p.user.auth).send({});
    expect(order.status).toBe(201);
    const dup = await request(app).post(`/api/v1/me/prescriptions/${rx.body.data.id}/order`).set('Authorization', p.user.auth).send({});
    expect(dup.status).toBe(409);

    const pharmacist = await makeUser('PHARMACIST');
    const step = (status: string) =>
      request(app).patch(`/api/v1/pharmacy/orders/${order.body.data.id}/status`).set('Authorization', pharmacist.auth).send({ status });
    expect((await step('READY')).status).toBe(409); // must be verified first
    for (const s of ['VERIFIED', 'READY', 'DISPENSED']) expect((await step(s)).status).toBe(200);
    expect((await prisma.medicine.findUnique({ where: { id: med.id } }))!.stockQuantity).toBe(20);
  });
});

// ── Uploads & AI ───────────────────────────────────────────────────────────

describe('report upload', () => {
  it('rejects disguised files and accepts real PDFs', async () => {
    const p = patients[2].user;
    const bad = await request(app)
      .post('/api/v1/me/reports')
      .set('Authorization', p.auth)
      .field('title', 'Old report')
      .field('category', 'OTHER')
      .attach('file', Buffer.from('<html><script>alert(1)</script></html>'), { filename: 'report.pdf', contentType: 'application/pdf' });
    expect(bad.status).toBe(415);

    const good = await request(app)
      .post('/api/v1/me/reports')
      .set('Authorization', p.auth)
      .field('title', 'Old report')
      .field('category', 'DISCHARGE')
      .attach('file', Buffer.from('%PDF-1.4\n%demo\n'), { filename: '../../etc/passwd.pdf', contentType: 'application/pdf' });
    expect(good.status).toBe(201);
    const file = await request(app).get(`/api/v1/me/reports/${good.body.data.id}/file`).set('Authorization', p.auth);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toContain('passwd.pdf');
    expect(file.headers['content-disposition']).not.toContain('..');
  });
});

describe('AI assistant boundary', () => {
  async function conversation(auth: string) {
    await request(app).put('/api/v1/me/consents/AI_ASSISTANT').set('Authorization', auth).send({ granted: true });
    const res = await request(app).post('/api/v1/me/ai/conversations').set('Authorization', auth);
    return res.body.data.id as string;
  }

  it('requires consent', async () => {
    useFlags();
    const res = await request(app).post('/api/v1/me/ai/conversations').set('Authorization', patients[1].user.auth);
    expect(res.body.code).toBe('CONSENT_REQUIRED');
  });

  it('reports "not configured" instead of fabricating a reply', async () => {
    useFlags();
    const id = await conversation(patients[0].user.auth);
    const res = await request(app).post(`/api/v1/me/ai/conversations/${id}/messages`).set('Authorization', patients[0].user.auth).send({ content: 'What is LDL?' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('AI_NOT_CONFIGURED');
  });

  it('answers emergencies with fixed guidance and never forwards them', async () => {
    useFlags();
    const send = vi.fn();
    const fake: AssistantClient = { configured: true, send };
    setAssistantClient(fake);
    const id = await conversation(patients[0].user.auth);
    const res = await request(app)
      .post(`/api/v1/me/ai/conversations/${id}/messages`)
      .set('Authorization', patients[0].user.auth)
      .send({ content: 'I have severe chest pain and difficulty breathing' });
    expect(res.status).toBe(200);
    expect(res.body.data.emergency).toBe(true);
    expect(res.body.data.replies[0].content).toMatch(/112/);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends report context only with consent, and no identifiers', async () => {
    useFlags();
    const send = vi.fn().mockResolvedValue({ reply: 'LDL is a type of cholesterol. Please discuss your result with your doctor.', emergency: false, suggestConsultation: true });
    setAssistantClient({ configured: true, send });
    const p = patients[0];
    const id = await conversation(p.user.auth);
    await request(app).post(`/api/v1/me/ai/conversations/${id}/messages`).set('Authorization', p.user.auth).send({ content: 'Explain my lipid report' });
    expect(send.mock.calls[0][0].context).toBeUndefined();

    await request(app).put('/api/v1/me/consents/AI_REPORT_CONTEXT').set('Authorization', p.user.auth).send({ granted: true });
    const res = await request(app).post(`/api/v1/me/ai/conversations/${id}/messages`).set('Authorization', p.user.auth).send({ content: 'And now?' });
    expect(res.status).toBe(200);
    const payload = send.mock.calls[1][0];
    expect(payload.context.reports[0]).toMatchObject({ title: 'Lipid Profile', results: 'LDL 138' });
    const json = JSON.stringify(payload);
    expect(json).not.toContain(p.user.id);
    expect(json).not.toContain('Pat0');
  });
});
