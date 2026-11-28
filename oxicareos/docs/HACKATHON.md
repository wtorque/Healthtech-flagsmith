# OxicareOS × Flagsmith — Toggle Wars, Track 01: Test Something Real

OxicareOS started as a staff-only hospital management system. This upgrade adds a connected
patient journey:

**Patient → medical history → AI assistant → doctor consultation → diagnostics → prescription → follow-up**

It also runs a genuine, measurable A/B experiment on that journey, with Flagsmith deciding
who sees what.

---

## 1. What is new, existing, external or simulated

| Area | Status |
|---|---|
| Staff modules (patients, rooms, billing, chat…) | **Existing**. Now staff-only on the backend. |
| Patient portal (`/portal/*`) and self-scoped `/api/v1/me/*` | **New** |
| Unified reports (lab results + uploaded PDFs/images) | **New** |
| Doctor workspace (`/workspace`): requests, consented record, notes, follow-up, test orders, prescriptions, report review | **New** |
| Diagnostics lifecycle (catalogue → order → sample → processing → results → doctor review) and live lab page | **New**. Lab page was static before. |
| Prescription-linked pharmacy ordering + pharmacist queue | **New**. **Demonstration workflow**: no licensed pharmacy partner is connected. |
| Flagsmith flags, experiment, exposure/conversion tracking, results dashboard | **New** |
| AI health assistant | **New, live via a local open-source model** (Ollama, `qwen3.5:4b`, `AI_PROVIDER=ollama`). Consent-gated, local emergency screen before any model call, guardrail prompt (no diagnosis, no prescribing), no identifiers sent. Without Ollama the UI shows a clean "unavailable, retry" state. See `docs/ai-assistant-contract.md`. |
| Symptom check + voice + sign-up | **New.** Ported from sister app MediSamajh: public, multilingual; code decides safety; local model asks questions; on-device Whisper voice; booking hand-off; patient self sign-up. See `docs/symptom-chat.md`. |
| Simulated experiment traffic | **Synthetic.** `npm run db:seed:experiment` creates 200 simulated patients with assumed behaviour rates, reported only under *Synthetic / demo*. It demonstrates the analysis pipeline and is not evidence for the hypothesis. |
| `doctor_ai_summary` | Flag wired; shows "not connected". No summaries are generated. |
| Demo patients and their clinical data | **Synthetic**. Accounts are `isSynthetic=true`; values are illustrative. |
| Experiment results on the **Synthetic / demo** tab | **Simulated by people clicking demo accounts**. Never presented as real findings. |

## 2. Architecture

```
Browser (Next.js 16)                       Express API                                   Flagsmith
────────────────────                       ───────────                                   ─────────
/portal/reports ──GET /experiments/:key/assignment──▶ resolveAssignment()
   │                                          │  stored assignment? ─ yes ─▶ reuse (sticky)
   │                                          │  no ─▶ getIdentityFlags(sub_HMAC, traits) ───▶ multivariate A/B
   │                                          │        store ExperimentAssignment
   ◀── { variant: "B", tracked: true } ───────┘
   │
   │ render Variant B; when visible on screen:
   ├──POST /experiments/:key/events {exposure, renderedVariant}──▶ ExperimentEvent (dedupe) ──▶ trackExposureEvent
   │
   ├──GET /me/reports/:id ─────────────────────────────────────▶ deliver report
   │                                                         └─▶ report_access_completed ──▶ trackEvent
   │
Admin /experiments ──GET /experiments/:key/results──▶ analyzeExperiment() (z-test, CI, time to access)
```

Code map:

| Concern | Location |
|---|---|
| SDK init, fallbacks, events mirror | `backend/src/lib/flagsmith/client.ts` (the only file that imports the SDK) |
| Feature registry + fallback values | `backend/src/lib/flagsmith/features.ts` |
| Pseudonymous identity | `backend/src/lib/flagsmith/subject.ts` |
| Trait allowlist | `backend/src/lib/flagsmith/traits.ts` |
| Backend rollout gate (`requireFeature`) | `backend/src/lib/flagsmith/evaluate.ts` |
| Experiment definition | `backend/src/lib/experiments/registry.ts` |
| Sticky assignment | `backend/src/lib/experiments/assignment.ts` |
| Event recording, dedupe, property allowlist | `backend/src/lib/experiments/events.ts` |
| Statistics | `backend/src/lib/experiments/analysis.ts` |
| Browser flags context | `frontend/src/lib/features.tsx` |
| `useExperiment` hook | `frontend/src/hooks/use-experiment.ts` |
| Browser events | `frontend/src/services/experiment-events.ts` |
| Exposure-on-visibility | `frontend/src/components/experiments/ExposureBoundary.tsx` |
| Variant A / Variant B | `frontend/src/components/reports/TraditionalReportList.tsx` / `GuidedReportAccess.tsx` |
| Results dashboard | `frontend/src/app/(dashboard)/experiments/page.tsx` |

## 3. The experiment

