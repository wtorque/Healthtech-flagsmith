# OxiCareOS × MediSamajh — privacy-first connected healthcare

One platform for the whole patient journey, built for the **Toggle Wars — Flagsmith
Experimentation Hackathon** (Track 01: *Test Something Real*):

```
Guest symptom check (no login, EN/HI/TE) ─▶ Tier 1 self-care │ Tier 2 nearest right doctor │ Tier 3 call 108/112
   ─▶ sign in / sign up ─▶ consent preview ─▶ booking with masked triage brief
   ─▶ doctor workspace: brief + local-AI summary ─▶ tests, prescription ─▶ patient portal: reports, AI assistant, medicines
```

The triage safety rules (red flags in English, Hindi, Hinglish and Telugu, urgency floors,
medicine gate, personal-detail masking) are ported verbatim from our patient app **MediSamajh**.
All AI runs on a **local open-source model (Ollama)**, so health text never leaves the server.
**Flagsmith** is the control plane: Local Evaluation, remote config, segments, a kill switch, two
A/B experiments and an HMAC-verified governance webhook. Blueprint: [`docs/blueprint/`](docs/blueprint/).

**Experiment 1 (patients):** does a guided report-access experience help more patients actually
open their medical reports than the traditional report table?

| | |
|---|---|
| Flag | `patient_report_access_experiment` (multivariate, A 50% / B 50%) |
| Variant A (control) | Traditional flat report table; open from the row |
| Variant B (treatment) | Guided flow: "Start here" card, categories, availability, search, inline results |
| Primary metric | `report_access_completed`, recorded **server-side** when the API actually serves the report (lab result or uploaded file) |
| Guardrails | `report_access_failed` rate, time to access (median / p75) |
| Analysis | Two-proportion z-test, 95% CI on B − A, relative lift, minimum 30 exposed per arm |

**Experiment 2 (guests):** `triage_handoff_cta_experiment`. Does "Share my summary & book" (B)
lead to more consented bookings than "Book nearest doctor" (A)? Guests are bucketed by an
anonymous per-tab id. The primary metric `triage_booking_confirmed` is recorded server-side when
the consented booking commits.

Full write-up: [`docs/HACKATHON.md`](docs/HACKATHON.md). Flagsmith setup:
[`docs/flagsmith-setup.md`](docs/flagsmith-setup.md). Progress log: [`PROGRESS.md`](PROGRESS.md).

---

## Architecture

```
 Browser (Next.js 16, React 19)                Backend (Express + Prisma, TypeScript)
 ──────────────────────────────                ─────────────────────────────────────────────
 Patient portal ─┐                             auth / RBAC / consent / audit
 Doctor workspace├── REST /api/v1 ──────────▶  /features      evaluated flags (no keys in browser)
 Admin /experiments                            /experiments   sticky assignment + event collection
 (never talks to Flagsmith)                    /me            patient portal, AI assistant
                                               /clinical      doctor workspace
                                                     │
                       ┌─────────────────────────────┼──────────────────────────────┐
                       ▼                             ▼                              ▼
              Flagsmith Cloud                 PostgreSQL 16                  Ollama (local LLM)
     Local Evaluation (0 calls/request)       assignments, events,          qwen3.5:4b, loopback only
     identity = sub_<HMAC>, 5 allowlisted     consents, audit log,          no identifiers in prompts
     traits; remote config; webhook ─▶ audit  hospitals + coordinates       triage, assistant, doctor summary
```

Key properties:

- **Server-side Local Evaluation.** The `ser.` key never reaches the browser, and flags are
  evaluated in memory from the polled environment document (15 s refresh).
- **Public front door** `/api/v1/public/*` (triage, nearest doctors, guest experiment): 10 kb
  bodies, rate limited, nothing stored, red flags decided in code before any model call.
- **Pseudonymous identities.** Flagsmith sees `sub_<HMAC-SHA256(userId)>` and three
  allowlisted traits. No names, emails, patient IDs or health data are sent (enforced by tests).
- **Sticky assignment.** The first Flagsmith answer is stored, so a user keeps their variant
  across sessions and devices.
- **Server-chosen variant.** Events are recorded against the stored variant, so a modified
  client cannot move users between arms.
- **Safe fallback.** If Flagsmith is unreachable or the key is wrong, patients get Variant A
  and nothing is tracked. Core workflows stay on and AI features stay off.
- **Synthetic data is separated.** Demo accounts and simulated traffic are reported only under
  *Synthetic / demo*, never mixed with real-user results.

---

