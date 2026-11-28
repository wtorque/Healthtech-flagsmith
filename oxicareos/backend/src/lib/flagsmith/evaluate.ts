import { Request, Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware';
import { EvaluatedFlags, getFlagProvider } from './client';
import { FeatureName } from './features';
import { subjectIdFor } from './subject';
import { buildTraits } from './traits';

export interface FlagUser {
  id: string;
  role: string;
  isSynthetic?: boolean;
}

/** Platform comes from a client header but is validated against an allowlist in buildTraits. */
export function platformOf(req: Request): string | undefined {
  const header = req.get('x-client-platform');
  return header ? header.toLowerCase() : undefined;
}

export async function flagsForUser(user: FlagUser, platform?: string): Promise<{ subjectId: string; flags: EvaluatedFlags }> {
  const subjectId = subjectIdFor(user.id);
  const traits = buildTraits({ role: user.role, platform, isSynthetic: Boolean(user.isSynthetic) });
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
