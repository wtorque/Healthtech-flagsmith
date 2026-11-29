# Phased Execution Plan & Verification Checklist (`tasks.md`)

Execute strictly in order. Do NOT skip verification gates between phases.

---

## Execution log — 2026-11-29

**Scope decision (with the owner, 12:50 IST):** the full plan was estimated at 12–14 h against ~7 h to the deadline, so the owner chose the recommended cut.
- **Deferred:** Better Auth + Google OAuth, the OCR report explainer and medicine-safety port, and the global Clarity re-theme.
- **Stand-in for Google OAuth:** the existing email/password login plus a new patient self sign-up, with the same after-chat redirect to `/book/confirm`.
- **Webhook:** built and verified with signed requests. No public tunnel.

**Verification gates:**
- **Gate 1:** ✅ PostgreSQL. ⏸ Better Auth deferred.
- **Gate 2:** ✅ Live: `ops_ai_paused` flipped in Flagsmith reached the app in 17 s with no restart.
- **Gate 3:** ✅ 15 tests.
- **Gate 4:** ✅ Full browser run (headless Chrome, 0 console errors):
  - guest triage → Tier 2 → nearest doctors → sign-up → consent → booking
  - doctor accepts → triage brief → AI summary (pilot hospital)
  - admin governance panel
  - CTA experiment exposure + conversion recorded
- **Tests:** backend 208/208, frontend 8/8, production build 32/32 routes.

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
- [x] Update `backend/prisma/schema.prisma` to `provider = "postgresql"`. (`oxicare_os` + `oxicare_os_test`; searches made case-insensitive)
- [~] Added `Hospital` (lat/lng, code, isPilot), Doctor `hospitalId`/`rating`/`nextAvailableSlot`, Appointment `triageBrief` (Json) + `triageUrgencyTier` + `triageConsentAt`, AuditLog `category`/`metadata` (+ nullable `userId`). `ExperimentEvent.isSynthetic` already existed. ⏸ Better Auth tables deferred.
- [x] Schema applied with `prisma db push` (no migration history existed). Seed: 3 **fictional** Hyderabad hospitals at real coordinates, 9 doctors incl. General Physician ×2, ENT, Dermatology, Gynecology, Cardiology, Priya/Rajesh demo patients.
- [ ] ⏸ Deferred: Better Auth + Google OAuth. Interim: `POST /auth/signup` creates PATIENT only (role never read from input).
- [ ] ⏸ Deferred with Better Auth.
- [ ] ⏸ Deferred with Better Auth.
- [ ] ⏸ Deferred with Better Auth.
- [ ] **Verification Gate 1:** Existing clinical API tests pass on PostgreSQL; Google OAuth login creates a `PATIENT` user; attempting to pass `role: "ADMIN"` on signup is rejected/ignored; Staff login accesses `/doctor` and `/lab` while `PATIENT` gets `403`.

## Phase 2: Full Flagsmith Control Plane (Local Eval + Remote Config + Webhooks)
- [x] Local Evaluation (`lib/flagsmith/client.ts`, refresh 15 s) + typed Remote Config (`lib/flagsmith/remote-config.ts`: `triage_ai_config`, `hospital_ranking_weights`). `auth_provider_mode` deferred with Better Auth.
- [x] `sub_<HMAC>` identities; traits `role`, `hospital_id`, `preferred_lang`, `auth_method` **+ `experiment_cohort`** (kept on purpose so synthetic traffic stays separable in Flagsmith; see brain.md §6).
- [x] `POST /api/v1/webhooks/flagsmith-audit` (raw-body HMAC, timing-safe; author emails never stored).
- [x] `legacy_static_modules` hides billing, doctors, reports, staff appointments list (nav + page notice).
- [x] Tests: `tests/flagsmith-control.test.ts`, `tests/privacy.test.ts`, `tests/api.test.ts`.
- [x] **Verification Gate 2:** tests pass; live kill-switch flip reached the app in 17 s, no restart.

## Phase 3: Shared Safety Core + Guest Triage + Geospatial Hospital Matching
- [~] `safety.ts` + `privacy.ts` ported verbatim to `backend/src/lib/symptom/` and `frontend/src/lib/symptom/` (not a root `shared/`: backend `rootDir` is `src`; see brain.md §6). Medicine interaction data deferred with the explainer.
- [x] Build `POST /api/v1/public/triage/chat` with:
  - 10KB body limit + rate limiter + 1 active AI request per visitor + `AbortController` on client disconnect.
  - Pre-model `safety.ts` urgency floor (Tier 1 / 2 / 3) that LLM cannot downgrade.
  - `ops_ai_paused` kill-switch fallback to deterministic triage.
  - `triage_ai_config` dynamic provider (`ollama` vs `gemini` vs `rules_only`) + duplicate question rejection.
- [x] `GET /api/v1/public/hospitals/match` (+ `/nearest` for Tier 3) — Haversine + live weights (`lib/hospitals/match.ts`).
- [x] **Verification Gate 3:** `tests/public-triage.test.ts` (15 tests).

## Phase 4: After-Chat Google Login Bridge + Doctor AI Summary + Vernacular Explainer
- [x] Build `frontend/src/lib/triage-storage.ts` (15-min TTL `sessionStorage` save/read/wipe).
- [x] `/triage` (EN/HI/TE, Tier 1/2/3 cards, geolocation + Hyderabad fallback, A/B CTA). `/` redirects here.
- [x] `/book/confirm` (after email sign-in / sign-up instead of Google OAuth).
- [x] `POST /api/v1/clinical/appointments/:id/ai-summary` + workspace card; segment `pilot_hospitals` (hospital_id IN hosp_hyd_01, hosp_hyd_02) created in Flagsmith.
- [ ] ⏸ Deferred: OCR explainer + medicine safety check + `report_explainer_bridge`.
- [~] **Verification Gate 4:** browser-verified guest → Tier 2 → nearest doctors → sign-up → consent → booking → doctor brief → AI summary. Google OAuth and the Hindi explainer are deferred; lab → reports vault is the existing, previously verified flow.

## Phase 5: Clarity UI Polish, Admin Governance UI & Full QA
- [ ] Apply Clarity Medical OS tokens (`design.md`) consistently across `/`, `/triage`, `/book/confirm`, `/patient`, `/doctor`, `/lab`, and `/admin` in Light, Dark, and System modes.
- [x] Upgrade `/experiments` (admin) with:
  - Real vs Synthetic A/B experiment tabs (`patient_report_access_experiment` & `triage_handoff_cta_experiment`) with z-test and 95% CI.
  - Live **Feature Governance Audit Log** table showing Flagsmith webhook events.
- [ ] Fix pre-existing chat token bug if still present after Better Auth migration.
- [x] Run full test suites (`backend` + `frontend` + `shared/safety` tests) and production build (`npm run build`).
- [ ] Run automated/manual browser walkthrough (desktop + mobile viewport) verifying zero console errors and zero broken routes.
- [ ] Update root `README.md` with clear Toggle Wars Track 01 architecture diagram, Flagsmith matrix, setup steps, and 3-minute live demo script.
