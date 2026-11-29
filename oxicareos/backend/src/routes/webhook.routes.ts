import { Router, Request, Response } from 'express';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { protectText } from '../lib/symptom/privacy';
import { prisma } from '../lib/prisma';

/**
 * POST /api/v1/webhooks/flagsmith-audit
 *
 * Receives Flagsmith feature-change and audit-log webhooks and writes them to the governance
 * audit log (category FLAGSMITH_GOVERNANCE). The body arrives RAW (server.ts mounts express.raw
 * for /webhooks) so the HMAC is computed over the exact bytes Flagsmith signed.
 *
 * Signature: header X-Flagsmith-Signature = hex(HMAC-SHA256(FLAGSMITH_WEBHOOK_SECRET, raw body)).
 * Stored: flag name, environment, enabled/value change, event type, timestamp. NOT stored: who
 * changed it (Flagsmith sends an email address) or any other personal data.
 */
const router = Router();

const MAX_VALUE_CHARS = 500;

function verify(raw: Buffer, signature: string | undefined, secret: string): boolean {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  const given = Buffer.from(signature, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v.slice(0, MAX_VALUE_CHARS) : typeof v === 'number' || typeof v === 'boolean' ? String(v) : undefined);

function stateSummary(state: unknown) {
  const s = obj(state);
  const feature = obj(s.feature);
  const value = s.feature_state_value ?? obj(s.feature_state_value).string_value;
  return {
    feature: str(feature.name),
    enabled: typeof s.enabled === 'boolean' ? s.enabled : undefined,
    value: str(value),
    segment: str(obj(obj(s.feature_segment).segment).name) ?? str(obj(s.segment).name),
    identity: s.identity_identifier ? 'identity override' : undefined,
  };
}

/** Reduces either Flagsmith payload shape to non-personal governance facts. */
export function summarizeFlagsmithEvent(payload: unknown) {
  const p = obj(payload);
  const data = obj(p.data);
  const eventType = str(p.event_type) ?? 'UNKNOWN';
  if (eventType === 'AUDIT_LOG_CREATED') {
    return {
      eventType,
      feature: undefined as string | undefined,
      // Free text can mention people (invites, identities): mask emails/phones before storing.
      summary: data.log === undefined ? undefined : protectText(String(str(data.log))).maskedText,
      environment: str(obj(data.environment).name),
      objectType: str(data.related_object_type),
      at: str(data.created_date),
    };
  }
  const next = stateSummary(data.new_state);
  const prev = stateSummary(data.previous_state);
  return {
    eventType,
    feature: next.feature ?? prev.feature,
    environment: str(obj(obj(data.new_state).environment).name),
    before: { enabled: prev.enabled, value: prev.value },
    after: { enabled: next.enabled, value: next.value },
    scope: next.segment ? `segment ${next.segment}` : next.identity ?? 'environment',
    at: str(data.timestamp),
  };
}

router.post('/flagsmith-audit', async (req: Request, res: Response) => {
  const secret = process.env.FLAGSMITH_WEBHOOK_SECRET;
  if (!secret) {
    res.status(503).json({ success: false, message: 'Webhook not configured' });
    return;
  }
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!verify(raw, req.get('x-flagsmith-signature'), secret)) {
    res.status(401).json({ success: false, message: 'Invalid signature' });
    return;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    res.status(400).json({ success: false, message: 'Invalid JSON' });
    return;
  }
  const summary = summarizeFlagsmithEvent(payload);
  // A replayed delivery (same signed bytes) is stored once.
  const bodyHash = createHash('sha256').update(raw).digest('hex');
  try {
    const seen = await prisma.auditLog.findFirst({ where: { category: 'FLAGSMITH_GOVERNANCE', metadata: { path: ['bodyHash'], equals: bodyHash } }, select: { id: true } });
    if (!seen) {
      await prisma.auditLog.create({
        data: { category: 'FLAGSMITH_GOVERNANCE', action: summary.eventType, entity: 'Flag', entityId: summary.feature ?? null, metadata: { ...summary, bodyHash }, ipAddress: req.ip },
      });
    }
    res.json({ success: true, duplicate: Boolean(seen) });
  } catch {
    res.status(503).json({ success: false, message: 'Could not record the event' });
  }
});

export default router;
