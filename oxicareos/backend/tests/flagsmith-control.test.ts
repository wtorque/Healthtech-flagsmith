import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createHmac } from 'crypto';
import jwt from 'jsonwebtoken';
import app from '../src/server';
import { prisma } from '../src/lib/prisma';
import { fallbackFlags, setFlagProvider } from '../src/lib/flagsmith/client';
import { rankingWeights, triageAiConfig, DEFAULT_RANKING_WEIGHTS } from '../src/lib/flagsmith/remote-config';
import { summarizeFlagsmithEvent } from '../src/routes/webhook.routes';

const SECRET = 'test-webhook-secret';
process.env.FLAGSMITH_WEBHOOK_SECRET = SECRET;
const sign = (body: string) => createHmac('sha256', SECRET).update(body).digest('hex');

const flagChange = {
  event_type: 'FLAG_UPDATED',
  data: {
    changed_by: 'someone@example.com',
    timestamp: '2026-11-29T10:00:00Z',
    new_state: { enabled: true, feature_state_value: 'B', feature: { name: 'triage_handoff_cta_experiment' }, environment: { name: 'Development' } },
    previous_state: { enabled: false, feature_state_value: 'A', feature: { name: 'triage_handoff_cta_experiment' } },
  },
};

afterAll(() => setFlagProvider(undefined));

describe('remote config', () => {
  const flag = (value: unknown, enabled = true) => ({ enabled, value: value as string, source: 'FLAGSMITH' as const });
  it('parses valid JSON and merges defaults', () => {
    expect(rankingWeights(flag('{"distance":0.6,"radius_km":5}')).value).toEqual({ ...DEFAULT_RANKING_WEIGHTS, distance: 0.6, radius_km: 5 });
    expect(triageAiConfig(flag('{"provider":"rules_only"}')).value.provider).toBe('rules_only');
  });
  it('falls back safely on garbage, out-of-range values, disabled flags or fallbacks', () => {
    expect(rankingWeights(flag('not json')).source).toBe('DEFAULT');
    expect(rankingWeights(flag('{"distance":7}')).value.distance).toBe(0.35);
    expect(triageAiConfig(flag('{"provider":"gpt"}')).value.provider).toBe('ollama');
    expect(rankingWeights(flag('{"distance":0.6}', false)).source).toBe('DEFAULT');
    expect(rankingWeights(fallbackFlags().hospital_ranking_weights).value).toEqual(DEFAULT_RANKING_WEIGHTS);
  });
  it('typed fallbacks are safe when Flagsmith is unreachable', () => {
    const f = fallbackFlags();
    expect(f.ops_ai_paused.enabled).toBe(false);
    expect(f.legacy_static_modules.enabled).toBe(false);
    expect(f.guest_triage_entry.enabled).toBe(true);
    expect(f.triage_handoff_cta_experiment.enabled).toBe(false); // experiment off → control, untracked
  });
});

describe('Flagsmith governance webhook', () => {
  it('rejects missing or wrong signatures with 401 and stores nothing', async () => {
    const before = await prisma.auditLog.count({ where: { category: 'FLAGSMITH_GOVERNANCE' } });
    const body = JSON.stringify(flagChange);
    for (const sig of [undefined, 'deadbeef', sign(body + ' ')]) {
      const req = request(app).post('/api/v1/webhooks/flagsmith-audit').set('Content-Type', 'application/json');
      const res = await (sig ? req.set('X-Flagsmith-Signature', sig) : req).send(body);
      expect(res.status).toBe(401);
    }
    expect(await prisma.auditLog.count({ where: { category: 'FLAGSMITH_GOVERNANCE' } })).toBe(before);
  });

  it('stores a valid change without the email of whoever changed it', async () => {
    const body = JSON.stringify(flagChange);
    const res = await request(app).post('/api/v1/webhooks/flagsmith-audit').set('Content-Type', 'application/json').set('X-Flagsmith-Signature', sign(body)).send(body);
    expect(res.status).toBe(200);
    const row = await prisma.auditLog.findFirstOrThrow({ where: { category: 'FLAGSMITH_GOVERNANCE' }, orderBy: { createdAt: 'desc' } });
    expect(row.entityId).toBe('triage_handoff_cta_experiment');
    expect(row.userId).toBeNull();
    expect(JSON.stringify(row.metadata)).not.toContain('someone@example.com');
    expect(row.metadata).toMatchObject({ after: { enabled: true, value: 'B' }, before: { enabled: false, value: 'A' } });
  });

  it('stores a replayed delivery once and masks emails in audit-log text', async () => {
    const payload = JSON.stringify({ event_type: 'AUDIT_LOG_CREATED', data: { log: 'User invited: someone@example.com', created_date: '2026-11-29T11:00:00Z' } });
    const send = () => request(app).post('/api/v1/webhooks/flagsmith-audit').set('Content-Type', 'application/json').set('X-Flagsmith-Signature', sign(payload)).send(payload);
    expect((await send()).body.duplicate).toBe(false);
    expect((await send()).body.duplicate).toBe(true);
    const rows = await prisma.auditLog.findMany({ where: { category: 'FLAGSMITH_GOVERNANCE', action: 'AUDIT_LOG_CREATED' } });
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0].metadata)).not.toContain('someone@example.com');
  });

  it('admin can read the governance feed; others cannot', async () => {
    setFlagProvider({ configured: true, mode: 'local', getIdentityFlags: async () => fallbackFlags(), getEnvironmentFlags: async () => fallbackFlags(), trackExposure() {}, trackEvent() {} });
    const mk = async (role: string) => {
      const u = await prisma.user.create({ data: { email: `${role}-${Date.now()}@t.local`, password: 'x', role } });
      return `Bearer ${jwt.sign({ id: u.id, email: u.email, role }, process.env.JWT_SECRET!)}`;
    };
    const admin = await request(app).get('/api/v1/experiments/governance').set('Authorization', await mk('ADMIN'));
    expect(admin.status).toBe(200);
    expect(admin.body.data.flagsmith.mode).toBe('local');
    expect(admin.body.data.events.length).toBeGreaterThan(0);
    const patient = await request(app).get('/api/v1/experiments/governance').set('Authorization', await mk('PATIENT'));
    expect(patient.status).toBe(403);
  });

  it('summarises audit-log payloads too', () => {
    const s = summarizeFlagsmithEvent({ event_type: 'AUDIT_LOG_CREATED', data: { log: 'Flag state updated', environment: { name: 'Development' }, author: { email: 'x@y.z' } } });
    expect(s).toMatchObject({ eventType: 'AUDIT_LOG_CREATED', summary: 'Flag state updated', environment: 'Development' });
    expect(JSON.stringify(s)).not.toContain('x@y.z');
  });
});