**Key:** `patient_report_access_experiment` (version 1)

**Hypothesis:** An improved guided report-access experience will increase the percentage
of patients who successfully access their medical reports.

**Population:** signed-in users with role `PATIENT`. Staff are ineligible.

**Variants:**

| | A — Traditional (control) | B — Guided |
|---|---|---|
| Layout | One flat table, newest first | "Start here" card for the newest ready result |
| Availability | Status text column | Ready / processing / awaiting-sample summary + per-report explanation |
| Navigation | None | Category tabs with counts |
| Search | None | Search by name or category |
| Access | "View" → modal | One click, inline results/preview |
| Next steps | None | Book sample collection, discuss with a doctor, doctor-reviewed indicator |

**What is never experimented on:** diagnosis, triage, dosage, emergency handling or
clinical thresholds. The experiment changes report *navigation* only. Both variants show
identical clinical content.

### Assignment

1. The backend derives `sub_<HMAC(user id)>` and asks Flagsmith for that identity's flags.
2. Flagsmith buckets the identity into `A` or `B` (multivariate 50/50, deterministic per identity).
3. The first answer is stored in `experiment_assignments`. That row wins from then on.
   It survives logout, new devices, Flagsmith percentage edits and Flagsmith outages.
4. No trustworthy answer means control, **untracked**. That covers a flag that is off,
   Flagsmith unreachable, an identity outside Flagsmith's experiment rollout, or an
   unknown value. Fallback traffic never pollutes results.

### Events

| Event | Observed by | Rule |
|---|---|---|
| `exposure` | browser | Fired when the variant UI with real data is ≥ 20% on screen. One per subject per version (DB unique key). Rejected if the rendered variant ≠ the stored variant. |
| `report_list_viewed` | browser | With exposure; `resultCount` only |
| `report_search_used` | browser | First search per page view (Variant B only, since A has no search) |
| `report_access_started` | browser | User clicked to open a ready report |
| `report_access_failed` | browser + server | Network/render failure (browser), 404/storage error (server) |
| `report_access_completed` | **server only** | Recorded when the API actually delivers a completed lab result or streams a file. The browser cannot send it. |

All events need a stored assignment and a prior exposure. The variant always comes from
the server. Retries reuse a client UUID, so they are idempotent. Properties are allowlisted
coarse values (category, surface, count, reason): **no report titles, results or IDs**.

Every recorded event is also sent to Flagsmith's events API (`trackExposureEvent` /
`trackEvent`), so the same experiment can be read in Flagsmith Experimentation.

### Metrics

| Metric | Definition |
|---|---|
| **Primary: report access completion rate** | exposed subjects with ≥1 `report_access_completed` after their first exposure ÷ exposed subjects |
| Time to access | first exposure → first completion, per subject; median and p75 |
| Failure rate | exposed subjects with ≥1 `report_access_failed` ÷ exposed subjects |

**Analysis:** a two-sided two-proportion z-test (pooled SE), an unpooled 95% CI for B − A,
and relative lift. No conclusion is drawn below **30 exposed users per variant**, and the
dashboard says "Insufficient data". Real users and synthetic/demo accounts are always
analysed separately.

### Why Flagsmith is essential here

- **Assignment is decided outside the code.** The split, the kill switch, demo identity
  overrides and gradual rollout all change in the Flagsmith dashboard without a deploy.
- **Deterministic bucketing per identity** keeps a patient's experience consistent, which
  matters in healthcare where a UI that flips erodes trust.
- **Server-side evaluation** keeps the server key and patient context off the browser.
  Flagsmith sees only a pseudonym and three coarse traits.
- **Segments and traits** (`user_type`, `experiment_cohort`) let the same flags roll the
  AI assistant out to 10% of real patients while excluding synthetic accounts.
- **Exposure and conversion events in Flagsmith** give an independent view that can be
  cross-checked against OxicareOS's own dashboard.
- **Flags gate rollout, never access.** `requireFeature` hides an endpoint when it is off.
  Authorization (role, ownership, consent, care relationship) is checked separately.

## 4. Security and privacy changes

- All existing staff modules are now **deny-by-default for non-staff**. Before, any
  signed-in account could read every patient and lab result.
- `/auth/register` is **admin-only**. Before, it was public and accepted `role: "ADMIN"`.
  Patient accounts are created from the patient record
  (`POST /patients/:id/portal-account`).
- Zod validation replaces mass assignment on patient update, lab order and medicine create.
  Stock changes are atomic.
- Patient routes resolve the patient from the session, never from the request. Another
  patient's report returns 404.
- Doctor record access needs a care relationship (an appointment) **and** the patient's
  `SHARE_RECORDS_WITH_CARE_TEAM` consent. Record and file reads are audit-logged.
- Uploads: PDF/PNG/JPEG only, checked by magic bytes; 5 MB limit; random storage keys
  outside the web root; served with `nosniff` and `no-store`.