## Unified OxiCareOS + MedVi Flagsmith Architecture

MedVi (`medvi/health-report-app`, its own git repository) stays a separate app. The two share one
Flagsmith environment and a narrow bridge. Design: [`docs/unified-care-suite.md`](docs/unified-care-suite.md).

```
OxiCareOS web :3000 ──REST──▶ OxiCareOS API :5050 ──Admin API──▶ Flagsmith (one environment)
      │    ▲                          │ server SDK ◀───────────────────┤
      │    └──── Socket.IO flags:updated                               │
      │ iframe + postMessage                                           │
      ▼                                                                │
MedVi web + API :5173 ───── client SDK (browser) and server SDK ◀──────┘
```

**Shared environment.** OxiCareOS evaluates server-side with the `ser.` key. MedVi uses the
environment's client-side key in the browser and a `ser.` key on its server.

**Mission Control** (Settings, admins only), served by `/api/flagsmith-control`:

| Call | Does |
|---|---|
| `GET /flags` | Lists flags with their environment-default state |
| `PATCH /flags/:featureName` | Changes `enabled` or the remote config value (works with v1 and v2 feature versioning) |
| `POST /emergency-ai-toggle` | Pauses or resumes all AI |

Each change is audit-logged, re-read by the server SDK and sent as Socket.IO `flags:updated`, so open
screens update without a reload. Only administrators receive config values.

**Emergency AI kill switch.** `ops_ai_paused` stops model calls in both apps: Ollama (guest triage,
patient assistant, doctor summary) and Gemini (explainer, symptom guide, translator; MedVi answers
`503 AI_PAUSED`). Emergency screening and medicine safety checks keep working. If Flagsmith cannot
be reached the switch reads OFF.

**Handoff without patient identifiers.**

| Direction | What crosses |
|---|---|
| Patient portal to MedVi | `embed`, `mode`, and for the safety check `drugs` (medicine names only) |
| OxiCareOS to MedVi | `FLAGSMITH_REFRESH` message with flag name and state |
| MedVi to OxiCareOS | `OPEN_OXICARE_BOOKING` with an urgency tier, which opens `/triage` |

Both sides check the message origin. Medicine names are health information and stay in the page
address, so they can remain in browser history.

### Flags

| Flag | Type | Used by | If unreachable |
|---|---|---|---|
| `patient_report_access_experiment` | A/B (`A` / `B`) | OxiCareOS reports | OFF, control |
| `triage_handoff_cta_experiment` | A/B (`book_nearest` / `share_and_book`) | OxiCareOS triage | OFF, control |
| `exp_result_layout` | A/B (`summary_first` / `urgency_first`) | MedVi results | `summary_first` |
| `ops_ai_paused` | Kill switch | Both | OFF |
| `doctor_ai_summary` | Segment `pilot_hospitals` (`hospital_id` IN hosp_hyd_01, hosp_hyd_02) | OxiCareOS doctor | OFF |
| `triage_ai_config` | Remote config JSON `{"provider":"ollama"\|"rules_only","max_guest_turns":8,"temperature":0.2}` | OxiCareOS triage | defaults |
| `hospital_ranking_weights` | Remote config JSON `{"specialty":0.45,"distance":0.35,"slot":0.2,"radius_km":20}` | OxiCareOS triage | defaults |
| `patient_ai_assistant` | Switch | OxiCareOS portal | OFF |
| `diagnostic_booking`, `pharmacy_ordering` | Switch | OxiCareOS portal | ON |
| `guest_triage_entry` | Switch | OxiCareOS front door | ON |
| `legacy_static_modules` | Switch | OxiCareOS old sample pages | OFF |
| `medvi_report_explainer` | Switch | Portal explainer and translator bridge | ON |
| `medvi_medicine_safety` | Switch | Portal medicine safety bridge | ON |
| `show_demo_button` | Switch | Demo sign-in box on the login page | OFF |
| `release_report_compare`, `release_symptom_chat`, `release_doctor_interpreter` | Release | MedVi features | OFF |
| `release_hospital_dashboard` | Release | MedVi "Book Nearest Doctor on OxiCareOS" button | OFF |

### Setup and run both apps

`npm run flagsmith:provision` (in `backend/`) creates any missing flag without changing existing ones.

`backend/.env`:

```bash
FLAGSMITH_SERVER_KEY=ser.…            # Environment settings → SDK keys → server-side
FLAGSMITH_MASTER_API_KEY=…            # Organisation API key, or Account → Keys token
FLAGSMITH_PROJECT_ID=…                # number in the dashboard URL /project/<ID>/
FLAGSMITH_ENV_KEY=…                   # client-side environment key
```

