import { randomBytes } from 'crypto';

/**
 * Human-readable record code such as `ORD-2026-7KQ2MX`.
 * Random rather than count()+1, so concurrent creates cannot collide on the unique column.
 */
export function generateCode(prefix: string): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = randomBytes(6);
  let suffix = '';
  for (const b of bytes) suffix += alphabet[b % alphabet.length];
  return `${prefix}-${new Date().getFullYear()}-${suffix}`;
}
