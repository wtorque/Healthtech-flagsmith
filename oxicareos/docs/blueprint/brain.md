# Engineering Brain & Architectural Invariants (`brain.md`)

This document captures hard-won technical lessons (including from reverted commit `dac39a7`), non-negotiable security invariants, and system decisions. Claude MUST check this file before making any architectural shortcut.

---

## 1. Hard Lessons Reused from Commit `dac39a7`
1. **Urgency Floor Must Come From User Text, Not Just LLM Output:**
   - Always run `shared/safety.ts` directly on the user's raw message BEFORE calling the LLM. If code detects Tier 3 (Emergency) or Tier 2 (Moderate), the LLM can NEVER downgrade urgency.
2. **Small Local Model (`qwen3.5:4b`) Guardrails:**
   - Small models frequently re-ask already-answered profile fields and repeat follow-up questions.
   - **Fix:** Inject known profile facts in plain declarative prose inside the system prompt, and maintain a deterministic code-level filter that rejects duplicate follow-up questions.
3. **Resource & Concurrency Protection:**
   - Enforce **max 1 active AI inference request per visitor/patient** at a time.
   - Attach an `AbortController` to Express `req.on('close')` so abandoned browser requests immediately abort Ollama/Gemini generation.
4. **Input Hygiene & Error Safety:**
   - Public endpoints (`/api/public/*`, `/api/triage/*`) MUST enforce strict JSON body limit (`10kb`) and rate limiting.
   - Normalize emails with `.trim().toLowerCase()` everywhere.
   - Strip `+91` from Indian phone numbers ONLY when the normalized string has exactly 12 digits (`91` + 10 digits).
   - Express JSON syntax error handler must NEVER echo back raw request bodies.
5. **Skip On-Device Whisper Voice:**
   - `whisper-base` (77MB) outputs Urdu script for Hindi; `whisper-small` (249MB) breaks Telugu. Excluded from v1 to preserve fast PWA load times.

---

## 2. Never-Flaggable Safety Invariants (Hard Rule)
Flagsmith governs rollouts, configs, and UX experiments—NEVER clinical safety. The following 5 systems must ALWAYS be ON and un-flaggable:
1. Code-level emergency red-flag detector (Tier 3 → 108/112 override).
2. Dual PII redaction/masking (`privacy.ts`) prior to external AI prompts.
3. Deterministic medicine pair-interaction warnings (data-driven, never LLM-guessed).
4. Better Auth `role = "PATIENT"` lock (`input: false`) on public Google OAuth sign-ups.
5. Output dose-filter & no-diagnosis / no-prescription guardrail on AI chat responses.

---

## 3. Better Auth + Express 4.22.3 Critical Integration Rules
1. **Mount Order Trap:** `app.all("/api/auth/*", toNodeHandler(auth))` MUST be registered **BEFORE** `app.use(express.json())`. Mounting `express.json()` first causes Better Auth endpoints to hang indefinitely.
2. **OAuth Redirect State Persistence Trap:** Google OAuth navigates away from the SPA (`accounts.google.com`). Pending guest triage briefs MUST be persisted to `sessionStorage` with a 15-minute expiry before triggering `authClient.signIn.social({ provider: "google", callbackURL: "/book/confirm?from=triage" })`, then cleared immediately after DB commit.
3. **Zero-Rewrite Route Compatibility:** Replace the old JWT verification middleware with a Better Auth session adapter (`auth.api.getSession({ headers: fromNodeHeaders(req.headers) })`) that populates the exact same `req.user = { id, role, hospitalId, preferredLang }` shape so all existing clinical routes and tests remain intact.
4. **Staff vs Patient Auth Separation:**
   - Patients: Public Google OAuth (plus optional email/password fallback if `auth_provider_mode === "email_only"`).
   - Doctors / Lab / Reception / Admin: Created ONLY via Admin-protected endpoint using `emailAndPassword`. Public Google login can never grant staff access.

---

## 4. Full Flagsmith Control Plane Architecture
- **Project:** OxiCareOS (`#56953`), Server SDK in **Local Evaluation Mode** (`enableLocalEvaluation: true`, refresh interval 60s) + Client SDK hydrated from server state.
- **Zero-PII Identity Contract:**
  - Authenticated identity: `sub_` + `HMAC-SHA256(FLAGSMITH_HMAC_SECRET, betterAuthUser.id)`. NEVER send raw email, name, or phone to Flagsmith.
  - Guest identity: Ephemeral random UUID (`anon_<uuid>`).
  - **Strictly 4 Allowlisted Traits:** `role`, `hospital_id`, `preferred_lang`, `auth_method`.
- **Safe Offline Fallback:** If Flagsmith API is unreachable or key is invalid, server returns typed deterministic defaults (`Variant A`, `ops_ai_paused: false`, safe default weights) with zero unhandled exceptions.
- **Compliance Audit Webhook:** `POST /api/webhooks/flagsmith-audit` verifies `X-Flagsmith-Signature` (HMAC-SHA256) and writes every live dashboard toggle/config edit into PostgreSQL `AuditLog`.

---

## 5. Known Security & Repo Hygiene Items to Resolve
- Ensure `medicose-ai/` is gitignored or moved outside `oxicareOS/`.
- Flag for owner: Revoke any Flagsmith Account API token previously pasted in chat; backend uses ONLY `FLAGSMITH_SERVER_KEY` (Environment Server-Side Key).
- Audit & remove or document unknown `show_demo_button` flag.
- Address backend `zod` advisory safely (verify compatibility with Better Auth & Prisma before bumping major versions) and confirm `uuid` is unused/removed.

---

## 6. Decisions taken during execution (2026-11-29)

1. **Better Auth + Google OAuth deferred** (time). The after-chat bridge uses the existing JWT login plus `POST /api/v1/auth/signup`. That endpoint creates role `PATIENT` only, never reads a role from input, and requires age 18+. The redirect contract (`/book/confirm`, 15-min `sessionStorage`) is the same, so Google can be added later without UI changes.
2. **Traits: 4 + `experiment_cohort`.** `experiment_cohort` (`real` / `synthetic`) stays so simulated traffic can be excluded in Flagsmith as well. It is not personal data.
3. **No root `shared/` folder.** `backend/tsconfig.json` has `rootDir: src`, so the verbatim MediSamajh copies live at `backend/src/lib/symptom/` and `frontend/src/lib/symptom/`.
4. **API paths are versioned:** `/api/v1/public/*`, `/api/v1/webhooks/*`, `/api/v1/me/triage-bookings`, `/api/v1/clinical/appointments/:id/ai-summary`.
5. **Triage chat contract** keeps the MediSamajh shape (`language`, `profile`, `messages[]`, optional `sessionId`) and adds `tier`, `specialty`, `specialtyLabel` and `aiPaused`.
6. **Remote config provider values:** `ollama` | `rules_only`. Gemini is not wired in OxiCareOS, so health text never leaves the server.
7. **Hospitals are fictional** (OxiCare City Hospital, …) at real Hyderabad coordinates, so no real organisation is impersonated.
8. **Flagsmith environment uses v2 feature versioning.** Scripts create new features with `default_enabled` and never overwrite dashboard states. Segment overrides and kill-switch flips go through the versions API.
