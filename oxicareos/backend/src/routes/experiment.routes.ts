import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.middleware';
import { flagsForUser, platformOf } from '../lib/flagsmith/evaluate';
import { getFlagProvider } from '../lib/flagsmith/client';
import { FEATURES, FEATURE_NAMES } from '../lib/flagsmith/features';
import { EXPERIMENTS, getExperiment } from '../lib/experiments/registry';
import { resolveAssignment } from '../lib/experiments/assignment';
import { recordExperimentEvent } from '../lib/experiments/events';
import { analyzeExperiment } from '../lib/experiments/analysis';
import { subjectIdFor } from '../lib/flagsmith/subject';

/**
 * /api/v1/features     — evaluated flags for the signed-in user (UI rendering only)
 * /api/v1/experiments  — assignment, event collection, and admin results
 */
export const featureRouter = Router();
featureRouter.use(authenticate);

// GET /api/v1/features
featureRouter.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const { flags } = await flagsForUser(req.user!, platformOf(req));
    const data: Record<string, { enabled: boolean; source: string }> = {};
    for (const name of FEATURE_NAMES) data[name] = { enabled: flags[name].enabled, source: flags[name].source };
    res.json({ success: true, data: { flags: data, flagsmithConfigured: getFlagProvider().configured } });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to evaluate features' });
  }
});

const router = Router();
router.use(authenticate);

// GET /api/v1/experiments/:key/assignment
router.get('/:key/assignment', async (req: AuthRequest, res: Response) => {
  const exp = getExperiment(String(req.params.key));
  if (!exp) {
    res.status(404).json({ success: false, message: 'Unknown experiment' });
    return;
  }
  try {
    const assignment = await resolveAssignment(exp, req.user!, platformOf(req));
    res.json({ success: true, data: assignment });
  } catch (error) {
    console.error('[Experiments] assignment failed:', (error as Error).message);
    // Fail safe: control experience, nothing tracked.
    res.json({
      success: true,
      data: { experimentKey: exp.key, version: exp.version, variant: exp.control, tracked: false, reason: 'FLAGSMITH_UNAVAILABLE', source: 'DEFAULT' },
    });
  }
});

const eventSchema = z.object({
  eventName: z.string().min(1).max(64),
  clientEventId: z.string().uuid(),
  renderedVariant: z.enum(['A', 'B']).optional(),
  durationMs: z.number().int().min(0).max(86_400_000).optional(),
  properties: z.record(z.unknown()).optional(),
});

// POST /api/v1/experiments/:key/events — browser-observed events (exposure, list view, search…)
router.post('/:key/events', async (req: AuthRequest, res: Response) => {
  const exp = getExperiment(String(req.params.key));
  if (!exp) {
    res.status(404).json({ success: false, message: 'Unknown experiment' });
    return;
  }
  try {
    const body = eventSchema.parse(req.body);
    const outcome = await recordExperimentEvent({
      exp,
      userId: req.user!.id,
      eventName: body.eventName,
      origin: 'client',
      clientEventId: body.clientEventId,
      renderedVariant: body.renderedVariant,
      durationMs: body.durationMs,
      properties: body.properties,
    });
    if (!outcome.recorded && outcome.reason === 'UNKNOWN_EVENT') {
      res.status(400).json({ success: false, message: 'Unknown event for this experiment' });
      return;
    }
    // 202 either way: duplicates and untracked users are expected, not errors.
    res.status(202).json({ success: true, data: outcome });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to record event' });
  }
});

// GET /api/v1/experiments — admin overview
router.get('/', authorize('ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    // Experiment status comes from the environment default, not the admin's own identity.
    const flags = await getFlagProvider().getEnvironmentFlags();
    const list = await Promise.all(
      Object.values(EXPERIMENTS).map(async (exp) => ({
        key: exp.key,
        name: exp.name,
        version: exp.version,
        hypothesis: exp.hypothesis,
        flagEnabled: flags[exp.featureName].enabled,
        flagSource: flags[exp.featureName].source,
        assignments: await prisma.experimentAssignment.count({ where: { experimentKey: exp.key, experimentVersion: exp.version } }),
      })),
    );
    res.json({ success: true, data: list });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to list experiments' });
  }
});

