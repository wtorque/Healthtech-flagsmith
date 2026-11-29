import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import app from '../src/server';
import { prisma } from '../src/lib/prisma';
import { fallbackFlags, FlagProvider, setFlagProvider } from '../src/lib/flagsmith/client';

// /api/flagsmith-control with the Flagsmith Admin API replaced by a stub: no network.

const bearer = (u: { id: string; email: string; role: string }) => `Bearer ${jwt.sign(u, process.env.JWT_SECRET!)}`;
const BASE = '/api/flagsmith-control';
const MASTER = 'Master.test-key';
let admin: string, doctor: string, patient: string;

let state: Record<number, { id: number; enabled: boolean; value: string | number }>;
let calls: { method: string; url: string; auth: string; body?: Record<string, unknown> }[];
let v2 = false;
let failWith = 0;
const features = [
  { id: 1, name: 'ops_ai_paused', type: 'STANDARD' },
  { id: 2, name: 'triage_ai_config', type: 'STANDARD' },
  { id: 3, name: 'exp_result_layout', type: 'MULTIVARIATE' },
];

const emitted: { room: string; event: string; data: Record<string, unknown> }[] = [];
const fakeIo = {
  to: (room: string) => ({ emit: (event: string, data: Record<string, unknown>) => emitted.push({ room, event, data }) }),
  except: (room: string) => ({ emit: (event: string, data: Record<string, unknown>) => emitted.push({ room: `not ${room}`, event, data }) }),
};
const realIo = app.get('io');
const refresh = vi.fn(async () => {});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

async function flagsmithStub(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = String(input);
  const method = init.method ?? 'GET';
  const body = init.body ? JSON.parse(String(init.body)) : undefined;
  calls.push({ method, url, auth: (init.headers as Record<string, string>).Authorization, body });
  if (failWith) return json({ detail: `nope ${MASTER}` }, failWith);
  if (url.includes('/projects/7/features/?')) return json({ results: features });
  if (url.includes('/featurestates/?')) {
    const rows = features.map((f) => ({ id: state[f.id].id, feature: f.id, enabled: state[f.id].enabled, feature_state_value: state[f.id].value, identity: null, feature_segment: null, multivariate_feature_state_values: f.id === 3 ? [{ id: 5, multivariate_feature_option: 9, percentage_allocation: 50 }] : [] }));
    // A segment override must never be read or written as the environment default.
    return json({ results: [{ id: 999, feature: 1, enabled: true, feature_state_value: 'segment', feature_segment: 4 }, ...rows] });
  }
  if (url.endsWith('/environments/envKey/')) return json({ id: 42, use_v2_feature_versioning: v2 });
  const patch = url.match(/\/featurestates\/(\d+)\/$/);
  if (method === 'PATCH' && patch) {
    const row = Object.values(state).find((s) => s.id === Number(patch[1]))!;
    if (body.enabled !== undefined) row.enabled = body.enabled;
    if (body.feature_state_value !== undefined) row.value = body.feature_state_value ?? '';
    return json(row);
  }
  const version = url.match(/\/environments\/42\/features\/(\d+)\/versions\/$/);
  if (method === 'POST' && version) {
    const next = body.feature_states_to_update[0];
    const row = state[Number(version[1])];
    Object.assign(row, { id: row.id + 1000, enabled: next.enabled, value: next.feature_state_value.string_value ?? '' });
    return json({ uuid: 'v' }, 201);
  }
  return json({}, 404);
}

beforeAll(async () => {
  const mk = async (role: string) => {
    const u = await prisma.user.create({ data: { email: `${randomUUID().slice(0, 8)}@t.local`, password: 'x', role } });
    return bearer({ id: u.id, email: u.email, role });
  };
  [admin, doctor, patient] = [await mk('ADMIN'), await mk('DOCTOR'), await mk('PATIENT')];
  Object.assign(process.env, { FLAGSMITH_API_BASE: 'https://flagsmith.test/api/v1', FLAGSMITH_MASTER_API_KEY: MASTER, FLAGSMITH_PROJECT_ID: '7', FLAGSMITH_ENV_KEY: 'envKey' });
  app.set('io', fakeIo);
  setFlagProvider({ configured: true, getIdentityFlags: async () => fallbackFlags(), getEnvironmentFlags: async () => fallbackFlags(), trackExposure: () => {}, trackEvent: () => {}, refresh } as FlagProvider);
});

