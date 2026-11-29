import { Request } from 'express';
import { prisma } from './prisma';

/**
 * Records who did what to which record. Values are limited to identifiers and status
 * changes — never clinical content — so the audit log does not become a second copy of PHI.
 * Failures are logged and swallowed: auditing must not break the request.
 */
export async function audit(
  req: Request & { user?: { id: string } },
  action: string,
  entity: string,
  entityId?: string,
  newValues?: Record<string, string | number | boolean | null>,
  category: 'CLINICAL' | 'CLINICAL_CONSENT' | 'AUTH' = 'CLINICAL',
): Promise<void> {
  if (!req.user) return;
  try {
    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        category,
        action,
        entity,
        entityId,
        newValues: newValues ? JSON.stringify(newValues) : undefined,
        ipAddress: req.ip,
        userAgent: req.get('user-agent')?.slice(0, 255),
      },
    });
  } catch (error) {
    console.error('[Audit] failed to record', action, entity, (error as Error).message);
  }
}
