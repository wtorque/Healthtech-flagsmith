import { DefaultFlag, Flagsmith } from '@flagsmith/nodejs';
import { FEATURES, FEATURE_NAMES, FeatureName } from './features';
import { Traits, sanitizeTraits } from './traits';

/**
 * Single entry point to Flagsmith for the whole backend. No other module imports the SDK.
 *
 * Evaluation is server-side with the server key (FLAGSMITH_SERVER_KEY), which never reaches
 * the browser. The browser receives already-evaluated flags from GET /api/v1/features.
 */

export type FlagSource = 'FLAGSMITH' | 'FALLBACK';

export interface EvaluatedFlag {
  enabled: boolean;
  value: string | number | boolean | null;
  /** Multivariate variant key Flagsmith bucketed this identity into, if any. */
  variant?: string;
  /** Set when a Flagsmith experiment runs on the feature: whether this identity is enrolled. */
  inExperiment?: boolean;
  source: FlagSource;
}

export type EvaluatedFlags = Record<FeatureName, EvaluatedFlag>;

export interface FlagProvider {
  readonly configured: boolean;
  getIdentityFlags(subjectId: string, traits: Traits): Promise<EvaluatedFlags>;
  /** Environment defaults, without any identity or segment overrides. */
  getEnvironmentFlags(): Promise<EvaluatedFlags>;
  trackExposure(feature: FeatureName, subjectId: string, value: string, metadata: Record<string, unknown>): void;
  trackEvent(event: string, subjectId: string, metadata: Record<string, unknown>): void;
}

export function fallbackFlags(): EvaluatedFlags {
  const out = {} as EvaluatedFlags;
  for (const name of FEATURE_NAMES) {
    out[name] = { enabled: FEATURES[name].fallbackEnabled, value: null, source: 'FALLBACK' };
  }
  return out;
}

class FlagsmithProvider implements FlagProvider {
  readonly configured: boolean;
  private client?: Flagsmith;
  private eventsEnabled: boolean;
  private cache = new Map<string, { at: number; flags: EvaluatedFlags }>();
  private ttlMs: number;

  constructor() {
    const environmentKey = process.env.FLAGSMITH_SERVER_KEY;
    this.configured = Boolean(environmentKey);
    this.eventsEnabled = this.configured && process.env.FLAGSMITH_ENABLE_EVENTS !== 'false';
    this.ttlMs = Number(process.env.FLAGSMITH_CACHE_TTL_SECONDS ?? 15) * 1000;

    if (!environmentKey) {
      console.warn('[Flagsmith] FLAGSMITH_SERVER_KEY not set — every flag uses its fallback value.');
      return;
    }
    if (!environmentKey.startsWith('ser.')) {
      console.warn('[Flagsmith] FLAGSMITH_SERVER_KEY should be a server-side key (starts with "ser.").');
    }

    this.client = new Flagsmith({
      environmentKey,
      apiUrl: process.env.FLAGSMITH_API_URL || undefined,
      requestTimeoutSeconds: Number(process.env.FLAGSMITH_TIMEOUT_SECONDS ?? 3),
      retries: 1,
      enableEvents: this.eventsEnabled,
      defaultFlagHandler: (name: string) =>
        new DefaultFlag(null, name in FEATURES ? FEATURES[name as FeatureName].fallbackEnabled : false),
    });
  }

  async getIdentityFlags(subjectId: string, traits: Traits): Promise<EvaluatedFlags> {
    if (!this.client) return fallbackFlags();

    const cached = this.cache.get(subjectId);
    if (cached && Date.now() - cached.at < this.ttlMs) return cached.flags;

    try {
      const flags = await this.client.getIdentityFlags(subjectId, sanitizeTraits(traits));
      const out = {} as EvaluatedFlags;
      for (const name of FEATURE_NAMES) {
        const flag = flags.getFlag(name) as {
          enabled: boolean;
          value: string | number | boolean | null | undefined;
          isDefault: boolean;
          variant?: string;
          experiment?: { inExperiment: boolean };
        };
        out[name] = {
          enabled: flag.enabled,
          value: flag.value ?? null,
          variant: flag.variant,
          inExperiment: flag.experiment?.inExperiment,
          source: flag.isDefault ? 'FALLBACK' : 'FLAGSMITH',
        };
      }
      this.cache.set(subjectId, { at: Date.now(), flags: out });
      return out;
    } catch (error) {
      console.error('[Flagsmith] evaluation failed, using fallbacks:', (error as Error).message);
      return fallbackFlags();
    }
  }

  private envCache?: { at: number; flags: EvaluatedFlags };
  private lastGoodEnv?: EvaluatedFlags;

  async getEnvironmentFlags(): Promise<EvaluatedFlags> {
    if (!this.client) return fallbackFlags();
    // Public pages read environment flags on every request; cache them like identity flags.
    if (this.envCache && Date.now() - this.envCache.at < this.ttlMs) return this.envCache.flags;
    try {
      const flags = await this.client.getEnvironmentFlags();
      const out = {} as EvaluatedFlags;
      for (const name of FEATURE_NAMES) {
        const flag = flags.getFlag(name);
        out[name] = { enabled: flag.enabled, value: flag.value ?? null, source: flag.isDefault ? 'FALLBACK' : 'FLAGSMITH' };
      }
      this.envCache = { at: Date.now(), flags: out };
      this.lastGoodEnv = out;
      return out;
    } catch (error) {
      console.error('[Flagsmith] environment evaluation failed:', (error as Error).message);
      // Outage: keep the last flags we saw (or fallbacks), and cache that so every public request
      // does not wait for the timeout again.
      const flags = this.lastGoodEnv ?? fallbackFlags();
      this.envCache = { at: Date.now(), flags };
      return flags;
    }
  }

  trackExposure(feature: FeatureName, subjectId: string, value: string, metadata: Record<string, unknown>): void {
    if (!this.client || !this.eventsEnabled) return;
    try {
      this.client.trackExposureEvent(feature, { identifier: subjectId, value, metadata });
    } catch (error) {
      console.error('[Flagsmith] trackExposureEvent failed:', (error as Error).message);
    }
  }

  trackEvent(event: string, subjectId: string, metadata: Record<string, unknown>): void {
    if (!this.client || !this.eventsEnabled) return;
    try {
      this.client.trackEvent(event, { identifier: subjectId, metadata });
    } catch (error) {
      console.error('[Flagsmith] trackEvent failed:', (error as Error).message);
    }
  }

  async close(): Promise<void> {
    await this.client?.close(2000);
  }
}

let provider: FlagProvider | undefined;

export function getFlagProvider(): FlagProvider {
  if (!provider) provider = new FlagsmithProvider();
  return provider;
}

/** Test hook: swap in a fake provider. */
export function setFlagProvider(p: FlagProvider | undefined): void {
  provider = p;
}

export async function closeFlagProvider(): Promise<void> {
  if (provider instanceof FlagsmithProvider) await provider.close();
}