function reset(options: { v2?: boolean; failWith?: number } = {}) {
  state = { 1: { id: 11, enabled: false, value: '' }, 2: { id: 12, enabled: true, value: '{"provider":"ollama"}' }, 3: { id: 13, enabled: true, value: 'summary_first' } };
  calls = [];
  emitted.length = 0;
  v2 = options.v2 ?? false;
  failWith = options.failWith ?? 0;
  refresh.mockClear();
  vi.stubGlobal('fetch', vi.fn(flagsmithStub));
}

afterEach(() => vi.unstubAllGlobals());
afterAll(() => {
  setFlagProvider(undefined);
  app.set('io', realIo);
  for (const k of ['FLAGSMITH_API_BASE', 'FLAGSMITH_MASTER_API_KEY', 'FLAGSMITH_PROJECT_ID', 'FLAGSMITH_ENV_KEY']) delete process.env[k];
});

describe('access', () => {
  it('is for administrators only and calls Flagsmith for nobody else', async () => {
    reset();
    for (const [method, path] of [['get', '/flags'], ['patch', '/flags/ops_ai_paused'], ['post', '/emergency-ai-toggle']] as const) {
      expect((await request(app)[method](BASE + path).send({ enabled: true, pause: true })).status).toBe(401);
      for (const auth of [doctor, patient]) {
        expect((await request(app)[method](BASE + path).set('Authorization', auth).send({ enabled: true, pause: true })).status).toBe(403);
      }
    }
    expect(calls).toHaveLength(0);
  });
});

describe('flags', () => {
  it('merges features with their environment default state', async () => {
    reset();
    const res = await request(app).get(`${BASE}/flags`).set('Authorization', admin);
    expect(res.status).toBe(200);
    expect(res.body.flags.find((f: { name: string }) => f.name === 'ops_ai_paused')).toEqual({ name: 'ops_ai_paused', description: '', featureId: 1, featureStateId: 11, enabled: false, value: null });
    expect(calls[0].auth).toBe(`Api-Key ${MASTER}`);
  });

  it('turns a flag on and off, refreshes the SDK, audits and broadcasts', async () => {
    reset();
    for (const enabled of [true, false]) {
      const res = await request(app).patch(`${BASE}/flags/ops_ai_paused`).set('Authorization', admin).send({ enabled });
      expect(res.status).toBe(200);
      expect(res.body.flag).toMatchObject({ name: 'ops_ai_paused', enabled });
      expect(state[1].enabled).toBe(enabled);
    }
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(emitted.map((e) => [e.room, e.event])).toContainEqual(['role:ADMIN', 'flags:updated']);
    expect(await prisma.auditLog.count({ where: { action: 'FLAG_CHANGE', entityId: 'ops_ai_paused' } })).toBeGreaterThanOrEqual(2);
    const last = await prisma.auditLog.findFirstOrThrow({ where: { action: 'FLAG_CHANGE', entityId: 'ops_ai_paused' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.parse(last.newValues!)).toMatchObject({ enabledBefore: true, enabled: false });
  });

  it('updates a remote config value and gives the value to administrators only', async () => {
    reset();
    const value = '{"provider":"rules_only"}';
    const res = await request(app).patch(`${BASE}/flags/triage_ai_config`).set('Authorization', admin).send({ value });
    expect(res.status).toBe(200);
    expect(state[2].value).toBe(value);
    expect(emitted.find((e) => e.room === 'role:ADMIN')!.data.value).toBe(value);
    expect(emitted.find((e) => e.room === 'not role:ADMIN')!.data).not.toHaveProperty('value');
  });

  it('rejects broken JSON config, unknown flags and extra fields', async () => {
    reset();
    const send = (name: string, body: object) => request(app).patch(`${BASE}/flags/${name}`).set('Authorization', admin).send(body);
    expect((await send('triage_ai_config', { value: 'not json' })).status).toBe(400);
    expect((await send('no_such_flag', { enabled: true })).status).toBe(404);
    expect((await send('ops_ai_paused', { enabled: 'yes' })).status).toBe(400);
    expect((await send('ops_ai_paused', { enabled: true, project: 1 })).status).toBe(400);
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('publishes a new version under v2 versioning and keeps the experiment split', async () => {
    reset({ v2: true });
    const res = await request(app).patch(`${BASE}/flags/exp_result_layout`).set('Authorization', admin).send({ enabled: false });
    expect(res.status).toBe(200);
    expect(res.body.flag).toMatchObject({ enabled: false, value: 'summary_first', featureStateId: 1013 });
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.body).toMatchObject({ publish_immediately: true, feature_states_to_update: [{ feature_segment: null, enabled: false, multivariate_feature_state_values: [{ multivariate_feature_option: 9, percentage_allocation: 50 }] }] });
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });
});

describe('emergency AI toggle', () => {
  it('pauses and resumes all AI and announces an emergency event', async () => {
    reset();
    for (const pause of [true, false]) {
      const res = await request(app).post(`${BASE}/emergency-ai-toggle`).set('Authorization', admin).send({ pause });
      expect(res.body).toEqual({ success: true, ops_ai_paused: pause });
    }
    expect(emitted[0].data).toMatchObject({ featureName: 'ops_ai_paused', enabled: true, emergency: true });
    expect((await request(app).post(`${BASE}/emergency-ai-toggle`).set('Authorization', admin).send({ pause: 'true' })).status).toBe(400);
  });
});

describe('failures', () => {
  it('answers cleanly and never leaks the key when Flagsmith refuses', async () => {
    reset({ failWith: 401 });
    const res = await request(app).get(`${BASE}/flags`).set('Authorization', admin);
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain(MASTER);
    expect(emitted).toHaveLength(0);
  });

  it('answers 503 when not configured', async () => {
    reset();
    const key = process.env.FLAGSMITH_MASTER_API_KEY;
    delete process.env.FLAGSMITH_MASTER_API_KEY;
    const res = await request(app).get(`${BASE}/flags`).set('Authorization', admin);
    process.env.FLAGSMITH_MASTER_API_KEY = key;
    expect(res.status).toBe(503);
    expect(res.body.message).toContain('FLAGSMITH_MASTER_API_KEY');
    expect(calls).toHaveLength(0);
  });
});

describe('hardening', () => {
  it('will not send the key over plain http to a remote host, and records the failed change', async () => {
    reset();
    const base = process.env.FLAGSMITH_API_BASE;
    process.env.FLAGSMITH_API_BASE = 'http://flagsmith.test/api/v1';
    const res = await request(app).patch(`${BASE}/flags/ops_ai_paused`).set('Authorization', admin).send({ enabled: true });
    process.env.FLAGSMITH_API_BASE = base;
    expect(res.status).toBe(503);
    expect(calls).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { action: 'FLAG_CHANGE_FAILED', entityId: 'ops_ai_paused' } })).toBeGreaterThanOrEqual(1);
  });
});

