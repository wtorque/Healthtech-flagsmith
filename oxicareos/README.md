# OxiCareOS — hospital OS with a real Flagsmith experiment

Hospital operating system (staff modules, patient portal, doctor workspace, diagnostics,
pharmacy) built for the **Toggle Wars — Flagsmith Experimentation Hackathon** (Track 01:
*Test Something Real*).

**The experiment:** does a guided report-access experience help more patients actually open
their medical reports than the traditional report table?

| | |
|---|---|
| Flag | `patient_report_access_experiment` (multivariate, A 50% / B 50%) |
| Variant A (control) | Traditional flat report table; open from the row |
| Variant B (treatment) | Guided flow: "Start here" card, categories, availability, search, inline results |
| Primary metric | `report_access_completed`, recorded **server-side** when the API actually serves the report (lab result or uploaded file) |
| Guardrails | `report_access_failed` rate, time to access (median / p75) |
| Analysis | Two-proportion z-test, 95% CI on B − A, relative lift, minimum 30 exposed per arm |

**One journey, one platform:** a visitor describes symptoms (typed or spoken, in English, Hindi
or Telugu), the symptom check says how urgent it is and which doctor to see, they sign up and
book, the doctor examines and orders tests, the lab releases the report, the patient reads it
with the AI assistant and orders prescribed medicines. The symptom check is ported from our
sister app MediSamajh ([`docs/symptom-chat.md`](docs/symptom-chat.md)).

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
              Flagsmith Cloud                 SQLite / Postgres              Ollama (local LLM)
     server-side SDK, identity = sub_<HMAC>   assignments, events,          qwen3.5:4b, loopback only
     traits: user_type, platform, cohort      consents, audit log           no identifiers in prompts
     exposure + conversion events mirrored
```

Key properties:

- **Server-side evaluation only.** The `ser.` key never reaches the browser.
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

## Quick start (macOS / Linux)

Prerequisites: Node.js 20+, npm, and optionally [Ollama](https://ollama.com) for the AI assistant.

```bash
# 1. Backend
cd backend
cp .env.example .env            # then edit secrets: JWT_SECRET, JWT_REFRESH_SECRET,
                                # SESSION_SECRET, FLAGSMITH_IDENTITY_SALT
npm install
npm run db:generate
npm run db:push                 # SQLite by default (prisma/dev.db)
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

Create the project and the 5 features as described in
[`docs/flagsmith-setup.md`](docs/flagsmith-setup.md), then set this in `backend/.env`:

```bash
FLAGSMITH_SERVER_KEY="ser.xxxxxxxx"   # server-side key, never commit
FLAGSMITH_ENABLE_EVENTS=true
```

| Feature | Type | Fallback |
|---|---|---|
| `patient_report_access_experiment` | Multivariate `A` / `B` | OFF (control, untracked) |
| `patient_ai_assistant` | Standard | OFF |
| `doctor_ai_summary` | Standard | OFF (not built; UI says so) |
| `diagnostic_booking` | Standard | ON |
| `pharmacy_ordering` | Standard | ON |
| `symptom_chat` | Standard | OFF (public symptom check) |
| `symptom_chat_voice` | Standard | OFF (on-device voice input) |
| `patient_signup` | Standard | OFF (patient self sign-up) |

`npm run flagsmith:provision` (with `FLAGSMITH_ADMIN_API_KEY`) creates all of these, and
`npm run flagsmith:check` verifies them live.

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

### Symptom check and voice (public, no account)

Open http://localhost:3000/symptom-check.

- **Safety in code.** Red flags (English, Hindi, Hinglish, Telugu), urgency floors and the
  medicine gate are decided by code, not the model. An emergency message is answered in the
  browser before anything is sent.
- **Nothing stored.** Personal details are masked in the browser and again on the server.
- **Voice runs on the device.** Open-source Whisper via transformers.js in a Web Worker:
  `whisper-base` for English, `whisper-small` for Hindi.
  - Audio is never uploaded. The runtime is self-hosted under `/vendor`. Model weights
    download once from Hugging Face, at pinned revisions.
  - The text lands in the input box so the person can check it before sending.
  - Telugu voice is not offered yet, because the open models were not accurate enough.
- **Booking hand-off.** "Talk to a doctor" goes to sign-in or sign-up. The consultation form
  arrives pre-filled with the summary and a matching doctor, and the patient can edit it.

### Tests and builds

```bash
cd backend  && npm run build && npm test     # 191 tests
cd frontend && npm test && npm run build     # 8 tests; production build, 31 routes
```

---

## Demo logins (synthetic data)

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@hospital.com | Admin@123456 |
| Doctor | anita.mehta@hospital.com | Doctor@123456 |
| Patient | priya.sharma@patient.demo | Patient@123456 |
| Patient | rajesh.kumar@patient.demo | Patient@123456 |

All patient data is illustrative. Change every password and secret before any real deployment.

## Demo flow (about 7 minutes)

0. **Visitor → /symptom-check** (signed out). Choose adult, then tap **Speak** and say
   "I have fever and body pain since two days" (or type it). Answer 1–3 tap questions to get
   urgency, doctor type and questions for the doctor. Try "chest pain" to see the emergency
   card. Then **Create account**: the consultation form opens pre-filled.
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
| Symptom check | Public, multilingual, voice on device, code-decided safety, hand-off to booking |
| Patient sign-up | Self sign-up (PATIENT role only, 18+), behind the `patient_signup` flag |
| Patient portal | Overview, reports (A/B), appointments, diagnostics, prescriptions, history, privacy and consent, AI assistant |
| Doctor workspace | Requests, consented record, notes, follow-up, test orders, prescriptions, report review |
| Diagnostics | Catalogue → order → sample → processing → results → doctor review |
| Pharmacy | Inventory, prescription orders (demo only: no licensed pharmacy partner) |
| Experiments | Admin results dashboard, demo identities |
| Staff modules | Dashboard, patients, appointments, doctors, rooms, billing, lab, settings |

## Tech stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI, next-themes ("Clarity" design system: System / Light / Dark)
- **Backend:** Express, TypeScript, Prisma (SQLite by default, Postgres schema included), JWT + RBAC, Zod, Helmet, rate limiting, Socket.IO
- **Experimentation:** `@flagsmith/nodejs` 9.5 (server-side)
- **AI:** Ollama, local open-source model
- **Tests:** Vitest + Supertest

## Repository layout

```
backend/   Express API, Prisma schema + seeds, tests
frontend/  Next.js app (src/app routes, src/ui design system)
docs/      HACKATHON.md, flagsmith-setup.md, ai-assistant-contract.md, ui-architecture.md
```
