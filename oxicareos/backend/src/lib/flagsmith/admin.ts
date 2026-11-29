/**
 * Flagsmith ADMIN REST API client for the Mission Control panel. This is the only runtime code
 * that holds a key able to CHANGE flags; evaluation stays in client.ts with the server key.
 * The key is read from the environment and never appears in responses, errors or logs.
 */

export interface ControlFlag {
  name: string;
  description: string;
  featureId: number;
  featureStateId: number;
  enabled: boolean;
  value: string | null;
}

export interface FlagChange {
  enabled?: boolean;
  value?: string | null;
}

/** Failure with an HTTP status and a message that is safe to show an administrator. */
export class FlagControlError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'FlagControlError';
  }
}

type Scalar = string | number | boolean | null;
interface RawFeature { id: number; name: string; description?: string | null; type?: string }
interface RawState {
  id: number;
  feature: number;
  enabled: boolean;
  feature_state_value: Scalar;
  identity?: unknown;
  feature_segment?: unknown;
  version?: number | null;
  updated_at?: string;
  multivariate_feature_state_values?: { multivariate_feature_option: number; percentage_allocation: number }[];
}

function config() {
  const base = (process.env.FLAGSMITH_API_BASE || 'https://api.flagsmith.com/api/v1').replace(/\/+$/, '');
  const key = process.env.FLAGSMITH_MASTER_API_KEY;
  const projectId = process.env.FLAGSMITH_PROJECT_ID;
  const envKey = process.env.FLAGSMITH_ENV_KEY;
  const missing = [
    !key && 'FLAGSMITH_MASTER_API_KEY',
    !projectId && 'FLAGSMITH_PROJECT_ID',
    !envKey && 'FLAGSMITH_ENV_KEY',
  ].filter(Boolean);
  if (missing.length) throw new FlagControlError(503, `Flag control is not configured. Set ${missing.join(', ')}.`);
  if (!/^\d+$/.test(projectId!) || !/^[A-Za-z0-9]+$/.test(envKey!)) {
    throw new FlagControlError(503, 'FLAGSMITH_PROJECT_ID or FLAGSMITH_ENV_KEY has an invalid format.');
  }
  // Personal account tokens are 40 hex characters; organisation master keys use "Api-Key".
  const scheme = /^[0-9a-f]{40}$/i.test(key!) ? 'Token' : 'Api-Key';
  if (!/^https:\/\//i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(`${base}/`)) {
    throw new FlagControlError(503, 'FLAGSMITH_API_BASE must use https.');
  }
  return { base, auth: `${scheme} ${key}`, projectId: projectId!, envKey: envKey! };
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { base, auth } = config();
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new FlagControlError(502, 'Flagsmith could not be reached.');
  }
  if (!res.ok) {
    console.error(`[FlagControl] ${method} ${path.split('?')[0]} -> ${res.status}`);
    const reason =
      res.status === 401 || res.status === 403
        ? 'Flagsmith rejected the admin key.'
        : res.status === 429
          ? 'Flagsmith rate limit reached. Try again shortly.'
          : `Flagsmith refused the request (${res.status}).`;
    throw new FlagControlError(res.status === 429 ? 429 : 502, reason);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

const rows = <T>(body: T[] | { results?: T[] }): T[] => (Array.isArray(body) ? body : (body.results ?? []));

const asText = (v: Scalar | undefined): string | null => (v === null || v === undefined || v === '' ? null : String(v));

/** The environment default of each feature (no identity or segment override), newest version. */
function defaultStates(states: RawState[]): Map<number, RawState> {
  const out = new Map<number, RawState>();
  for (const s of states) {
    if (s.identity || s.feature_segment) continue;
    const seen = out.get(s.feature);
    const newer = !seen || (s.version ?? 0) > (seen.version ?? 0) || ((s.version ?? 0) === (seen.version ?? 0) && (s.updated_at ?? '') > (seen.updated_at ?? ''));
    if (newer) out.set(s.feature, s);
  }
  return out;
}

async function load() {
  const { projectId, envKey } = config();
  const [features, states] = await Promise.all([
    call<RawFeature[] | { results: RawFeature[] }>('GET', `/projects/${projectId}/features/?page_size=100`),
    call<RawState[] | { results: RawState[] }>('GET', `/environments/${envKey}/featurestates/?page_size=100`),
  ]);
  return { features: rows(features), states: defaultStates(rows(states)) };
}

const toFlag = (f: RawFeature, s: RawState): ControlFlag => ({
  name: f.name,
  description: f.description ?? '',
  featureId: f.id,
  featureStateId: s.id,
  enabled: s.enabled,
  value: asText(s.feature_state_value),
});

export async function listFlags(): Promise<ControlFlag[]> {
  const { features, states } = await load();
  return features
    .flatMap((f) => {
      const s = states.get(f.id);
      return s ? [toFlag(f, s)] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Keeps the existing value type when the new text still fits it. */
function typedValue(next: string | null, current: Scalar) {
  if (next === null) return { type: 'unicode', string_value: '' };
  if (typeof current === 'number' && /^-?\d{1,9}$/.test(next)) return { type: 'int', integer_value: Number(next) };
  if (typeof current === 'boolean' && (next === 'true' || next === 'false')) return { type: 'bool', boolean_value: next === 'true' };
  return { type: 'unicode', string_value: next };
}

export async function updateFlag(name: string, change: FlagChange): Promise<ControlFlag & { before: { enabled: boolean; value: string | null } }> {
  const { envKey } = config();
  const { features, states } = await load();
  const feature = features.find((f) => f.name === name);
  const state = feature && states.get(feature.id);
  if (!feature || !state) throw new FlagControlError(404, `No flag named "${name}" in this Flagsmith project.`);

  const enabled = change.enabled ?? state.enabled;
  const setsValue = change.value !== undefined;
  const value = setsValue ? (change.value ?? null) : asText(state.feature_state_value);

  const environment = await call<{ id: number; use_v2_feature_versioning?: boolean }>('GET', `/environments/${envKey}/`);
  if (environment.use_v2_feature_versioning) {
    // v2 versioning rejects direct edits: publish a new version of the environment default.
    const current = state.feature_state_value;
    await call('POST', `/environments/${environment.id}/features/${feature.id}/versions/`, {
      publish_immediately: true,
      feature_states_to_update: [
        {
          feature_segment: null,
          enabled,
          feature_state_value: setsValue ? typedValue(value, current) : typedValue(asText(current), current),
          // Experiments keep their traffic split.
          multivariate_feature_state_values: (state.multivariate_feature_state_values ?? []).map((m) => ({
            multivariate_feature_option: m.multivariate_feature_option,
            percentage_allocation: m.percentage_allocation,
          })),
        },
      ],
      feature_states_to_create: [],
      segment_ids_to_delete_overrides: [],
    });
  } else {
    await call('PATCH', `/environments/${envKey}/featurestates/${state.id}/`, {
      ...(change.enabled !== undefined && { enabled }),
      ...(setsValue && { feature_state_value: value }),
    });
  }

  // A v2 publish creates a new feature state id; read it back (fall back to what was written).
  const after = await load().then((r) => r.states.get(feature.id)).catch(() => undefined);
  return { ...toFlag(feature, after ?? state), enabled, value, before: { enabled: state.enabled, value: asText(state.feature_state_value) } };
}
