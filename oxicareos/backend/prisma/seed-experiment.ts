import 'dotenv/config';
import { createHash, randomUUID } from 'crypto';
import prisma from '../src/lib/prisma';
import { closeFlagProvider, getFlagProvider } from '../src/lib/flagsmith/client';
import { subjectIdFor } from '../src/lib/flagsmith/subject';
import { buildTraits } from '../src/lib/flagsmith/traits';
import { normalizeVariant, REPORT_ACCESS_EXPERIMENT as EXP, Variant } from '../src/lib/experiments/registry';

/**
 * SYNTHETIC traffic for the report-access experiment, so the dashboard can be demonstrated.
 *
 *   npm run db:seed:experiment                     # 200 simulated patients
 *   npm run db:seed:experiment -- --subjects=300 --seed=7
 *   npm run db:seed:experiment -- --clear          # remove simulated traffic only
 *   npm run db:seed:experiment -- --mirror-flagsmith   # also send events to Flagsmith (opt-in)
 *
 * Honesty rules:
 * - Every row is isSynthetic = true, so it appears ONLY under "Synthetic / demo" on the
 *   dashboard and never in real-user results.
 * - The behaviour rates below are ASSUMPTIONS chosen to look plausible. Results computed from
 *   this data demonstrate the analysis pipeline; they are not evidence for the hypothesis.
 * - Simulated subjects are pseudonyms of "sim-patient-NNNN". They have no login, no record and
 *   no health data, and never appear in patient lists.
 *
 * Variant assignment:
 * - Flagsmith configured → each simulated identity is evaluated by Flagsmith (real bucketing,
 *   trait experiment_cohort=synthetic), stored with source "SIM_FLAGSMITH".
 * - Not configured → deterministic 50/50 split from a hash, stored with source "SIMULATED".
 * - Events are mirrored to Flagsmith's events API ONLY with --mirror-flagsmith, because that
 *   environment also receives real traffic. Mirrored events carry synthetic=true/simulated=true.
 */

interface Behaviour {
  exposure: number; // P(variant screen actually shown)
  completion: number; // P(opens a report | exposed)
  failure: number; // P(at least one failed access | exposed)
  search: number; // P(uses search | exposed)
  medianSeconds: number; // time from exposure to first completed access
}

const BEHAVIOUR: Record<Variant, Behaviour> = {
  A: { exposure: 0.93, completion: 0.61, failure: 0.13, search: 0.05, medianSeconds: 95 },
  B: { exposure: 0.93, completion: 0.73, failure: 0.07, search: 0.34, medianSeconds: 52 },
};

