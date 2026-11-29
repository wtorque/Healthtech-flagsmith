import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getFlagProvider } from '../lib/flagsmith/client';
import { rankingWeights, triageAiConfig } from '../lib/flagsmith/remote-config';
import { ollamaEnabled } from '../lib/ai/ollama-transport';
import { ChatBody, DOCTORS, type ChatResponse, type DoctorType } from '../lib/symptom/contract';
import { SymptomChatError, symptomChat } from '../lib/symptom/chat';
import { CITY_CENTERS, haversineKm, rankDoctors, SPECIALTY_LABEL } from '../lib/hospitals/match';
import { TRIAGE_CTA_EXPERIMENT } from '../lib/experiments/registry';
import { resolveAssignment } from '../lib/experiments/assignment';
import { recordExperimentEvent } from '../lib/experiments/events';

/**
 * /api/v1/public — the zero-auth front door (docs/blueprint/PRD.md §3, Zone 1).
 *
 * - No account, nothing written about the visitor except pseudonymous experiment events.
 * - Request bodies are never logged; a 10 kb body limit is mounted in server.ts.
 * - Red flags are decided in code BEFORE any model call and are never behind a flag.
 * - Flags are read with Local Evaluation (no network per request).
 */
const router = Router();

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.PUBLIC_RATE_LIMIT) || 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Please wait a few minutes and try again.' },
});
router.use(limiter);

const anonIdSchema = z.string().uuid();
const guestUser = (anonId: string) => ({ id: `anon_${anonId}`, role: 'GUEST', isSynthetic: false });

/** Urgency → the 3 tiers the UI shows. */
export function tierOf(result: ChatResponse): 1 | 2 | 3 {
  if (result.kind === 'redflag') return 3;
  if (result.kind !== 'guidance') return 1;
  if (result.urgency === 'emergency') return 3;
  return result.urgency === 'home_watch' ? 1 : 2;
}

// GET /api/v1/public/triage/status — what the front door may show
router.get('/triage/status', async (_req: Request, res: Response) => {
  const flags = await getFlagProvider().getEnvironmentFlags();
  const ai = triageAiConfig(flags.triage_ai_config).value;
  res.json({
    success: true,
    data: {
      enabled: flags.guest_triage_entry.enabled,
      aiPaused: flags.ops_ai_paused.enabled,
      aiAvailable: ollamaEnabled() && ai.provider !== 'rules_only' && !flags.ops_ai_paused.enabled,
      maxTurns: ai.max_guest_turns,
    },
  });
});

// POST /api/v1/public/triage/chat
router.post('/triage/chat', async (req: Request, res: Response) => {
  const flags = await getFlagProvider().getEnvironmentFlags();
  if (!flags.guest_triage_entry.enabled) {
    res.status(404).json({ success: false, code: 'FEATURE_DISABLED', message: 'The symptom check is not available right now.' });
    return;
  }
  try {
    // Cheap shape check first, so an oversized array is never walked by zod.
    const msgs = (req.body as { messages?: unknown } | undefined)?.messages;
    if (!Array.isArray(msgs) || msgs.length > 14) {
      res.status(400).json({ success: false, code: 'VALIDATION', message: 'Invalid request', errors: ['messages'] });
      return;
    }
    const body = ChatBody.parse(req.body);
    const ai = triageAiConfig(flags.triage_ai_config).value;
    const aiPaused = flags.ops_ai_paused.enabled;
    const userTurns = body.messages.filter((m) => m.role === 'user').length;

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort(); // visitor left: stop the model call
    });
    const sessionId = typeof req.body.sessionId === 'string' && anonIdSchema.safeParse(req.body.sessionId).success ? req.body.sessionId : '';
    const result = await symptomChat(body, undefined, {
      key: `${req.ip}|${sessionId}`,
      signal: controller.signal,
      rulesOnly: aiPaused || ai.provider === 'rules_only' || userTurns > ai.max_guest_turns,
      temperature: ai.temperature,
    });
    const specialty: DoctorType | undefined = result.kind === 'guidance' ? result.doctor : undefined;
    res.json({
      success: true,
      data: {
        ...result,
        tier: tierOf(result),
        specialty,
        specialtyLabel: specialty ? SPECIALTY_LABEL[specialty] : undefined,
        aiPaused,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      // Field paths only; never echo the submitted text back.
      res.status(400).json({ success: false, code: 'VALIDATION', message: 'Invalid request', errors: error.errors.map((e) => e.path.join('.')) });
      return;
    }
    if (error instanceof SymptomChatError && error.code === 'BUSY') {
      res.status(503).json({ success: false, code: 'BUSY', message: 'Please wait for the current answer, then try again.' });
      return;
    }
    res.status(503).json({ success: false, code: 'AI_UNAVAILABLE', message: 'The symptom check could not answer right now. Please try again.' });
  }
});

const originSchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    city: z.string().trim().toLowerCase().max(40).optional(),
  })
  .transform((o) =>
    o.lat !== undefined && o.lng !== undefined
      ? { lat: o.lat, lng: o.lng, from: 'device' as const }
      : { ...(CITY_CENTERS[o.city ?? 'hyderabad'] ?? CITY_CENTERS.hyderabad), from: 'city' as const },
  );

async function candidates() {
  const doctors = await prisma.doctor.findMany({
    where: { isAvailable: true, hospital: { isActive: true } },
    include: { hospital: true, user: { include: { profile: true } } },
  });
  return doctors.map((d) => ({
    id: d.id,
    name: `Dr. ${d.user.profile?.firstName ?? ''} ${d.user.profile?.lastName ?? ''}`.trim(),
    specialization: d.specialization,
    consultationFee: d.consultationFee,
    rating: d.rating,
    nextAvailableSlot: d.nextAvailableSlot,
    hospital: {
      code: d.hospital!.code,
      name: d.hospital!.name,
      address: d.hospital!.address,
      latitude: d.hospital!.latitude,
      longitude: d.hospital!.longitude,
      emergencyPhone: d.hospital!.emergencyPhone,
    },
  }));
}

// GET /api/v1/public/hospitals/match?specialty=ent&lat=17.385&lng=78.486  (or &city=hyderabad)
router.get('/hospitals/match', async (req: Request, res: Response) => {
  const specialty = z.enum(DOCTORS).safeParse(req.query.specialty);
  const origin = originSchema.safeParse(req.query);
  if (!specialty.success || !origin.success) {
    res.status(400).json({ success: false, code: 'VALIDATION', message: 'specialty and either lat/lng or city are required' });
    return;
  }
  const flags = await getFlagProvider().getEnvironmentFlags();
  const weights = rankingWeights(flags.hospital_ranking_weights);
  const ranked = rankDoctors(await candidates(), origin.data, specialty.data, weights.value);
  res.json({ success: true, data: { origin: origin.data, specialty: specialty.data, specialtyLabel: SPECIALTY_LABEL[specialty.data], weights: weights.value, weightsSource: weights.source, results: ranked } });
});

// GET /api/v1/public/hospitals/nearest?lat=..&lng=..  — nearest emergency department (Tier 3)
router.get('/hospitals/nearest', async (req: Request, res: Response) => {
  const origin = originSchema.safeParse(req.query);
  if (!origin.success) {
    res.status(400).json({ success: false, code: 'VALIDATION', message: 'lat/lng or city required' });
    return;
  }
  const hospitals = await prisma.hospital.findMany({ where: { isActive: true } });
  const nearest = hospitals
    .map((h) => ({ code: h.code, name: h.name, address: h.address, latitude: h.latitude, longitude: h.longitude, emergencyPhone: h.emergencyPhone, distanceKm: Math.round(haversineKm(origin.data, { lat: h.latitude, lng: h.longitude }) * 10) / 10 }))
    .sort((a, b) => a.distanceKm - b.distanceKm)[0] ?? null;
  res.json({ success: true, data: { origin: origin.data, hospital: nearest } });
});

// GET /api/v1/public/experiments/triage-cta/assignment?anonId=<uuid>
router.get('/experiments/triage-cta/assignment', async (req: Request, res: Response) => {
  const anonId = anonIdSchema.safeParse(req.query.anonId);
  if (!anonId.success) {
    res.status(400).json({ success: false, message: 'anonId must be a UUID' });
    return;
  }
  try {
    res.json({ success: true, data: await resolveAssignment(TRIAGE_CTA_EXPERIMENT, guestUser(anonId.data)) });
  } catch {
    res.json({ success: true, data: { experimentKey: TRIAGE_CTA_EXPERIMENT.key, version: 1, variant: 'A', tracked: false, reason: 'FLAGSMITH_UNAVAILABLE', source: 'DEFAULT' } });
  }
});

const guestEventSchema = z.object({
  anonId: z.string().uuid(),
  eventName: z.enum(['exposure', 'triage_cta_clicked']),
  clientEventId: z.string().uuid(),
  renderedVariant: z.enum(['A', 'B']).optional(),
});

// POST /api/v1/public/experiments/triage-cta/events — browser-observed guest events
router.post('/experiments/triage-cta/events', async (req: Request, res: Response) => {
  const body = guestEventSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ success: false, message: 'Invalid event' });
    return;
  }
  const outcome = await recordExperimentEvent({
    exp: TRIAGE_CTA_EXPERIMENT,
    userId: guestUser(body.data.anonId).id,
    eventName: body.data.eventName,
    origin: 'client',
    clientEventId: body.data.clientEventId,
    renderedVariant: body.data.renderedVariant,
  }).catch(() => ({ recorded: false as const, reason: 'NOT_ASSIGNED' as const }));
  res.status(202).json({ success: true, data: outcome });
});

export default router;