`frontend/.env.local`: `NEXT_PUBLIC_MEDVI_URL=http://localhost:5173`

`medvi/health-report-app/.env`:

```bash
PORT=5173
GEMINI_API_KEY=…                      # or LLM_PROVIDER=mock for the offline demo
FLAGSMITH_SERVER_KEY=ser.…
VITE_FLAGSMITH_ENVIRONMENT_KEY=…      # same value as FLAGSMITH_ENV_KEY
OXICARE_ORIGIN=http://localhost:3000
VITE_OXICARE_URL=http://localhost:3000
```

```bash
ollama serve                                       # terminal 1, if not already running
cd backend && PORT=5050 npm run dev                # terminal 2
cd frontend && npm run dev                         # terminal 3, http://localhost:3000
cd medvi/health-report-app && npm run dev          # terminal 4, http://localhost:5173
```

---

## Quick start (macOS / Linux)

Prerequisites: Node.js 20+, npm, and optionally [Ollama](https://ollama.com) for the AI assistant.

```bash
# 1. Backend
cd backend
cp .env.example .env            # then edit secrets: JWT_SECRET, JWT_REFRESH_SECRET,
                                # SESSION_SECRET, FLAGSMITH_IDENTITY_SALT
npm install
npm run db:generate
createdb oxicare_os && createdb oxicare_os_test   # PostgreSQL 16; set DATABASE_URL in .env
npm run db:push
npm run db:seed                 # staff demo data + synthetic patient portal accounts
npm run db:seed:experiment      # optional: 200 simulated patients of experiment traffic
PORT=5050 npm run dev           # macOS AirPlay occupies port 5000

# 2. Frontend (new terminal)
cd frontend
printf 'NEXT_PUBLIC_API_URL=http://localhost:5050/api/v1\nNEXT_PUBLIC_SOCKET_URL=http://localhost:5050\n' > .env.local
npm install
npm run dev                     # http://localhost:3000
```

### Flagsmith

Create the project as described in [`docs/flagsmith-setup.md`](docs/flagsmith-setup.md). With
an account token in `FLAGSMITH_ADMIN_API_KEY`, `npm run flagsmith:provision` creates every flag
below, then `npm run flagsmith:check` verifies them live. Set this in `backend/.env`:

```bash
FLAGSMITH_SERVER_KEY="ser.xxxxxxxx"   # server-side key, never commit
FLAGSMITH_ENABLE_EVENTS=true
```

The complete flag table is in [Unified architecture](#unified-oxicareos--medvi-flagsmith-architecture).

Never behind a flag: red-flag detection, masking, the medicine gate and the AI dose filter.

### AI health assistant (free, local)

```bash
ollama pull qwen3.5:4b          # any Ollama chat model works, e.g. gemma3:4b
```

```bash
# backend/.env
AI_PROVIDER="ollama"
OLLAMA_URL="http://127.0.0.1:11434"
AI_MODEL="qwen3.5:4b"
OLLAMA_TIMEOUT_MS=60000
```

Safety order on every message:

1. Consent check (`AI_ASSISTANT`).
2. Local emergency screen (112 / 108 / Tele-MANAS 14416). A match is answered locally and is
   never sent to the model.
3. Report context is added only with `AI_REPORT_CONTEXT` consent.
4. The model gets a guardrail prompt: explain terms, never diagnose, never prescribe, always
   recommend the doctor. It gets no identifiers.

Contract and details: [`docs/ai-assistant-contract.md`](docs/ai-assistant-contract.md).

### Tests and builds

```bash
cd backend  && npm run build && npm test     # 238 tests (needs the oxicare_os_test database)
cd frontend && npm test && npm run build     # 15 tests; production build, 34 routes
cd medvi/health-report-app && npm test && npm run typecheck && npm run build   # 162 tests
```

---

## Demo logins (synthetic data)

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@hospital.com | Admin@123456 |
| Doctor | anita.mehta@hospital.com | Doctor@123456 |
| Doctor (pilot hospitals) | kavya.reddy@hospital.com, farah.khan@hospital.com, arjun.rao@hospital.com | Doctor@123456 |
| Receptionist (admissions desk) | reception@hospital.com | Reception@123456 |
| Nurse | nurse@hospital.com | Nurse@123456 |
| Lab technician | lab@hospital.com | Lab@123456 |
| Pharmacist | pharmacy@hospital.com | Pharmacy@123456 |

**Who does what with beds (as in a real hospital):**
- **Receptionist:** admits a patient and allots a bed (with the attending doctor), transfers, and processes discharge.
- **Nurse:** sees the ward and marks beds cleaned or under maintenance.
- **Doctor:** does not manage beds. *My Inpatients* shows which of their patients is on which bed.
- **Admin:** does everything, including adding rooms.
- **Bed lifecycle:** Available → Occupied → Cleaning → Available.
| Patient | priya.sharma@patient.demo | Patient@123456 |
| Patient | rajesh.kumar@patient.demo | Patient@123456 |

All patient data is illustrative. Change every password and secret before any real deployment.

## 3-minute demo (new flow)

1. **http://localhost:3000** (signed out) opens `/triage`. Choose adult, then type "I have ear pain
   and my ear feels blocked since 3 days". Answer 2–3 tap questions. You get **Tier 2 · ENT**, then
   the nearest right doctors ranked by specialty, distance and next slot.
2. Click the booking button (variant A or B) → **Create account** → `/book/confirm`: the masked
   brief is shown, tick consent → **Confirm**.
3. Sign in as the booked doctor (e.g. `farah.khan@hospital.com` / `Doctor@123456`, a pilot
   hospital): accept the request → **triage brief** + **Generate summary**. Five bullets come from
   the local model.
4. In Flagsmith, edit `hospital_ranking_weights` (e.g. distance 0.9) and the ranking changes
   within ~15 s. Turn on `ops_ai_paused`: the triage switches to rule-based guidance, and red
   flags ("chest pain") still return Tier 3 with 108/112 and the nearest ER.
5. **Admin → Experiments**: the *Triage booking CTA* tab shows exposures and bookings; the
   *Flagsmith governance* tab shows local-eval status, the kill switch, live flags and the
   webhook audit log.

## Demo flow, report experiment (about 7 minutes)

1. **Admin → Experiments.** Hypothesis, status, and demo-account Flagsmith identities. In
   Flagsmith → Identities, set overrides **before** each account's first visit to *My reports*:
   Priya → `B`, Rajesh → `A`.
2. **Priya → My reports.** Variant B guided flow. Open the Lipid Profile.
3. **Rajesh → My reports.** Variant A traditional table.
4. **Remote switch.** Toggle `patient_ai_assistant` in Flagsmith. Within about 15 s (cache TTL)
   the AI assistant appears or disappears for patients with no redeploy. Turning the experiment
   flag off stops it: new patients get A and nothing is tracked.
5. **Priya → AI assistant.** Grant consent, ask "Explain my lipid report". Then try
   "I have chest pain" to see local emergency guidance.
6. **Priya → Request consultation.** **Dr. Anita → My workspace**: accept, review the consented
   record and reports, write notes, order a TSH test, prescribe.
7. **Lab.** Advance the order to results, then release. Priya sees the new report.
8. **Admin → Experiments → Synthetic / demo.** Conversion, lift, z-test, 95% CI, time to
   access and failure rate. *Real users* stays empty with "No conclusion can be drawn":
   nothing is manufactured.

Simulated traffic (`npm run db:seed:experiment`) uses assumed behaviour rates to exercise the
analysis. Its numbers demonstrate the pipeline; they are **not** evidence for the hypothesis.

---

## Modules

| Module | Description |
|--------|-------------|
| Patient portal | Overview, reports (A/B), appointments, diagnostics, prescriptions, history, privacy and consent, AI assistant |
| Doctor workspace | Requests, consented record, notes, follow-up, test orders, prescriptions, report review |
| Diagnostics | Catalogue → order → sample → processing → results → doctor review |
| Pharmacy | Inventory, prescription orders (demo only: no licensed pharmacy partner) |
| Experiments | Admin results dashboard, demo identities |
| Staff modules | Dashboard, patients, appointments, doctors, rooms, billing, lab, settings |

## Tech stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI, next-themes ("Clarity" design system: System / Light / Dark)
- **Backend:** Express, TypeScript, Prisma + PostgreSQL 16, JWT + RBAC, Zod, Helmet, rate limiting, Socket.IO
- **Experimentation:** `@flagsmith/nodejs` 9.5 (server-side)
- **AI:** Ollama, local open-source model
- **Tests:** Vitest + Supertest

## Repository layout

```
backend/   Express API, Prisma schema + seeds, tests
frontend/  Next.js app (src/app routes, src/ui design system)
docs/      HACKATHON.md, flagsmith-setup.md, ai-assistant-contract.md, ui-architecture.md
```
