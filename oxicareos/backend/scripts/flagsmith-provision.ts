import 'dotenv/config';
import { promises as fs } from 'fs';
import path from 'path';
import prisma from '../src/lib/prisma';
import { subjectIdFor } from '../src/lib/flagsmith/subject';

/**
 * One-shot Flagsmith Cloud provisioning for OxicareOS (idempotent; safe to re-run).
 *
 *   FLAGSMITH_ADMIN_API_KEY="<organisation API key>" in backend/.env, then:
 *   npm run flagsmith:provision
 *
 * Creates (or reuses): project "OxiCareOS", the 5 features from docs/flagsmith-setup.md with
 * their default states in the Development environment, the A/B 50/50 split, a server-side
 * environment key (written into backend/.env as FLAGSMITH_SERVER_KEY), and demo identity
 * overrides (Priya → B, Rajesh → A).
 *
 * The admin key can change your whole Flagsmith organisation: keep it only in backend/.env
 * (gitignored) and revoke it after the hackathon.
 */

const API = (process.env.FLAGSMITH_ADMIN_API_URL || 'https://api.flagsmith.com/api/v1').replace(/\/$/, '');
const ADMIN_KEY = process.env.FLAGSMITH_ADMIN_API_KEY;
const PROJECT_NAME = 'OxiCareOS';
const ENV_FILE = path.join(__dirname, '..', '.env');

const FEATURES = [
  { name: 'patient_report_access_experiment', type: 'MULTIVARIATE', control: 'A', variant: 'B', enabled: true, description: 'A/B experiment on report access UX (A = table, B = guided)' },
  { name: 'patient_ai_assistant', type: 'STANDARD', enabled: true, description: 'Patient AI health assistant (local model)' },
  { name: 'doctor_ai_summary', type: 'STANDARD', enabled: false, description: 'AI-generated patient summary for doctors (not built)' },
  { name: 'diagnostic_booking', type: 'STANDARD', enabled: true, description: 'Patients schedule sample collection for ordered tests' },
  { name: 'pharmacy_ordering', type: 'STANDARD', enabled: true, description: 'Patients request prescribed medicines' },
  { name: 'guest_triage_entry', type: 'STANDARD', enabled: true, description: 'Public symptom check front door' },
  { name: 'triage_ai_config', type: 'STANDARD', enabled: true, value: '{"provider":"ollama","max_guest_turns":8,"temperature":0.2}', description: 'Remote config (JSON): triage AI provider (ollama | rules_only), max guest turns, temperature' },
  { name: 'hospital_ranking_weights', type: 'STANDARD', enabled: true, value: '{"specialty":0.45,"distance":0.35,"slot":0.2,"radius_km":20}', description: 'Remote config (JSON): nearest-doctor ranking weights and search radius' },
  { name: 'triage_handoff_cta_experiment', type: 'MULTIVARIATE', control: 'book_nearest', variant: 'share_and_book', enabled: true, description: 'A/B: booking call-to-action after triage (book_nearest vs share_and_book)' },
  { name: 'ops_ai_paused', type: 'STANDARD', enabled: false, description: 'Kill switch: pause all AI. Red flags, masking and medicine rules keep working.' },
  { name: 'legacy_static_modules', type: 'STANDARD', enabled: false, description: 'Old staff pages that still show sample data (off for the demo)' },
  // MedVi bridge (OxiCareOS) and MedVi's own flags, in the same project so one panel controls both.
  { name: 'medvi_report_explainer', type: 'STANDARD', enabled: true, description: 'Embedded MedVi report explainer and translator' },
  { name: 'medvi_medicine_safety', type: 'STANDARD', enabled: true, description: 'Embedded MedVi medicine safety check' },
  { name: 'show_demo_button', type: 'STANDARD', enabled: false, description: 'Quick demo sign-in on the login page' },
  { name: 'release_report_compare', type: 'STANDARD', enabled: true, description: 'MedVi: compare two reports' },
  { name: 'release_symptom_chat', type: 'STANDARD', enabled: true, description: 'MedVi: symptom guide' },
  { name: 'release_doctor_interpreter', type: 'STANDARD', enabled: true, description: 'MedVi: doctor-patient translator' },
  { name: 'release_hospital_dashboard', type: 'STANDARD', enabled: true, description: 'MedVi: "Book Nearest Doctor on OxiCareOS" button' },
  { name: 'exp_result_layout', type: 'MULTIVARIATE', control: 'summary_first', variant: 'urgency_first', enabled: true, description: 'MedVi A/B: order of the result cards' },
] as const;

