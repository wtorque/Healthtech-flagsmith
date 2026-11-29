# Phased Execution Plan & Verification Checklist (`tasks.md`)

Execute strictly in order. Do NOT skip verification gates between phases.

---

## Phase 0: Repo Hygiene & Safety Setup
- [x] Verify `medicose-ai/` is in `.gitignore` (or moved outside `oxicareOS/`) so `git status` shows no nested git repo warnings.
- [x] Create and switch to branch `feat/unified-oxicare-medisamajh`.
- [x] Write `PRD.md`, `brain.md`, `project.md`, `design.md`, and `tasks.md` into `docs/blueprint/`.
- [x] Inspect existing Flagsmith flags and document/clean up `show_demo_button` reference if unused.
  - Finding (2026-11-29): multivariate, OFF, value `control`, created 2026-11-28 13:33 UTC (before Claude's provisioning), referenced by no code in either repo. Left in place pending owner decision.
- [x] Verify local PostgreSQL instance is running and reachable via `DATABASE_URL`.
  - PostgreSQL 16.15 (Homebrew) on 127.0.0.1:5432, role `harshh`. Other projects' databases exist on this server: only a new `oxicare_os` database may be created or changed.

## Phase 1: PostgreSQL Migration + Better Auth (Google OAuth + Staff RBAC)
- [ ] Update `backend/prisma/schema.prisma` to `provider = "postgresql"`.
- [ ] Add Better Auth tables (`User`, `Session`, `Account`, `Verification`), `Hospital` lat/lng fields, `DoctorProfile`, `Appointment.triageBriefJson` + `triageConsentAt`, `AuditLog`, and `ExperimentEvent.isSynthetic`.
- [ ] Run `npx prisma migrate dev --name init_pg_better_auth` and write `prisma/seed.ts` (3+ Hyderabad hospitals with real lat/lng coordinates, specialists across General Medicine/ENT/Dermatology/Cardiology, Admin/Doctor/Lab staff accounts, plus Priya & Rajesh demo patient accounts).
- [ ] Implement `backend/src/lib/auth.ts` with Better Auth + Prisma Adapter + Google OAuth + `emailAndPassword` + `role` hardcoded default `"PATIENT"` (`input: false`).
- [ ] Mount `app.all("/api/auth/*", toNodeHandler(auth))` in Express **BEFORE** `express.json()`.
- [ ] Refactor `requireAuth.ts` into a Better Auth session adapter returning the exact existing `req.user` shape so all existing clinical routes continue working.
- [ ] Implement `frontend/src/lib/auth-client.ts` with Google sign-in + Staff email/password login.
- [ ] **Verification Gate 1:** Existing clinical API tests pass on PostgreSQL; Google OAuth login creates a `PATIENT` user; attempting to pass `role: "ADMIN"` on signup is rejected/ignored; Staff login accesses `/doctor` and `/lab` while `PATIENT` gets `403`.

## Phase 2: Full Flagsmith Control Plane (Local Eval + Remote Config + Webhooks)
- [ ] Upgrade `backend/src/lib/flagsmith.ts` to **Local Evaluation Mode** (`enableLocalEvaluation: true`) with typed Remote Config parsers (`triage_ai_config`, `hospital_ranking_weights`, `auth_provider_mode`) and safe offline fallbacks.
- [ ] Enforce Zero-PII identity (`sub_<HMAC>`) and strictly 4 allowlisted traits (`role`, `hospital_id`, `preferred_lang`, `auth_method`).
- [ ] Implement `POST /api/webhooks/flagsmith-audit` with HMAC signature verification writing live flag changes into PostgreSQL `AuditLog`.
- [ ] Gate incomplete old static pages behind `legacy_static_modules` (default OFF).
- [ ] Add unit tests verifying: (a) offline fallback returns Variant A without crashing, (b) PII fields are stripped before Flagsmith calls, (c) invalid webhook signatures return `401` and valid ones persist to `AuditLog`.
- [ ] **Verification Gate 2:** All Flagsmith tests pass; toggling a flag updates behavior without restart.

## Phase 3: Shared Safety Core + Guest Triage + Geospatial Hospital Matching
- [ ] Copy MediSamajh's `shared/safety.ts`, `src/lib/privacy.ts`, and medicine interaction data cleanly into `oxicareOS/shared/`.
- [ ] Build `POST /api/public/triage/chat` with:
  - 10KB body limit + rate limiter + 1 active AI request per visitor + `AbortController` on client disconnect.
  - Pre-model `safety.ts` urgency floor (Tier 1 / 2 / 3) that LLM cannot downgrade.
  - `ops_ai_paused` kill-switch fallback to deterministic triage.
  - `triage_ai_config` dynamic provider (`ollama` vs `gemini` vs `rules_only`) + duplicate question rejection.
- [ ] Build `GET /api/public/hospitals/match` using Haversine distance + live `hospital_ranking_weights` Remote Config from Flagsmith.
- [ ] **Verification Gate 3:** Unit tests verify Tier 3 emergency strings (EN/HI/Hinglish/TE) ALWAYS return 108/112 even when `ops_ai_paused=true`; changing `hospital_ranking_weights` JSON dynamically re-orders hospitals; raw PII never reaches AI provider.

## Phase 4: After-Chat Google Login Bridge + Doctor AI Summary + Vernacular Explainer
- [ ] Build `frontend/src/lib/triage-storage.ts` (15-min TTL `sessionStorage` save/read/wipe).
- [ ] Build `/triage` UI following `design.md` (EN/HI/TE switcher, Tier 1/2/3 cards, Geolocation + city fallback, A/B tested booking CTA `triage_handoff_cta_experiment`).
- [ ] Build `/book/confirm` post-OAuth consent page: reads pending brief, displays transparent masked preview, requires explicit consent checkbox, commits appointment + `AuditLog`, clears `sessionStorage`.
- [ ] Build `POST /api/doctor/appointments/:id/ai-summary` using local Ollama (`qwen3.5:4b`) gated by `doctor_ai_summary` (`pilot_hospitals` segment) and wire into `/doctor` workspace.
- [ ] Integrate MediSamajh's browser-only `tesseract.js` OCR Report Explainer + deterministic Medicine Safety Check into `/explainer` and add 1-click **"Explain in Hindi / Telugu"** button inside `/patient` Reports Vault (targeted via `report_explainer_bridge` for `vernacular_patients`).
- [ ] **Verification Gate 4:** Full guest → Tier 2 symptom → nearest hospital → Google OAuth → Consent → Booking → Doctor Workspace brief → Lab Report → Patient Reports Vault → Hindi explainer flow works end-to-end.

## Phase 5: Clarity UI Polish, Admin Governance UI & Full QA
- [ ] Apply Clarity Medical OS tokens (`design.md`) consistently across `/`, `/triage`, `/book/confirm`, `/patient`, `/doctor`, `/lab`, and `/admin` in Light, Dark, and System modes.
- [ ] Upgrade `/admin` dashboard with:
  - Real vs Synthetic A/B experiment tabs (`patient_report_access_experiment` & `triage_handoff_cta_experiment`) with z-test and 95% CI.
  - Live **Feature Governance Audit Log** table showing Flagsmith webhook events.
- [ ] Fix pre-existing chat token bug if still present after Better Auth migration.
- [ ] Run full test suites (`backend` + `frontend` + `shared/safety` tests) and production build (`npm run build`).
- [ ] Run automated/manual browser walkthrough (desktop + mobile viewport) verifying zero console errors and zero broken routes.
- [ ] Update root `README.md` with clear Toggle Wars Track 01 architecture diagram, Flagsmith matrix, setup steps, and 3-minute live demo script.