describe('kill switch reaches the patient AI assistant', () => {
  it('does not call the model while AI is paused', async () => {
    const on = { ...fallbackFlags(), ops_ai_paused: { enabled: true, value: null, source: 'FLAGSMITH' as const }, patient_ai_assistant: { enabled: true, value: null, source: 'FLAGSMITH' as const } };
    setFlagProvider({ configured: true, getIdentityFlags: async () => on, getEnvironmentFlags: async () => on, trackExposure: () => {}, trackEvent: () => {} });
    const u = await prisma.user.create({ data: { email: `${randomUUID().slice(0, 8)}@t.local`, password: 'x', role: 'PATIENT' } });
    const p = await prisma.patient.create({ data: { userId: u.id, patientId: `HOS-K-${randomUUID().slice(0, 8)}`, firstName: 'Kill', lastName: 'Switch', dateOfBirth: new Date('1990-01-01'), gender: 'FEMALE', phone: '9000000009' } });
    await prisma.patientConsent.create({ data: { patientId: p.id, scope: 'AI_ASSISTANT', granted: true } });
    const c = await prisma.aiConversation.create({ data: { patientId: p.id, title: 'New conversation' } });
    const send = (content: string) => request(app).post(`/api/v1/me/ai/conversations/${c.id}/messages`).set('Authorization', bearer({ id: u.id, email: u.email, role: 'PATIENT' })).send({ content });
    const paused = await send('What does my haemoglobin mean?');
    expect(paused.status).toBe(503);
    expect(paused.body.code).toBe('AI_PAUSED');
    // Emergency guidance is not AI and keeps working.
    const urgent = await send('I have severe chest pain and cannot breathe');
    expect(urgent.status).toBe(200);
    expect(urgent.body.data.emergency).toBe(true);
  });
});
