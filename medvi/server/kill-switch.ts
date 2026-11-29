// Server-side `ops_ai_paused`: the browser flag alone cannot stop a direct API call.
// Evaluated with Flagsmith local evaluation (the environment document is polled every 10 s).
// If no key is set or Flagsmith cannot be reached, AI keeps running, the same default as the browser.
// This gate covers AI calls only: medicine checks, masking and emergency advice never depend on it.
import type { RequestHandler, Request } from 'express';
import { DefaultFlag, Flagsmith } from '@flagsmith/nodejs';

export const AI_PAUSED_MESSAGE = 'AI features are temporarily paused by operations. Offline medicine safety checks remain active.';

export type PausedCheck = () => Promise<boolean>;

export function flagsmithPausedCheck(environmentKey = process.env.FLAGSMITH_SERVER_KEY): PausedCheck {
  if (!environmentKey) {
    console.warn('WARNING: FLAGSMITH_SERVER_KEY is not set. ops_ai_paused is NOT enforced on the AI endpoints.');
    return async () => false;
  }
  const client = new Flagsmith({
    environmentKey,
    apiUrl: process.env.FLAGSMITH_API_URL || undefined,
    enableLocalEvaluation: environmentKey.startsWith('ser.'),
    environmentRefreshIntervalSeconds: 10,
    requestTimeoutSeconds: 3,
    retries: 1,
    defaultFlagHandler: () => new DefaultFlag(null, false),
  });
  return async () => (await client.getEnvironmentFlags()).isFeatureEnabled('ops_ai_paused');
}

/** `allow` lets a request through even while paused (used for emergency wording, which never calls the AI). */
export function createKillSwitch(isPaused: PausedCheck) {
  return (allow?: (req: Request) => boolean): RequestHandler =>
    async (req, res, next) => {
      let paused = false;
      try {
        paused = await isPaused();
      } catch {
        // Flagsmith unreachable: fail open. No details are logged.
      }
      if (!paused || allow?.(req)) { next(); return; }
      req.body = undefined;
      res.status(503).json({ error: 'AI_PAUSED', code: 'AI_PAUSED', message: AI_PAUSED_MESSAGE });
    };
}