const DEMO_OVERRIDES: Record<string, 'A' | 'B'> = {
  'priya.sharma@patient.demo': 'B',
  'rajesh.kumar@patient.demo': 'A',
};

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Organisation API keys use "Api-Key"; personal account tokens (40 hex) use "Token". */
let authScheme: 'Api-Key' | 'Token' = /^[0-9a-f]{40}$/i.test(ADMIN_KEY ?? '') ? 'Token' : 'Api-Key';

async function detectAuth(): Promise<void> {
  for (const scheme of [authScheme, authScheme === 'Token' ? 'Api-Key' : 'Token'] as const) {
    const res = await fetch(`${API}/organisations/`, { headers: { Authorization: `${scheme} ${ADMIN_KEY}`, Accept: 'application/json' } });
    if (res.ok) {
      authScheme = scheme;
      return;
    }
  }
  throw new Error('Flagsmith rejected the key with both "Api-Key" and "Token" auth. Check FLAGSMITH_ADMIN_API_KEY.');
}

async function call(method: string, url: string, body?: unknown): Promise<Json> {
  const res = await fetch(url.startsWith('http') ? url : `${API}${url}`, {
    method,
    headers: { Authorization: `${authScheme} ${ADMIN_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

/** Follows DRF pagination when present. */
async function list(url: string): Promise<Json[]> {
  const out: Json[] = [];
  let next: string | null = url;
  while (next) {
    const page: Json = await call('GET', next);
    if (Array.isArray(page)) return page;
    out.push(...(page.results ?? []));
    next = page.next ?? null;
  }
  return out;
}

async function writeEnv(key: string, value: string): Promise<void> {
  let text = await fs.readFile(ENV_FILE, 'utf8');
  const line = `${key}="${value}"`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  text = re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
  await fs.writeFile(ENV_FILE, text);
}

async function main(): Promise<void> {
  if (!ADMIN_KEY) {
    console.log('Set FLAGSMITH_ADMIN_API_KEY in backend/.env (Flagsmith → Organisation Settings → API Keys).'); // toolkit:allow — CLI output
    process.exitCode = 1;
    return;
  }

  await detectAuth();
  console.log(`Authenticated (${authScheme}).`); // toolkit:allow

  // 1. Organisation + project
  const orgs = await list('/organisations/');
  if (!orgs.length) throw new Error('No organisation visible to this API key.');
  const org = orgs[0];
  console.log(`Organisation: ${org.name} (#${org.id})`); // toolkit:allow
  const projects = await list(`/projects/?organisation=${org.id}`);
  // FLAGSMITH_PROJECT_ID picks an existing project as it is: it is never renamed.
  const chosen = process.env.FLAGSMITH_PROJECT_ID;
  let project = projects.find((p) => (chosen ? String(p.id) === chosen : p.name === PROJECT_NAME));
  if (chosen && !project) throw new Error(`Project ${chosen} is not visible to this key.`);
  if (!project && projects.length) {
    // Free plan allows one project: reuse the existing one and try to rename it.
    project = projects[0];
    try {
      project = await call('PATCH', `/projects/${project.id}/`, { name: PROJECT_NAME });
    } catch {
      console.log(`Could not rename "${project.name}"; using it as is.`); // toolkit:allow
    }
  }
  if (!project) project = await call('POST', '/projects/', { name: PROJECT_NAME, organisation: org.id });
  console.log(`Project: ${project.name} (#${project.id})`); // toolkit:allow

  // 2. Development environment (created automatically with a new project)
  let envs = await list(`/environments/?project=${project.id}`);
  let dev = envs.find((e) => /^dev/i.test(e.name));
  if (!dev) {
    dev = await call('POST', '/environments/', { name: 'Development', project: project.id });
    envs = [...envs, dev];
  }
  console.log(`Environment: ${dev.name} (client key ${dev.api_key})`); // toolkit:allow

  // 3. Features
  const existing = await list(`/projects/${project.id}/features/?page_size=100`);
  for (const f of FEATURES) {
    let feature = existing.find((x) => x.name === f.name);
    const created = !feature;
    if (!feature) {
      const body: Json = { name: f.name, description: f.description, type: f.type, default_enabled: f.enabled };
      if ('value' in f && f.value) body.initial_value = f.value;
      if (f.type === 'MULTIVARIATE') {
        body.initial_value = f.control;
        body.multivariate_options = [{ type: 'unicode', string_value: f.variant, default_percentage_allocation: 50 }];
      }
      feature = await call('POST', `/projects/${project.id}/features/`, body);
      console.log(`  + created ${f.name}`); // toolkit:allow
    } else {
      console.log(`  = exists  ${f.name}`); // toolkit:allow
    }

    // Existing features: never overwrite what someone set in the dashboard.
    if (!created) continue;
    // New features: default_enabled sets the initial state. Only fix it up if it did not apply
    // (v1 versioning); v2-versioned environments reject direct PATCHes, so that is best effort.
    const states = await list(`/environments/${dev.api_key}/featurestates/?feature=${feature.id}`);
    const envState = states.find((s) => !s.identity && !s.feature_segment);
    if (envState && envState.enabled !== f.enabled) {
      await call('PATCH', `/environments/${dev.api_key}/featurestates/${envState.id}/`, { enabled: f.enabled }).catch((e: Error) =>
        console.log(`    could not set state automatically (${e.message.slice(0, 80)}); set it in the dashboard`), // toolkit:allow
      );
    }
    if (f.type === 'MULTIVARIATE' && envState) {
      const opts = await list(`/projects/${project.id}/features/${feature.id}/mv-options/`);
      const b = opts.find((o) => o.string_value === f.variant);
      const mv = (envState.multivariate_feature_state_values ?? []) as Json[];
      const current = b && mv.find((v) => v.multivariate_feature_option === b.id);
      if (b && (!current || current.percentage_allocation !== 50)) {
        await call('PATCH', `/environments/${dev.api_key}/featurestates/${envState.id}/`, {
          enabled: f.enabled,
          multivariate_feature_state_values: [{ multivariate_feature_option: b.id, percentage_allocation: 50 }],
        }).catch((e: Error) => console.log(`    could not set the split automatically (${e.message.slice(0, 80)})`)); // toolkit:allow
      }
    }
    console.log(`    Development: ${f.enabled ? 'ON' : 'OFF'}${f.type === 'MULTIVARIATE' ? ', A 50% / B 50%' : ''}`); // toolkit:allow
  }

  // 4. Server-side key → backend/.env
  if (!process.env.FLAGSMITH_SERVER_KEY) {
    const keys = await list(`/environments/${dev.api_key}/api-keys/`);
    const key = keys.find((k) => k.name === 'oxicare-backend' && k.active !== false) ?? (await call('POST', `/environments/${dev.api_key}/api-keys/`, { name: 'oxicare-backend' }));
    await writeEnv('FLAGSMITH_SERVER_KEY', key.key);
    process.env.FLAGSMITH_SERVER_KEY = key.key;
    console.log('Server-side key created and written to backend/.env (FLAGSMITH_SERVER_KEY).'); // toolkit:allow
  } else {
    console.log('FLAGSMITH_SERVER_KEY already set; left unchanged.'); // toolkit:allow
  }
  if (!process.env.FLAGSMITH_ENABLE_EVENTS) await writeEnv('FLAGSMITH_ENABLE_EVENTS', 'true');

  // 5. Demo identity overrides (Edge identities on Flagsmith Cloud).
  const expFeature = (await list(`/projects/${project.id}/features/?page_size=100`)).find((x) => x.name === FEATURES[0].name);
  for (const [email, variant] of Object.entries(DEMO_OVERRIDES)) {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) continue;
    const identifier = subjectIdFor(user.id);
    try {
      const found = await call('GET', `/environments/${dev.api_key}/edge-identities/?q=${identifier}`);
      let identity = (found?.results ?? found ?? []).find((i: Json) => i.identifier === identifier);
      if (!identity) identity = await call('POST', `/environments/${dev.api_key}/edge-identities/`, { identifier });
      const uuid = identity.identity_uuid;
      const overrides = await call('GET', `/environments/${dev.api_key}/edge-identities/${uuid}/edge-featurestates/?feature=${expFeature.id}`);
      const current = (overrides?.results ?? overrides ?? []).find((o: Json) => o.feature === expFeature.id);
      const body = { feature: expFeature.id, enabled: true, feature_state_value: variant };
      if (current) await call('PUT', `/environments/${dev.api_key}/edge-identities/${uuid}/edge-featurestates/${current.featurestate_uuid}/`, body);
      else await call('POST', `/environments/${dev.api_key}/edge-identities/${uuid}/edge-featurestates/`, body);
      console.log(`Override: ${email} (${identifier}) → ${variant}`); // toolkit:allow
    } catch (error) {
      console.log(`Override for ${email} not set automatically (${(error as Error).message.slice(0, 160)}). Set it in Flagsmith → Identities → ${identifier}.`); // toolkit:allow
    }
  }

  console.log(`\nDone. Dashboard: https://app.flagsmith.com/project/${project.id}/environment/${dev.api_key}/features`); // toolkit:allow
  console.log('Next: restart the backend, then run npm run flagsmith:check.'); // toolkit:allow
}

main()
  .catch((error) => {
    console.error((error as Error).message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
