import { createHmac } from 'crypto';

/**
 * Pseudonymous, stable identifier for a user. Used as the Flagsmith identity and as the
 * experiment subject. The raw user ID never leaves OxicareOS.
 *
 * Stable across sessions and devices (same user → same subject), so assignment is sticky.
 */
export function subjectIdFor(userId: string): string {
  const secret = process.env.FLAGSMITH_IDENTITY_SALT || process.env.JWT_SECRET;
  if (!secret) throw new Error('FLAGSMITH_IDENTITY_SALT (or JWT_SECRET) must be set');
  return 'sub_' + createHmac('sha256', secret).update(`oxicare:${userId}`).digest('hex').slice(0, 32);
}
