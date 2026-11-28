import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { flagsForUser, FlagUser } from '../flagsmith/evaluate';
import { ExperimentDefinition, normalizeVariant, Variant } from './registry';

export type AssignmentReason =
  | 'ASSIGNED' // new or existing tracked assignment
  | 'INELIGIBLE' // role not part of the experiment
  | 'INACTIVE' // flag disabled in Flagsmith: experiment stopped
  | 'NOT_ENROLLED' // Flagsmith experiment rollout excludes this identity
  | 'FLAGSMITH_UNAVAILABLE' // no Flagsmith answer and no stored assignment
  | 'MISCONFIGURED'; // flag value is not a known variant

export interface AssignmentResult {
  experimentKey: string;
  version: number;
  variant: Variant;
  /** True when exposures and conversions for this user count toward results. */
  tracked: boolean;
  reason: AssignmentReason;
  source: 'FLAGSMITH' | 'STORED' | 'DEFAULT';
}

/**
 * Resolves the variant a user sees.
 *
 * Stability: the first tracked assignment is persisted and always reused, so a user keeps
 * their variant across sessions and devices even if Flagsmith percentages are edited
 * mid-experiment or Flagsmith is briefly unreachable.
 *
 * Safety: whenever no trustworthy assignment exists, the user gets the control experience
 * and nothing they do is counted.
 */
export async function resolveAssignment(
  exp: ExperimentDefinition,
  user: FlagUser,
  platform?: string,
): Promise<AssignmentResult> {
  const base = { experimentKey: exp.key, version: exp.version };
  const untracked = (reason: AssignmentReason): AssignmentResult => ({
    ...base,
    variant: exp.control,
    tracked: false,
    reason,
    source: 'DEFAULT',
  });

  if (!exp.eligibleRoles.includes(user.role)) return untracked('INELIGIBLE');

  const { subjectId, flags } = await flagsForUser(user, platform);
  const flag = flags[exp.featureName];

  // An explicit "off" from Flagsmith stops the experiment for everyone.
  if (flag.source === 'FLAGSMITH' && !flag.enabled) return untracked('INACTIVE');

  const existing = await prisma.experimentAssignment.findUnique({
    where: { experimentKey_experimentVersion_subjectId: { experimentKey: exp.key, experimentVersion: exp.version, subjectId } },
  });
  if (existing && existing.inExperiment) {
    return { ...base, variant: existing.variant as Variant, tracked: true, reason: 'ASSIGNED', source: 'STORED' };
  }

  if (flag.source !== 'FLAGSMITH') return untracked('FLAGSMITH_UNAVAILABLE');
  if (flag.inExperiment === false) return untracked('NOT_ENROLLED');

  const variant = normalizeVariant(flag.value) ?? normalizeVariant(flag.variant);
  if (!variant) {
    console.warn(`[Experiments] ${exp.key}: Flagsmith value ${JSON.stringify(flag.value)} is not a known variant.`);
    return untracked('MISCONFIGURED');
  }

  try {
    await prisma.experimentAssignment.create({
      data: {
        experimentKey: exp.key,
        experimentVersion: exp.version,
        subjectId,
        variant,
        source: 'FLAGSMITH',
        inExperiment: true,
        isSynthetic: Boolean(user.isSynthetic),
      },
    });
    return { ...base, variant, tracked: true, reason: 'ASSIGNED', source: 'FLAGSMITH' };
  } catch (error) {
    // Two concurrent first requests: the other one won. Use its row so both agree.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const winner = await prisma.experimentAssignment.findUniqueOrThrow({
        where: { experimentKey_experimentVersion_subjectId: { experimentKey: exp.key, experimentVersion: exp.version, subjectId } },
      });
      return { ...base, variant: winner.variant as Variant, tracked: true, reason: 'ASSIGNED', source: 'STORED' };
    }
    throw error;
  }
}
