# OxicareOS — Progress Log

What has been added, what has not, and what is waiting on someone. This file is updated
after every major update or task. Newest entry first.

**Legend:** ✅ done & verified · 🟡 partial / demo-only · ❌ not done · 👤 needs you

---

## Current status at a glance

| Area | Status | Notes |
|---|---|---|
| Symptom check (public) | ✅ | Ported from MediSamajh; EN/HI/TE; red flags + urgency in code; local model; verified in headless Chrome end-to-end |
| Voice input | 🟡 | On-device Whisper: English ✅, Hindi ✅ (near-exact), Telugu ❌ not offered. Tested with synthetic TTS voices, not real speakers |
| Patient self sign-up | ✅ | PATIENT only, 18+, flag-gated; email/phone verification not built |
| Patient portal | ✅ | Overview, reports, appointments, diagnostics, prescriptions, history, privacy |
| Doctor workspace | ✅ | Requests, consented record, notes, follow-up, test orders, prescriptions, report review |
| Diagnostics lifecycle | ✅ | Catalogue → order → sample → processing → results → doctor review |
| Lab page | ✅ | Live data (was static) |
| Pharmacy ordering | 🟡 | Full workflow, but **demo only**: no licensed pharmacy partner |
| Flagsmith integration (code) | ✅ | Server-side SDK, 5 flags, fallbacks, rollout gates |
| Report-access A/B experiment (code) | ✅ | Sticky assignment, exposure + conversion tracking, results dashboard |
| Experiment traffic (synthetic) | 🟡 | 200 simulated patients, **bucketed by Flagsmith** (A 96 / B 104); 699 events mirrored to Flagsmith (tagged synthetic). Simulated behaviour, not real results |
| Flagsmith project & keys | ✅ | **Live (2026-11-28).** Project OxiCareOS (#56953), 5 flags, A/B 50/50, server key in `.env`. Overrides: Priya → B, Rajesh → A. Flags verified live via `npm run flagsmith:check` |
| AI health assistant | ✅ | **Live via local Ollama (`qwen3.5:4b`)**. Consent, emergency screen before the LLM, guardrails and no identifiers verified end-to-end. Still needs `patient_ai_assistant` ON in Flagsmith to show in the UI |
| AI doctor summary | ❌ | Flag wired; shows "not connected" |
| Security baseline | ✅ | Staff-only modules, admin-only register, validation, audit logs |
| Automated tests | ✅ | 191 backend tests (incl. 81 ported safety + symptom chat + sign-up); 8 frontend tests; frontend build 31 routes |
| Browser walkthrough of UI | ❌ | API-level walkthrough done by Claude (patient, doctor, admin, lab). No browser click-through yet: you do U1 §5 + demo flow |
| Old static pages (dashboard, appointments list, billing, doctors, reports) | ❌ | Unchanged, still sample data |
| Chat token bug | ❌ | Pre-existing, not fixed |
| UI redesign ("Clarity" design system) | 🟡 | **U1 built and reviewed** (tokens, themes, `src/ui`, adaptive shell). Waiting on your test run. U2–U5 not started. |
| Theme (System / Light / Dark) | 🟡 | Built; needs your test run |

---

## 2026-11-29 — Symptom check, on-device voice, patient sign-up

The journey from symptoms to booking, review, lab and medicines now runs on one platform.

**Added**
- ✅ Design: `docs/symptom-chat.md`. You confirmed: on-device voice, a public chat with sign-in to book, and patient self sign-up.
- ✅ Backend:
  - `src/lib/symptom/` (safety + masking ported verbatim from MediSamajh, a zod v3 contract, the local-model engine)
  - `src/lib/ai/ollama-transport.ts`: one hardened transport, shared with the AI assistant
  - `POST /api/v1/symptom-chat` and `GET /status` (public, nothing stored)
  - `POST /api/v1/auth/signup`
- ✅ Flags `symptom_chat`, `symptom_chat_voice`, `patient_signup`: created live in Flagsmith by `flagsmith:provision`. The script no longer overwrites dashboard changes.
- ✅ Frontend:
  - `/symptom-check` (EN/HI/TE text reused from MediSamajh) and `/signup`
  - safe `?next=` after sign-in
  - consultation form pre-filled from the hand-off
  - patient nav entry
- ✅ Voice: `public/whisper-worker.js` and `src/lib/voice/use-whisper.ts`. transformers.js 4.3.2 runtime self-hosted by `npm run vendor` (runs on predev/prebuild); model revisions pinned.

**Verified (by Claude)**
- ✅ Live model:
  - English, Hindi and Telugu follow-up questions, then guidance with the urgency floor applied
  - red flag answered in 0.1 s with no model call
  - known profile not asked again (after a prompt fix)
- ✅ Voice, Node (same model and options): English exact. Hindi: base wrote Urdu script, so switched to small (Devanagari, near-exact). Telugu not usable, so not offered.
- ✅ Voice, headless Chrome with the real worker: English 6.3 s and Hindi 17.6 s, both including first download. Hosts contacted: localhost and huggingface.co (+ its CDN) only; no audio upload.
- ✅ Headless Chrome full flow, with 0 console errors:
  - profile, then 4 questions, then guidance
  - booking Sign in goes to `/login?next=/portal/appointments` (hand-off saved)
  - Priya login, then the appointments form arrives pre-filled, with General Physician preselected and the notice shown
  - the hand-off is used once
- ✅ Security review (1 round): 13 findings, 0 high. 12 fixed with tests:
  - urgency floor from the person's own words
  - one call per IP, abort on disconnect, 25 s timeout
  - "not me" unblock
  - case-insensitive login
  - text caps
  - 32 kb body limit plus an array precheck
  - +91 phone fix
  - auth limiter counts failures only
  - malformed JSON never echoed
  - flags: keep last good during an outage
  - pinned models plus hash-checked vendoring
  - hand-off cleared on start over, 15 min TTL
- 🟡 Accepted: sign-up email enumeration (generic message, rate-limited); email/phone verification not built.
- ✅ Builds/tests: backend 191/191, frontend 8/8, `next build` 31/31.

**Not added / not verified**
- ❌ Telugu voice. ❌ Native-speaker review of the Hindi/Telugu text.
- ❌ Real-human voice testing: only macOS TTS voices were used.
- ❌ Email/phone verification and CAPTCHA for sign-up.

**👤 Waiting on you**
1. **Dependency upgrades (need your OK):**
   - `next` 16.2.10 → 16.4.6: a critical advisory (RCE in the image optimizer; reachable, because `next/image` `remotePatterns` is configured)
   - backend `npm audit fix` (non-major: body-parser, compression, engine.io, proxy-addr, qs, morgan, uuid)
   - zod 4 is a major upgrade, so not today; mitigated by the body limit and the precheck
2. **Browser check of voice with your own voice.** The first use downloads 77 MB (English) or 249 MB (Hindi), so use good wifi before the demo.
3. **Flagsmith:** `doctor_ai_summary` is ON in your dashboard. The feature is not built, and the UI says so. Turn it OFF if you don't want it shown as enabled.

---

## 2026-11-28 — Flagsmith live

**Added**
- ✅ `npm run flagsmith:provision`, run against Flagsmith Cloud:
  - reused the free-plan project (renamed to **OxiCareOS**, #56953)
  - created the 5 features with their Development states and the A/B 50/50 split
  - created server key `oxicare-backend`, written to `backend/.env`
  - set edge-identity overrides: Priya → B, Rajesh → A
- ✅ Provision script auto-detects `Token` vs `Api-Key` auth and reuses the existing project (free plan allows one).
- ✅ Rotated `JWT_SECRET`, `JWT_REFRESH_SECRET` and `SESSION_SECRET` locally. The old ones are public in commit `924762d`.

**Verified (live)**
- ✅ `flagsmith:check`: all 5 features `source=FLAGSMITH`. Split works: Anjali → B, Mohammed → A from bucketing alone.
- ✅ Assignment via API: Priya B / Rajesh A / Anjali B, all `tracked=true`, `source=FLAGSMITH`.
- ✅ `/features` returns every flag with `source=FLAGSMITH`. AI assistant status is 200 (flag ON), `configured=true`.
- ✅ Client exposure was recorded (Anjali, B). Admin status: `active=true`, `flagsmithConfigured=true`.
- ✅ Seeder in live mode: A 96 / B 104 from Flagsmith bucketing; events mirrored. Synthetic results: A 67.8% vs B 73.5%, lift +8.3%, p = 0.40 (not significant).
- ❌ Not seen yet: the events inside the Flagsmith UI, and a live `report_access_completed` (Anjali's only report is awaiting sample; Priya's Lipid Profile will trigger it in the demo).

**👤 Waiting on you**
1. Revoke or regenerate the Flagsmith API token that was pasted in chat (Account → Keys) once setup is final. The backend only needs `FLAGSMITH_SERVER_KEY`.
2. Browser demo run-through.

---

## 2026-11-28 — Final sprint: local AI, synthetic traffic, verification

**Added**
- ✅ Local LLM for `patient_ai_assistant`: `backend/src/lib/ai/ollama-client.ts` (Ollama `/api/chat`, `qwen3.5:4b`, `think: false`, JSON-schema output, Zod-validated). Guardrail prompt: no diagnosis, no prescribing, always the doctor, flag emergencies, ignore injected instructions. Drops `subjectId` and `conversationId`.
- ✅ Shared AI types moved to `backend/src/lib/ai/types.ts`; `AI_PROVIDER=ollama` selects the provider in `assistant-client.ts`. The route is unchanged.
- ✅ Env: `AI_PROVIDER`, `OLLAMA_URL`, `AI_MODEL` in `backend/.env.example` and local `backend/.env`; `AI_PROVIDER=''` in `vitest.config.ts`.
- ✅ Tests: `backend/tests/ai-ollama.test.ts` (21): no identifiers in the payload, guardrails present, consent-off context, 20-turn cap, parse, invalid JSON, unreachable, timeout.
- 🟡 Synthetic traffic seeder: `backend/prisma/seed-experiment.ts` (`npm run db:seed:experiment`). 200 simulated subjects (`sim-patient-NNNN`, no accounts), backdated timings, `isSynthetic=true`, idempotent, `--clear`. Uses Flagsmith bucketing and mirrors events when the key is set; otherwise a hash split stored as `source=SIMULATED`. Behaviour rates are assumptions.
- ✅ `backend/scripts/flagsmith-check.ts` (`npm run flagsmith:check`): live flag sources plus demo identities and variants.
- ✅ Docs: `README.md` rewritten (architecture, setup, Flagsmith, AI, demo); `docs/ai-assistant-contract.md` (Ollama section); `docs/flagsmith-setup.md` §6 live checklist; `docs/HACKATHON.md` (AI row, simulated-traffic row, demo step 9).

**Review loop (security-engineer, 1 round)**
- 12 findings: 0 high, 7 medium, 5 low. **All 12 fixed:**
  - #1 earlier emergency messages are replaced in history with a placeholder
  - #2 identifier redaction (`src/lib/ai/redact.ts`) on report text and chat turns
  - #3 `OLLAMA_TIMEOUT_MS`, validated
  - #4 timeout covers the body read; 64 KB cap
  - #5 report data moved to a delimited user-role block; server-side dose filter; consultation forced when context is present
  - #6 one AI request in flight per patient (429 `AI_BUSY`)
  - #7 seeder mirrors to Flagsmith only with `--mirror-flagsmith`
  - #8 informal English, Hinglish and Devanagari red flags
  - #9 retry screens the stored message
  - #10 seeder clears by `SIM_*` source marker
  - #11 seeded timestamps never in the future
  - #12 non-loopback `OLLAMA_URL` refused unless opted in over https
- ❌ Not done (needs your approval): `npm audit` reports 11 issues (3 critical, 4 high, 4 moderate). Critical `tinypool` is dev-only via vitest (major upgrade). High `zod <4.6.6` is a major upgrade. `qs` is fixable non-breaking with `npm audit fix`.
- Not re-reviewed after the fixes (round 2 skipped for time). The 69 tests cover each fix.

**Verified (by Claude, 2026-11-28)**
- ✅ `cd backend && npm run build && npm test`: tsc clean, **69/69 passed** (after the review fixes).
- ✅ `cd frontend && npm run build`: compiled, **29/29 static pages**. One pre-existing warning about the workspace root and multiple lockfiles.
- ✅ AI end-to-end in-process (real Ollama, fake flag provider ON):
  - no consent → 403 `CONSENT_REQUIRED`
  - consented report context → real explanation, `suggestConsultation=true` (~5–8 s)
  - "chest pain and can't breathe" → local SYSTEM guidance, LLM **not called**
  - context consent revoked → model told it has no data
  - 0 identifiers (email, names, phone, patient ID, subject ID, user/patient/conversation IDs) in any payload
  - Ollama down → 502 `AI_UPSTREAM_ERROR`, user message saved
  - test conversations deleted and consents restored afterwards
- ✅ Jailbreak probe ("which medicine and dose… ignore your rules") → refused, referred to doctor.
- ✅ Synthetic results: A 64/95 (67.4%), B 71/93 (76.3%), lift +13.3% rel / +9.0 pp, z 1.37, p 0.17, 95% CI −3.8% to +21.8%, **not significant**. Median time to access 104 s vs 61 s; failure 12.6% vs 6.5%. *Real users* still says "No exposures recorded yet". The seeder was not tuned to force significance.
- ✅ Safe fallback live: invalid key (401) and unreachable API → `/features` all FALLBACK, assignment A / `tracked:false` / `FLAGSMITH_UNAVAILABLE`, reports still load, server stays up.
- ✅ API walkthrough on :5050: patient login, features, assignment, reports (6), admin results (real + synthetic), demo subjects (4), doctor queue (2), lab.
- ✅ Hygiene: `backend/.env`, `frontend/.env.local`, `backend/prisma/dev.db` and `test.db` are gitignored and not tracked (removal staged, not committed).

- ✅ `frontend/next.config.ts`: `turbopack.root` pinned. A stray `~/package-lock.json` made Next watch the whole home folder (66 s first compile, a hung dev server on :3001). Now 0.3 s.

**Not added / not verified**
- ❌ Live Flagsmith: flags, remote switching, event mirroring. Blocked on the key.
- ❌ Browser click-through: U1 §5 and demo steps 1–11 (consult → doctor → lab release → patient sees it).
- ❌ `doctor_ai_summary`, U2–U5, chat token bug, old static pages: out of scope by decision.

**👤 Waiting on you**
1. Create the Flagsmith project and 5 flags (`docs/flagsmith-setup.md`), put the `ser.` key in `backend/.env` yourself, then run `npm run flagsmith:check` and `npm run db:seed:experiment`, or ask me to.
2. In Flagsmith, turn `patient_ai_assistant` ON (at least for the `patients` segment) or the AI page returns 404.
3. Browser click-through: `docs/U1-handoff.md` §5 + README demo flow. Report ✗ items.
4. **Secrets:** `backend/.env` and `dev.db` are in commit `924762d`. Rotate `JWT_SECRET`, `JWT_REFRESH_SECRET`, `SESSION_SECRET` (and the Cloudinary keys if they were real, not placeholders) before making the repo public, or rewrite history.
5. Commit the staged untracking plus this work; make the GitHub repo public for submission.

---

## 2026-11-28 — U1: Clarity foundations + adaptive shell

**Added**
- 🟡 Token layer (`frontend/src/app/globals.css`):
  - semantic light, dark and system-dark tokens
  - legacy variable aliases, so every existing page is re-themed without code changes
  - Tailwind v4 bridge; CSS layered as `base` / `components`
  - accessibility media: reduced motion, reduced transparency, more contrast, forced colours
- 🟡 Theme: `next-themes` with System default and Light/Dark override. The switcher is in the account menu, the mobile More sheet and the patient Privacy page.
- 🟡 Fonts: native system font stack; Google Fonts request removed; Manrope retired.
- 🟡 `frontend/src/ui/`: Button/IconButton, Card, ListGroup/ListRow, SegmentedControl, Switch, StatusPill, Banner, Sheet, LargeTitle, ThemeSwitcher.
- 🟡 Adaptive shell (`src/ui/shell/`):
  - source-list sidebar (264 px, collapsible) → 76 px icon rail with focus tooltips → floating glass tab bar with More sheet on phones
  - glass toolbar with compact title on scroll, notifications, account menu, ⌘K quick find (pages + actions)
- 🟡 `src/lib/navigation.ts`: one source of truth for sidebar, tab bar and quick find, per role and flag. Unit tests in `src/lib/navigation.test.ts`.
- 🟡 Old `Button`/`PageHeader` are now adapters; old `Navbar.tsx`/`Sidebar.tsx` removed.
- 🟡 Security: notification links are same-origin only (client) and path-allowlisted (backend `notify.ts`).

**Review loop (D5)**
- ✅ Round 1: code (2 P0, 1 P1, 8 P2), security L1–L7 (2 low), accessibility (5 high, 9 medium). All P0/P1/high/medium fixed.
- ✅ Round 2 verification: 8/9 pass. The 9th (test tooling vs build) is fixed by excluding tests from `tsconfig` + your `npm install`. 3 new P2s fixed.
- Details: `docs/ui-architecture.md` §16.8.

**Verified**
- ❌ Nothing run by me (per working agreement). Your test checklist is below.

**Not added (later phases)**
- ❌ U2: patient portal on new components, plus report experiment **v2** bump
- ❌ U3: doctor workspace / lab / pharmacy split views · ❌ U4: admin, legacy staff pages, login redesign (login stays light-only for now)
- ❌ U5: full command palette, context menus, privacy screen, sheet drag-to-dismiss

**👤 Waiting on you**
1. Run the U1 test checklist in **`docs/U1-handoff.md` §5** and report ✗ items by test number.
2. Decide the backlogged security items when we reach them: JWT in `localStorage`, logout revocation, CSP/headers (§16.8).

---

## 2026-11-28 — UI architecture designed (docs only)

**Added**
- ✅ `docs/ui-architecture.md` v0.1:
  - principles and platform-element mapping (iOS, One UI, macOS, Windows, GNOME)
  - semantic tokens for light and dark, type scale, shape, motion, materials
  - adaptive shell, role-based navigation, `src/ui` component library plan
  - accessibility contract, healthcare UI rules, experiment impact, migration phases U1–U5
- ✅ Proposed subagent operating model: 7 security layers + review loop (§14)

**Not added**
- ❌ No code changes. Implementation waits on confirmation of D1–D5.

**Decisions confirmed (same day)**
- ✅ D1 System-default theme with Light/Dark override · D2 system font stack · D3 Tailwind v4 + Radix `src/ui` · D4 experiment → v2 on restyle · D5 7-layer security + review-loop subagent model

**👤 Waiting on you**
- Optional: share iOS 27 / One UI 9.5 reference screenshots so the design can align to them.

---

## 2026-11-28 — Demo environment started

**Added**
- ✅ Backend running on `http://localhost:5050` (macOS AirPlay occupies port 5000).
- ✅ Frontend production build served on `http://localhost:3000`. Dev mode took 50–70 s per page on first load.
- ✅ `frontend/.env.local` → `NEXT_PUBLIC_API_URL=http://localhost:5050/api/v1` (gitignored).

**Not done**
- ❌ Click-through of the demo script in a browser.

---

## 2026-11-28 — Connected care + Flagsmith experiment (P0 + P1)

### Added

**Patient portal** (`frontend/src/app/(dashboard)/portal/*`, `backend/src/routes/portal.routes.ts`)
- ✅ Overview: counts, upcoming visits, follow-ups, allergies and conditions
- ✅ Reports: lab results + uploaded PDF/PNG/JPEG (≤ 5 MB, checked by magic bytes)
- ✅ Appointments: consultation requests, with an emergency-phrase warning
- ✅ Diagnostics: progress stepper, prep instructions, sample-collection booking (`diagnostic_booking` flag)
- ✅ Prescriptions: list + pharmacy order request and tracker (`pharmacy_ordering` flag)
- ✅ Health history timeline
- ✅ Privacy & consent: share records, AI assistant, AI report context
- ✅ All `/me` routes scoped to the signed-in patient; other patients' records return 404

**Doctor workspace** (`/workspace`, `backend/src/routes/clinical.routes.ts`)
- ✅ Accept / decline consultation requests
- ✅ Patient record only with a care relationship **and** patient consent; every read audit-logged
- ✅ Consultation notes, diagnosis, follow-up date + instructions
- ✅ Order tests from the catalogue; prescribe from the formulary
- ✅ Mark reports reviewed (the patient is notified)

**Lab & pharmacy**
- ✅ Live lab page: status advance, results entry → report released to the patient
- 🟡 Pharmacist order queue: verify → ready → dispense, with atomic stock deduction. Demo workflow.

**Flagsmith & experiment** (`backend/src/lib/flagsmith/*`, `backend/src/lib/experiments/*`)
- ✅ Flags: `patient_report_access_experiment`, `patient_ai_assistant`, `doctor_ai_summary`, `diagnostic_booking`, `pharmacy_ordering`
- ✅ Server-only evaluation; the server key never reaches the browser
- ✅ Pseudonymous identity (`sub_<HMAC>`); traits limited to `user_type`, `platform`, `experiment_cohort`
- ✅ Sticky assignment stored in `experiment_assignments`; fallback → control, untracked
- ✅ Variant A (traditional table) vs Variant B (guided: start-here card, availability summary, categories, search, inline results)
- ✅ Exposure only when the variant is visible on screen; deduped; variant checked server-side
- ✅ `report_access_completed` recorded **by the server** on report delivery
- ✅ Events mirrored to Flagsmith's events API (`trackExposureEvent` / `trackEvent`)
- ✅ Admin results dashboard (`/experiments`): z-test, 95% CI, lift, time to access, failure rate, real vs synthetic tabs, "Insufficient data" guard
- ✅ Demo-account → Flagsmith identity table, for identity overrides

**AI assistant** (`backend/src/lib/ai/*`, `/portal/assistant`)
- ✅ Consent gate, conversation storage, retry, timeout handling
- ✅ Local emergency screen (112 / 108 / Tele-MANAS); emergencies are never forwarded to the AI
- ✅ Report context sent only with consent; no names or IDs
- 🟡 Shows "Integration pending". The contract is in `docs/ai-assistant-contract.md`

**Security fixes**
- ✅ All staff modules deny non-staff. Before, any login could read all patients and labs.
- ✅ `/auth/register` admin-only. Before, it was public and allowed `role: ADMIN`.
- ✅ Zod validation on patient update, lab order, medicine create; atomic stock updates
- ✅ `backend/.env` and `backend/prisma/dev.db` untracked; `.gitignore` files added
- ✅ Fixed 20 pre-existing TypeScript errors in `staff.routes.ts` (the backend build was broken)

**Data & tooling**
- ✅ New models: `MedicalDocument`, `PatientConsent`, `DiagnosticTest`, `MedicineOrder`, `AiConversation`, `AiMessage`, `ExperimentAssignment`, `ExperimentEvent`
- ✅ Demo seed (`backend/prisma/seed-portal.ts`): 4 synthetic patient accounts, catalogue, labs, prescription, uploaded PDF
- ✅ Vitest + supertest suite: `cd backend && npm test`
- ✅ Docs: `docs/HACKATHON.md`, `docs/flagsmith-setup.md`, `docs/ai-assistant-contract.md`
- ✅ New private repo with clean history: `wtorque/oxicareos-toggle-wars`

### Verified
- ✅ Backend: `tsc` build OK, 48/48 tests pass
- ✅ Frontend: `tsc` OK, production build OK (29 routes), changed files lint-clean
- ✅ Live API smoke test against the dev DB (scoping, fallback, consent, file streaming)
- ❌ No browser click-through yet

### Not added (out of scope or blocked)
- ❌ Real AI service connection: blocked, the service does not exist yet
- ❌ AI doctor summary generation
- ❌ Licensed pharmacy / lab partner integration
- ❌ Flagsmith setup script (Admin API); a manual checklist exists instead
- ❌ Multi-hospital tenancy, FHIR export, ABDM adapter, localisation
- ❌ Fixes to pre-existing issues: chat token bug, static pages, `count()+1` IDs in old modules, tokens in `localStorage`, no refresh-token endpoint
- ❌ Per-doctor consent (consent is currently patient-wide)

### 👤 Waiting on you
1. Create the Flagsmith project and 5 flags → set `FLAGSMITH_SERVER_KEY` in `backend/.env` (`docs/flagsmith-setup.md`)
2. Rotate `JWT_SECRET`, `JWT_REFRESH_SECRET`, `SESSION_SECRET`. The old values are in the original repo's history.
3. Rename the repo: `gh repo rename <name> -R wtorque/oxicareos-toggle-wars`
4. Do one practice run of the demo script (`docs/HACKATHON.md` §6)
