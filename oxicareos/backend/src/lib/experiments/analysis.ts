import { ExperimentDefinition, Variant } from './registry';

/**
 * Pure analysis of experiment data. No I/O, so it is unit-tested directly.
 *
 * Population: subjects with a tracked assignment. Rates use EXPOSED subjects as the
 * denominator (intent-to-treat on exposure), and a conversion only counts when it happened
 * at or after that subject's first exposure.
 */

export interface AssignmentRow {
  subjectId: string;
  variant: string;
  assignedAt: Date;
}

export interface EventRow {
  subjectId: string;
  variant: string;
  eventName: string;
  occurredAt: Date;
}

export interface VariantStats {
  variant: Variant;
  label: string;
  assigned: number;
  exposed: number;
  converted: number;
  conversionRate: number | null;
  subjectsWithFailure: number;
  failureRate: number | null;
  failureEvents: number;
  accessStartedEvents: number;
  /** Median time from first exposure to first completed report access, in ms. */
  medianTimeToAccessMs: number | null;
  p75TimeToAccessMs: number | null;
  searchUsers: number;
}

export interface Comparison {
  absoluteDifference: number | null; // B − A, in proportion units
  relativeLift: number | null; // (B − A) / A
  zScore: number | null;
  pValue: number | null;
  ci95: [number, number] | null; // for B − A
  significant: boolean;
  sampleSufficient: boolean;
}

export interface ExperimentResults {
  variants: Record<Variant, VariantStats>;
  comparison: Comparison;
  interpretation: string;
  firstAssignmentAt: Date | null;
  lastEventAt: Date | null;
  durationDays: number | null;
}

const VARIANTS: Variant[] = ['A', 'B'];

export function analyzeExperiment(
  exp: ExperimentDefinition,
  assignments: AssignmentRow[],
  events: EventRow[],
  now: Date = new Date(),
): ExperimentResults {
  const firstExposure = new Map<string, Date>();
  for (const e of events) {
    if (e.eventName !== 'exposure') continue;
    const prev = firstExposure.get(e.subjectId);
    if (!prev || e.occurredAt < prev) firstExposure.set(e.subjectId, e.occurredAt);
  }

  const variants = {} as Record<Variant, VariantStats>;
  for (const v of VARIANTS) {
    const assigned = assignments.filter((a) => a.variant === v);
    const exposedIds = assigned.map((a) => a.subjectId).filter((id) => firstExposure.has(id));
    const exposedSet = new Set(exposedIds);
    const vEvents = events.filter((e) => e.variant === v && exposedSet.has(e.subjectId));

    const firstCompletion = new Map<string, Date>();
    const failedSubjects = new Set<string>();
    const searchSubjects = new Set<string>();
    let failureEvents = 0;
    let startedEvents = 0;

    for (const e of vEvents) {
      const exposedAt = firstExposure.get(e.subjectId)!;
      if (e.occurredAt < exposedAt) continue;
      if (e.eventName === exp.primaryEvent) {
        const prev = firstCompletion.get(e.subjectId);
        if (!prev || e.occurredAt < prev) firstCompletion.set(e.subjectId, e.occurredAt);
      } else if (e.eventName === 'report_access_failed') {
        failureEvents++;
        failedSubjects.add(e.subjectId);
      } else if (e.eventName === 'report_access_started') {
        startedEvents++;
      } else if (e.eventName === 'report_search_used') {
        searchSubjects.add(e.subjectId);
      }
    }

    const times = [...firstCompletion.entries()]
      .map(([id, at]) => at.getTime() - firstExposure.get(id)!.getTime())
      .sort((a, b) => a - b);

    const exposed = exposedIds.length;
    variants[v] = {
      variant: v,
      label: exp.variants[v].label,
      assigned: assigned.length,
      exposed,
      converted: firstCompletion.size,
      conversionRate: exposed ? firstCompletion.size / exposed : null,
      subjectsWithFailure: failedSubjects.size,
      failureRate: exposed ? failedSubjects.size / exposed : null,
      failureEvents,
      accessStartedEvents: startedEvents,
      medianTimeToAccessMs: quantile(times, 0.5),
      p75TimeToAccessMs: quantile(times, 0.75),
      searchUsers: searchSubjects.size,
    };
  }

  const comparison = compareProportions(
    variants.A.converted,
    variants.A.exposed,
    variants.B.converted,
    variants.B.exposed,
    exp.minSamplePerVariant,
  );

  const firstAssignmentAt = assignments.length
    ? new Date(Math.min(...assignments.map((a) => a.assignedAt.getTime())))
    : null;
  const lastEventAt = events.length ? new Date(Math.max(...events.map((e) => e.occurredAt.getTime()))) : null;

  return {
    variants,
    comparison,
    interpretation: interpret(exp, variants, comparison),
    firstAssignmentAt,
    lastEventAt,
    durationDays: firstAssignmentAt ? (now.getTime() - firstAssignmentAt.getTime()) / 86_400_000 : null,
  };
}

