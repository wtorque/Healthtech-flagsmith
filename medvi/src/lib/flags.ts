// Feature flags and experiments, served by Flagsmith.
//
// Privacy: Flagsmith only ever receives a random anonymous id, flag names and
// event names. Never put report text, names or any health data in an event.
//
// Safety: flags may switch features on or off, or pick between two layouts of
// the same content. They never decide medicine interactions or emergency
// advice: those rules stay in code and in data/interactions.json.

// Naming convention: exp_ = A/B experiment, release_ = feature rollout,
// ops_ = operational switch.
export const FLAG = {
  layout: 'exp_result_layout',
  // ON means AI explanations are paused. A missing flag means AI keeps running.
  aiPaused: 'ops_ai_paused',
  chat: 'release_symptom_chat',
  interpreter: 'release_doctor_interpreter',
  dashboard: 'release_hospital_dashboard',
  compare: 'release_report_compare',
} as const;

export const LAYOUT = { summaryFirst: 'summary_first', urgencyFirst: 'urgency_first' } as const;
export const EVENT = { doctorSummary: 'doctor_summary_clicked', chatStarted: 'symptom_chat_started', interpreterStarted: 'interpreter_started' } as const;

// The client-side environment key is public by design (it ships in every
// browser bundle). Override it per deployment with VITE_FLAGSMITH_ENVIRONMENT_KEY.
export const ENVIRONMENT_KEY: string =
  import.meta.env.VITE_FLAGSMITH_ENVIRONMENT_KEY || 'ng8ZpcL3ZmMEMcCYKTDu57';

// Used until Flagsmith answers and whenever it cannot be reached, so the app
// always works without Flagsmith: the control layout, AI running, new features off.
export const DEFAULT_FLAGS = {
  [FLAG.layout]: { enabled: true, value: LAYOUT.summaryFirst },
  [FLAG.aiPaused]: { enabled: false, value: '' },
  [FLAG.chat]: { enabled: false, value: '' },
  [FLAG.interpreter]: { enabled: false, value: '' },
  [FLAG.dashboard]: { enabled: false, value: '' },
  [FLAG.compare]: { enabled: false, value: '' },
};

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;
const STORAGE_KEY = 'anon_visitor_id';

function defaultStore(): KeyValueStore | null {
  try { return window.localStorage; } catch { return null; }
}

// A random id that stays the same on this device so a visitor sees the same
// version of an experiment every time. It identifies nobody.
export function anonymousId(store: KeyValueStore | null = defaultStore()): string {
  try {
    const saved = store?.getItem(STORAGE_KEY);
    if (saved) return saved;
  } catch { /* storage blocked: fall through to a fresh id */ }
  const id = `anon_${globalThis.crypto.randomUUID()}`;
  try { store?.setItem(STORAGE_KEY, id); } catch { /* keep the id for this visit only */ }
  return id;
}