// GET /api/v1/experiments/governance — control-plane status + Flagsmith change log (admin)
router.get('/governance', authorize('ADMIN'), async (_req: AuthRequest, res: Response) => {
  try {
    const provider = getFlagProvider();
    const flags = await provider.getEnvironmentFlags();
    const logs = await prisma.auditLog.findMany({
      where: { category: 'FLAGSMITH_GOVERNANCE' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, action: true, entityId: true, metadata: true, createdAt: true },
    });
    res.json({
      success: true,
      data: {
        flagsmith: { configured: provider.configured, mode: provider.mode ?? 'remote' },
        killSwitches: { ops_ai_paused: flags.ops_ai_paused.enabled },
        flags: FEATURE_NAMES.map((name) => ({ name, enabled: flags[name].enabled, source: flags[name].source })),
        webhookConfigured: Boolean(process.env.FLAGSMITH_WEBHOOK_SECRET),
        events: logs,
      },
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to load governance data' });
  }
});

// GET /api/v1/experiments/:key/results?population=real|synthetic
router.get('/:key/results', authorize('ADMIN'), async (req: AuthRequest, res: Response) => {
  const exp = getExperiment(String(req.params.key));
  if (!exp) {
    res.status(404).json({ success: false, message: 'Unknown experiment' });
    return;
  }
  try {
    const population = req.query.population === 'synthetic' ? 'synthetic' : 'real';
    const isSynthetic = population === 'synthetic';
    const where = { experimentKey: exp.key, experimentVersion: exp.version, isSynthetic };
    const [assignments, events, otherPopulation] = await Promise.all([
      prisma.experimentAssignment.findMany({ where: { ...where, inExperiment: true }, select: { subjectId: true, variant: true, assignedAt: true } }),
      prisma.experimentEvent.findMany({ where, select: { subjectId: true, variant: true, eventName: true, occurredAt: true } }),
      prisma.experimentAssignment.count({ where: { experimentKey: exp.key, experimentVersion: exp.version, isSynthetic: !isSynthetic } }),
    ]);
    const flag = (await getFlagProvider().getEnvironmentFlags())[exp.featureName];

    const eventCounts: Record<string, Record<string, number>> = {};
    for (const e of events) {
      eventCounts[e.eventName] ??= { A: 0, B: 0 };
      eventCounts[e.eventName][e.variant] = (eventCounts[e.eventName][e.variant] ?? 0) + 1;
    }

    res.json({
      success: true,
      data: {
        experiment: {
          key: exp.key,
          name: exp.name,
          version: exp.version,
          hypothesis: exp.hypothesis,
          variants: exp.variants,
          primaryEvent: exp.primaryEvent,
          minSamplePerVariant: exp.minSamplePerVariant,
          featureDescription: FEATURES[exp.featureName].description,
        },
        status: {
          active: flag.source === 'FLAGSMITH' && flag.enabled,
          flagEnabled: flag.enabled,
          flagSource: flag.source,
          flagsmithConfigured: getFlagProvider().configured,
        },
        population,
        otherPopulationAssignments: otherPopulation,
        results: analyzeExperiment(exp, assignments, events),
        eventCounts,
      },
    });
  } catch (error) {
    console.error('[Experiments] results failed:', (error as Error).message);
    res.status(500).json({ success: false, message: 'Failed to compute results' });
  }
});

// GET /api/v1/experiments/:key/demo-subjects — SYNTHETIC accounts only.
// Maps demo logins to their Flagsmith identity so presenters can set identity overrides.
// Real users' pseudonyms are never listed.
router.get('/:key/demo-subjects', authorize('ADMIN'), async (req: AuthRequest, res: Response) => {
  const exp = getExperiment(String(req.params.key));
  if (!exp) {
    res.status(404).json({ success: false, message: 'Unknown experiment' });
    return;
  }
  try {
    const users = await prisma.user.findMany({
      where: { isSynthetic: true, role: { in: exp.eligibleRoles } },
      select: { id: true, email: true },
      orderBy: { email: 'asc' },
    });
    const subjects = users.map((u) => ({ email: u.email, subjectId: subjectIdFor(u.id) }));
    const assignments = await prisma.experimentAssignment.findMany({
      where: { experimentKey: exp.key, experimentVersion: exp.version, subjectId: { in: subjects.map((s) => s.subjectId) } },
    });
    const byId = new Map(assignments.map((a) => [a.subjectId, a]));
    res.json({
      success: true,
      data: subjects.map((s) => ({ ...s, variant: byId.get(s.subjectId)?.variant ?? null, assignedAt: byId.get(s.subjectId)?.assignedAt ?? null })),
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to load demo subjects' });
  }
});

export default router;
