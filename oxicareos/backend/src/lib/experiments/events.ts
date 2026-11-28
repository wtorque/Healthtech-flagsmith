import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { getFlagProvider } from '../flagsmith/client';
import { subjectIdFor } from '../flagsmith/subject';
import { REPORT_CATEGORIES } from '../reports';
import { ExperimentDefinition, Variant } from './registry';

export type EventOrigin = 'client' | 'server';

export type RecordOutcome =
  | { recorded: true; eventId: string }
  | { recorded: false; reason: 'UNKNOWN_EVENT' | 'NOT_ASSIGNED' | 'NOT_EXPOSED' | 'DUPLICATE' | 'VARIANT_MISMATCH' };

/**
 * Property allowlist. Values are coarse, non-clinical UI facts. Report titles, test names,
 * results, record IDs and free text are never accepted.
 */
const PROPERTY_RULES: Record<string, (v: unknown) => boolean> = {
  category: (v) => typeof v === 'string' && (REPORT_CATEGORIES as readonly string[]).includes(v),
  surface: (v) => typeof v === 'string' && ['table', 'guided_card', 'inline_preview', 'download', 'dashboard'].includes(v),
  resultCount: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 10000,
  reason: (v) =>
    typeof v === 'string' && ['NOT_FOUND', 'FORBIDDEN', 'UNAVAILABLE', 'NETWORK', 'RENDER', 'STORAGE'].includes(v),
  source: (v) => typeof v === 'string' && ['LAB', 'UPLOAD'].includes(v),
};

export function sanitizeProperties(input: unknown): Record<string, string | number> | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const rule = PROPERTY_RULES[key];
    if (rule && rule(value)) out[key] = value as string | number;
  }
  return Object.keys(out).length ? out : undefined;
}

export interface RecordEventInput {
  exp: ExperimentDefinition;
  userId: string;
  eventName: string;
  origin: EventOrigin;
  /** Client-generated UUID; makes retries idempotent. */
  clientEventId?: string;
  /** Variant the browser actually rendered (exposures only). */
  renderedVariant?: Variant;
  durationMs?: number;
  properties?: unknown;
}

/**
 * Records an experiment event against the user's STORED assignment. The variant always
 * comes from the server, never from the client, so a modified client cannot move users
 * between arms.
 *
 * - Exposure: once per subject per experiment version (unique dedupe key).
 * - Other events: only after the subject was exposed; retries with the same clientEventId
 *   are dropped.
 * - Every recorded event is mirrored to Flagsmith's events API (exposure via
 *   trackExposureEvent, others via trackEvent) when FLAGSMITH events are enabled.
 */
export async function recordExperimentEvent(input: RecordEventInput): Promise<RecordOutcome> {
  const { exp, eventName, origin } = input;
  const allowed = origin === 'client' ? exp.clientEvents : exp.serverEvents;
  if (!allowed.includes(eventName)) return { recorded: false, reason: 'UNKNOWN_EVENT' };

  const subjectId = subjectIdFor(input.userId);
  const assignment = await prisma.experimentAssignment.findUnique({
    where: { experimentKey_experimentVersion_subjectId: { experimentKey: exp.key, experimentVersion: exp.version, subjectId } },
  });
  if (!assignment || !assignment.inExperiment) return { recorded: false, reason: 'NOT_ASSIGNED' };

  const variant = assignment.variant as Variant;
  const isExposure = eventName === 'exposure';

  if (isExposure && input.renderedVariant && input.renderedVariant !== variant) {
    return { recorded: false, reason: 'VARIANT_MISMATCH' };
  }

  if (!isExposure) {
    const exposed = await prisma.experimentEvent.findUnique({ where: { dedupeKey: exposureKey(exp, subjectId) } });
    if (!exposed) return { recorded: false, reason: 'NOT_EXPOSED' };
  }

  const dedupeKey = isExposure
    ? exposureKey(exp, subjectId)
    : `${exp.key}:${exp.version}:${subjectId}:${eventName}:${input.clientEventId ?? randomUUID()}`;

  const properties = sanitizeProperties(input.properties);
  const durationMs =
    Number.isInteger(input.durationMs) && input.durationMs! >= 0 && input.durationMs! < 86_400_000 ? input.durationMs : undefined;

  try {
    const event = await prisma.experimentEvent.create({
      data: {
        experimentKey: exp.key,
        experimentVersion: exp.version,
        subjectId,
        variant,
        eventName,
        dedupeKey,
        durationMs,
        properties: properties ? JSON.stringify(properties) : undefined,
        isSynthetic: assignment.isSynthetic,
      },
    });

    const provider = getFlagProvider();
    const metadata = { experiment_key: exp.key, experiment_version: exp.version, variant, synthetic: assignment.isSynthetic };
    if (isExposure) provider.trackExposure(exp.featureName, subjectId, variant, metadata);
    else provider.trackEvent(eventName, subjectId, metadata);

    return { recorded: true, eventId: event.id };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return { recorded: false, reason: 'DUPLICATE' };
    }
    throw error;
  }
}

function exposureKey(exp: ExperimentDefinition, subjectId: string): string {
  return `${exp.key}:${exp.version}:${subjectId}:exposure`;
}

/** Fire-and-forget wrapper for server-observed events; never fails the calling request. */
export function recordServerEvent(exp: ExperimentDefinition, userId: string, eventName: string, properties?: unknown): void {
  recordExperimentEvent({ exp, userId, eventName, origin: 'server', properties }).catch((error) =>
    console.error('[Experiments] failed to record server event', eventName, (error as Error).message),
  );
}
