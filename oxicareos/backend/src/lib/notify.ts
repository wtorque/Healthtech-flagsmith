import { prisma } from './prisma';

const SAFE_PATH = /^\/(?!\/)[A-Za-z0-9/_\-?=&.]*$/;

/**
 * Creates an in-app notification. Titles and messages must stay generic enough to be
 * shown on a lock screen — no results or diagnoses.
 */
export async function createNotification(
  userId: string,
  type: string,
  title: string,
  message: string,
  actionUrl?: string,
): Promise<void> {
  // Defence in depth: only plain in-app paths are stored (no scheme, host, backslash or control chars).
  const safeUrl = actionUrl && SAFE_PATH.test(actionUrl) ? actionUrl : undefined;
  try {
    await prisma.notification.create({ data: { userId, type, title, message, actionUrl: safeUrl } });
  } catch (error) {
    console.error('[Notify] failed', type, (error as Error).message);
  }
}