const CATEGORIES = ['BLOOD', 'URINE', 'CARDIAC', 'IMAGING'];
const FAILURE_REASONS = ['NOT_FOUND', 'UNAVAILABLE', 'NETWORK', 'RENDER'];

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}`));
  if (!hit) return undefined;
  const [, value] = hit.split('=');
  return value ?? 'true';
}

/** Small seeded PRNG so a run is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simUserId(i: number): string {
  return `sim-patient-${String(i).padStart(4, '0')}`;
}

const SIM_SOURCES = ['SIMULATED', 'SIM_FLAGSMITH'];

/**
 * Deletes only this seeder's rows: synthetic assignments marked with a SIM_* source (any
 * version, any salt), their events, plus anything under the current sim pseudonyms.
 * Demo-account and real rows are never touched.
 */
async function clear(subjectIds: string[]): Promise<void> {
  const marked = await prisma.experimentAssignment.findMany({
    where: { experimentKey: EXP.key, isSynthetic: true, source: { in: SIM_SOURCES } },
    select: { subjectId: true },
  });
  const ids = [...new Set([...subjectIds, ...marked.map((m) => m.subjectId)])];
  const where = { experimentKey: EXP.key, subjectId: { in: ids }, isSynthetic: true };
  const events = await prisma.experimentEvent.deleteMany({ where });
  const assignments = await prisma.experimentAssignment.deleteMany({ where: { ...where, source: { in: SIM_SOURCES } } });
  console.log(`Cleared ${assignments.count} simulated assignments and ${events.count} events.`); // toolkit:allow — seed output
}

async function main(): Promise<void> {
  const count = Math.min(Math.max(Number(arg('subjects') ?? 200), 10), 2000);
  const rand = mulberry32(Number(arg('seed') ?? 42));
  const users = Array.from({ length: count }, (_, i) => simUserId(i + 1));
  const subjects = users.map((id) => subjectIdFor(id));

  // Always clear first (up to 2000 possible sim subjects) so reruns are idempotent.
  await clear(Array.from({ length: 2000 }, (_, i) => subjectIdFor(simUserId(i + 1))));
  if (arg('clear')) return;

  const provider = getFlagProvider();
  const live = provider.configured;
  const mirror = live && Boolean(arg('mirror-flagsmith'));
  console.log(`Seeding ${count} simulated patients — assignment via ${live ? 'Flagsmith (live)' : 'offline hash split'}, Flagsmith event mirroring ${mirror ? 'ON' : 'off'}.`); // toolkit:allow

  const now = Date.now();
  const windowMs = 7 * 24 * 3600 * 1000;
  const traits = buildTraits({ role: 'PATIENT', platform: 'web', isSynthetic: true });
  const tally = { A: 0, B: 0, skipped: 0 };

  for (let i = 0; i < count; i++) {
    const subjectId = subjects[i];

    let variant: Variant | null;
    let source: string;
    if (live) {
      const flag = (await provider.getIdentityFlags(subjectId, traits))[EXP.featureName];
      if (flag.source !== 'FLAGSMITH' || !flag.enabled || flag.inExperiment === false) {
        tally.skipped++;
        continue;
      }
      variant = normalizeVariant(flag.value) ?? normalizeVariant(flag.variant);
      source = 'SIM_FLAGSMITH';
    } else {
      variant = createHash('sha256').update(subjectId).digest()[0] % 2 === 0 ? 'A' : 'B';
      source = 'SIMULATED';
    }
    if (!variant) {
      tally.skipped++;
      continue;
    }
    tally[variant]++;

    const b = BEHAVIOUR[variant];
    // Leave 30 min of headroom so every simulated event is in the past.
    const assignedAt = new Date(now - 30 * 60 * 1000 - windowMs * rand());
    await prisma.experimentAssignment.create({
      data: { experimentKey: EXP.key, experimentVersion: EXP.version, subjectId, variant, source, inExperiment: true, isSynthetic: true, assignedAt },
    });
    if (rand() > b.exposure) continue;

    const events: { eventName: string; at: number; durationMs?: number; properties?: Record<string, string | number> }[] = [];
    const exposedAt = assignedAt.getTime() + 1500 + rand() * 3000;
    const category = CATEGORIES[Math.floor(rand() * CATEGORIES.length)];
    events.push({ eventName: 'exposure', at: exposedAt, properties: { surface: variant === 'A' ? 'table' : 'guided_card' } });
    events.push({ eventName: 'report_list_viewed', at: exposedAt + 200, properties: { resultCount: 1 + Math.floor(rand() * 8) } });
    if (rand() < b.search) events.push({ eventName: 'report_search_used', at: exposedAt + 4000 + rand() * 20000 });

    let cursor = exposedAt;
    if (rand() < b.failure) {
      cursor += 5000 + rand() * 30000;
      events.push({ eventName: 'report_access_failed', at: cursor, properties: { reason: FAILURE_REASONS[Math.floor(rand() * FAILURE_REASONS.length)], category } });
    }
    if (rand() < b.completion) {
      // Log-normal around the variant's median, clamped to 5 s – 15 min.
      const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
      const seconds = Math.min(900, Math.max(5, b.medianSeconds * Math.exp(0.55 * z)));
      const doneAt = Math.max(cursor + 2000, exposedAt + seconds * 1000);
      events.push({ eventName: 'report_access_started', at: doneAt - 800, properties: { category, surface: variant === 'A' ? 'table' : 'inline_preview' } });
      events.push({ eventName: 'report_access_completed', at: doneAt, durationMs: Math.round(doneAt - exposedAt), properties: { category, source: 'LAB' } });
    }

    for (const e of events) {
      const dedupeKey =
        e.eventName === 'exposure' ? `${EXP.key}:${EXP.version}:${subjectId}:exposure` : `${EXP.key}:${EXP.version}:${subjectId}:${e.eventName}:${randomUUID()}`;
      await prisma.experimentEvent.create({
        data: {
          experimentKey: EXP.key,
          experimentVersion: EXP.version,
          subjectId,
          variant,
          eventName: e.eventName,
          dedupeKey,
          durationMs: e.durationMs,
          properties: e.properties ? JSON.stringify(e.properties) : undefined,
          isSynthetic: true,
          occurredAt: new Date(e.at),
        },
      });
      if (mirror) {
        const metadata = { experiment_key: EXP.key, experiment_version: EXP.version, variant, synthetic: true, simulated: true };
        if (e.eventName === 'exposure') provider.trackExposure(EXP.featureName, subjectId, variant, metadata);
        else provider.trackEvent(e.eventName, subjectId, metadata);
      }
    }
  }

  console.log(`Done. Variant A: ${tally.A}, Variant B: ${tally.B}, skipped (not enrolled / flag off): ${tally.skipped}.`); // toolkit:allow
  console.log('View under Experiments → "Synthetic / demo". These numbers are simulated, not real results.'); // toolkit:allow
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeFlagProvider(); // flushes queued Flagsmith events
    await prisma.$disconnect();
  });