- `backend/.env` and `backend/prisma/dev.db` are no longer tracked.
  **The old secrets remain in the original repository's history: rotate `JWT_SECRET`,
  `JWT_REFRESH_SECRET` and `SESSION_SECRET`.**

## 5. Setup

```bash
# Backend
cd backend
cp .env.example .env            # set JWT/SESSION secrets, FLAGSMITH_IDENTITY_SALT
npm install
npm run db:generate && npm run db:push && npm run db:seed
PORT=5050 npm run dev           # macOS AirPlay Receiver occupies :5000 by default

# Frontend
cd ../frontend
echo 'NEXT_PUBLIC_API_URL=http://localhost:5050/api/v1' > .env.local
npm install && npm run dev      # http://localhost:3000

# Tests
cd ../backend && npm test       # 48 tests: RBAC, scoping, assignment, events, stats, privacy, AI boundary
```

Then follow `docs/flagsmith-setup.md` to create the five flags and add `FLAGSMITH_SERVER_KEY`.

### Demo logins

| Role | Email | Password |
|---|---|---|
| Admin | `admin@hospital.com` | `Admin@123456` |
| Doctor | `anita.mehta@hospital.com` | `Doctor@123456` |
| Patient (synthetic) | `priya.sharma@patient.demo` | `Patient@123456` |
| Patient (synthetic) | `rajesh.kumar@patient.demo` | `Patient@123456` |
| Patient (synthetic) | `anjali.singh@patient.demo` / `mohammed.ali@patient.demo` | `Patient@123456` |

## 6. Demo script (≈ 7 minutes)

0. **Symptom check** (signed out): `/symptom-check`. Speak or type symptoms, answer the tap
   questions, get urgency and doctor type. Try "chest pain" for the emergency card. Then
   **Create account**: the consultation form is pre-filled. Show the three new flags in
   Flagsmith (`symptom_chat`, `symptom_chat_voice`, `patient_signup`) and toggle voice off live.
1. **Existing product** — sign in as admin: staff dashboard, patients, rooms (unchanged).
2. **Flagsmith** — show the project: 5 features, `patient_report_access_experiment` multivariate A/B 50/50.
3. **Experiments page** (admin) — hypothesis, status *Running*, demo-account identities. Copy Priya's and Rajesh's identities; in Flagsmith set identity overrides Priya → `B`, Rajesh → `A` (do this before their first visit).
4. **Variant B** — sign in as Priya → *My reports*: "Start here" card, availability summary, categories, search, inline results. Open the Lipid Profile.
5. **Stability** — sign out and back in, or use another browser: still Variant B.
6. **Variant A** — sign in as Rajesh → *My reports*: the traditional table and modal.
7. **Events** — back on *Experiments → Synthetic / demo*: exposures, completions, time to access. Point out that the *Real users* tab is empty and the interpretation says "Insufficient data". Nothing is manufactured.
8. **Kill switch** — turn the experiment flag off in Flagsmith. The status shows *Stopped*; a new patient sees Variant A and nothing is tracked.
9. **Journey** — as Priya: request a consultation (try the reason "chest pain" to show the emergency guidance), view diagnostics progress, request the Atorvastatin prescription from the pharmacy, open the AI assistant (turn on `patient_ai_assistant` first; Ollama must be running), grant consent, ask "Explain my lipid report", then try "I have chest pain" to show that the emergency guidance is answered locally.
10. **Doctor** — sign in as Dr. Anita → *My workspace*: accept the request, open Priya's consented record, review the ECG, write notes and set a follow-up, order a TSH test, issue a prescription.
11. **Pharmacy** — sign in as admin → *Prescription orders*: verify → ready → dispense (stock is deducted).

## 7. Known limitations

- The AI assistant and AI doctor summary are **not connected**. Only the adapter, consent,
  storage and emergency screen exist.
- Pharmacy fulfilment is a demonstration workflow. There is no licensed partner, payment or delivery.
- No real-user results exist yet. The minimum is 30 exposed patients per variant.
- Consent for record sharing is patient-wide, not per doctor.
- Pre-existing issues remain outside this scope: the chat token bug, static dashboard,
  appointments, billing, doctor and reports pages, `count()+1` IDs in old modules, tokens in
  `localStorage`, and no refresh-token endpoint. See `OXICAREOS.md` §19.
- Single-tenant. Multi-hospital tenancy, FHIR/ABDM adapters and localisation are roadmap items.
- The UI passes typecheck, lint (for changed files) and a production build. Browser
  walkthroughs should still be done before presenting.

## 8. Roadmap

1. Connect the AI service once its contract is confirmed; add the doctor summary contract.
2. A tenant (`hospitalId`) on every record, enforced in the same scoping helpers.
3. A FHIR R4 export of reports and prescriptions, then an ABDM (ABHA) adapter.
4. A licensed pharmacy and laboratory partner adapter behind the existing order and test workflows.
5. A sequential-testing guardrail on the experiment dashboard. A second experiment on
   diagnostic booking reminders, which is non-clinical.
