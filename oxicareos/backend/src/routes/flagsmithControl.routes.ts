import { Router, Response } from 'express';
import { z } from 'zod';
import { audit } from '../lib/audit';
import { FlagControlError, listFlags, updateFlag, ControlFlag } from '../lib/flagsmith/admin';
import { getFlagProvider } from '../lib/flagsmith/client';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.middleware';

/**
 * Mission Control: live flag changes from the admin UI. ADMIN only. Every change is audited,
 * re-read by the local SDK and announced over Socket.IO.
 */
const router = Router();
router.use(authenticate, authorize('ADMIN'));

/** Remote config the app parses as JSON; a typo here would silently fall back to defaults. */
const JSON_FLAGS = ['triage_ai_config', 'hospital_ranking_weights'];

const PROPAGATION_MS = [6_000, 12_000, 18_000, 25_000];
const nameSchema = z.string().regex(/^[A-Za-z0-9_-]{1,150}$/);
const patchSchema = z
  .object({ enabled: z.boolean().optional(), value: z.string().max(10_000).nullable().optional() })
  .strict()
  .refine((b) => b.enabled !== undefined || b.value !== undefined, 'Send enabled or value');

function isJsonObject(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

function fail(res: Response, error: unknown) {
  if (error instanceof z.ZodError) {
    res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
    return;
  }
  if (error instanceof FlagControlError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  console.error('[FlagControl] unexpected error:', (error as Error).message);
  res.status(500).json({ success: false, message: 'Flag control failed' });
}

/** Makes the change visible to this server at once, then tells connected clients. */
async function announce(req: AuthRequest, change: Awaited<ReturnType<typeof updateFlag>>, extra: { emergency?: boolean } = {}) {
  const { before, ...flag } = change;
  const refresh = () => getFlagProvider().refresh?.().catch((e: Error) => console.error('[FlagControl] refresh failed:', e.message));
  await refresh();
  // Flagsmith serves the previous environment document for a while after a write (about 15 s seen live).
  for (const ms of PROPAGATION_MS) setTimeout(() => void refresh(), ms).unref();
  // Flag values are operational config, never patient data, so they are safe to keep in the audit log.
  await audit(req, 'FLAG_CHANGE', 'FeatureFlag', flag.name, {
    enabledBefore: before.enabled,
    enabled: flag.enabled,
    valueBefore: before.value?.slice(0, 500) ?? null,
    value: flag.value?.slice(0, 500) ?? null,
    emergency: extra.emergency ?? false,
  });
  const io = req.app.get('io');
  if (!io) return;
  const event = { featureName: flag.name, enabled: flag.enabled, updatedAt: new Date().toISOString(), ...extra };
  // Only administrators receive remote config values.
  io.to('role:ADMIN').emit('flags:updated', { ...event, value: flag.value });
  io.except('role:ADMIN').emit('flags:updated', event);
}

/** A refused or timed-out write may still have reached Flagsmith, so the attempt is recorded too. */
async function auditFailure(req: AuthRequest, name: string, error: unknown) {
  if (error instanceof FlagControlError) await audit(req, 'FLAG_CHANGE_FAILED', 'FeatureFlag', name.slice(0, 150), { status: error.status });
}

router.get('/flags', async (_req: AuthRequest, res: Response) => {
  try {
    res.json({ success: true, flags: await listFlags() });
  } catch (error) {
    fail(res, error);
  }
});

router.patch('/flags/:featureName', async (req: AuthRequest, res: Response) => {
  try {
    const name = nameSchema.parse(req.params.featureName);
    const body = patchSchema.parse(req.body);
    if (JSON_FLAGS.includes(name) && body.value !== undefined && (body.value === null || !isJsonObject(body.value))) {
      res.status(400).json({ success: false, message: `${name} must be a JSON object` });
      return;
    }
    const change = await updateFlag(name, body);
    await announce(req, change);
    const { before: _before, ...flag } = change;
    res.json({ success: true, flag });
  } catch (error) {
    await auditFailure(req, String(req.params.featureName), error);
    fail(res, error);
  }
});

router.post('/emergency-ai-toggle', async (req: AuthRequest, res: Response) => {
  try {
    const { pause } = z.object({ pause: z.boolean() }).strict().parse(req.body);
    const flag = await updateFlag('ops_ai_paused', { enabled: pause });
    await announce(req, flag, { emergency: true });
    res.json({ success: true, ops_ai_paused: flag.enabled });
  } catch (error) {
    await auditFailure(req, 'ops_ai_paused', error);
    fail(res, error);
  }
});

export default router;
