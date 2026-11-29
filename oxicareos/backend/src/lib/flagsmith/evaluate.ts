import { Request, Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware';
import { EvaluatedFlags, getFlagProvider } from './client';
import { FeatureName } from './features';
import { subjectIdFor } from './subject';
import { buildTraits } from './traits';
import { prisma } from '../prisma';

export interface FlagUser {
  id: string;
  role: string;
  isSynthetic?: boolean;
  /** Public hospital code (staff). Looked up for doctors when not given. */
  hospitalCode?: string | null;
  preferredLang?: string | null;
}

// Doctor → hospital code, cached briefly so flag checks do not query the DB every request.
const hospitalCodeCache = new Map<string, { at: number; code: string | null }>();
async function hospitalCodeFor(user: FlagUser): Promise<string | null> {
  if (user.hospitalCode !== undefined) return user.hospitalCode;
  if (user.role !== 'DOCTOR') return null;
  const hit = hospitalCodeCache.get(user.id);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.code;
  const doctor = await prisma.doctor.findUnique({ where: { userId: user.id }, select: { hospital: { select: { code: true } } } }).catch(() => null);
  const code = doctor?.hospital?.code ?? null;
  hospitalCodeCache.set(user.id, { at: Date.now(), code });
  return code;
}

/** Platform comes from a client header but is validated against an allowlist in buildTraits. */
export function platformOf(req: Request): string | undefined {
  const header = req.get('x-client-platform');
  return header ? header.toLowerCase() : undefined;
}

export async function flagsForUser(user: FlagUser, platform?: string): Promise<{ subjectId: string; flags: EvaluatedFlags }> {
  const subjectId = subjectIdFor(user.id);
  const traits = buildTraits({
    role: user.role,
    platform,
    isSynthetic: Boolean(user.isSynthetic),
    hospitalCode: await hospitalCodeFor(user),
    preferredLang: user.preferredLang,
    authMethod: user.role === 'GUEST' ? 'guest' : 'password',
  });
  const flags = await getFlagProvider().getIdentityFlags(subjectId, traits);
  return { subjectId, flags };
}

/**
 * Rollout gate for an endpoint. Returns 404 when the feature is off for this user so a
 * disabled feature behaves as if it does not exist. This is NOT authorization: the route
 * must still apply its own role and ownership checks.
 */
export function requireFeature(feature: FeatureName) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    const { flags } = await flagsForUser(req.user, platformOf(req));
    if (!flags[feature].enabled) {
      res.status(404).json({ success: false, code: 'FEATURE_DISABLED', message: 'This feature is not available.' });
      return;
    }
    next();
  };
}