export function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo));
}

/** Two-sided two-proportion z-test (pooled SE) with an unpooled 95% CI for B − A. */
export function compareProportions(
  convA: number,
  nA: number,
  convB: number,
  nB: number,
  minSample: number,
): Comparison {
  const sampleSufficient = nA >= minSample && nB >= minSample;
  if (!nA || !nB) {
    return { absoluteDifference: null, relativeLift: null, zScore: null, pValue: null, ci95: null, significant: false, sampleSufficient };
  }
  const pA = convA / nA;
  const pB = convB / nB;
  const diff = pB - pA;
  const pooled = (convA + convB) / (nA + nB);
  const sePooled = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
  const seUnpooled = Math.sqrt((pA * (1 - pA)) / nA + (pB * (1 - pB)) / nB);
  const z = sePooled > 0 ? diff / sePooled : null;
  const pValue = z === null ? null : 2 * (1 - normalCdf(Math.abs(z)));
  const ci95: [number, number] | null = seUnpooled > 0 ? [diff - 1.96 * seUnpooled, diff + 1.96 * seUnpooled] : null;
  return {
    absoluteDifference: diff,
    relativeLift: pA > 0 ? diff / pA : null,
    zScore: z,
    pValue,
    ci95,
    significant: sampleSufficient && pValue !== null && pValue < 0.05,
    sampleSufficient,
  };
}

/** Standard normal CDF via the Abramowitz–Stegun 7.1.26 erf approximation (|error| < 1.5e-7). */
export function normalCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * (Math.abs(x) / Math.SQRT2));
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function interpret(exp: ExperimentDefinition, v: Record<Variant, VariantStats>, c: Comparison): string {
  const { A, B } = v;
  if (!A.exposed && !B.exposed) return 'No exposures recorded yet. No conclusion can be drawn.';
  if (!c.sampleSufficient) {
    return (
      `Insufficient data: ${A.exposed} exposed in A and ${B.exposed} in B. ` +
      `At least ${exp.minSamplePerVariant} exposed users per variant are required before interpreting results. ` +
      'Observed rates below are descriptive only.'
    );
  }
  const diff = c.absoluteDifference!;
  const ci = c.ci95 ? ` (95% CI ${pct(c.ci95[0])} to ${pct(c.ci95[1])})` : '';
  const p = c.pValue !== null ? `p = ${c.pValue.toFixed(4)}` : 'p unavailable';
  if (c.significant) {
    const dir = diff > 0 ? 'higher' : 'lower';
    const verdict = diff > 0 ? 'supports' : 'contradicts';
    return (
      `Variant B (${B.label}) completion rate is ${pct(Math.abs(diff))} points ${dir} than A${ci}, ${p}. ` +
      `This ${verdict} the hypothesis at α = 0.05.`
    );
  }
  return (
    `No statistically significant difference in report access completion between variants: ` +
    `difference ${pct(diff)}${ci}, ${p}. The hypothesis is not supported by the data so far.`
  );
}
