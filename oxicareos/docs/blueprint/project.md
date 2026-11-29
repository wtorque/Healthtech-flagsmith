# Technical Architecture & Project Blueprint (`project.md`)

## 1. Tech Stack
- **Frontend:** Next.js `16.4.6` (App Router, TypeScript, Tailwind CSS, Clarity Design Tokens, `tesseract.js` client-side OCR, `flagsmith` client SDK, `better-auth/react`).
- **Backend:** Express `4.22.3` (TypeScript), Better Auth (`better-auth/node`, Prisma Adapter), `flagsmith-nodejs` (Local Evaluation Mode), `zod` validation, `express-rate-limit`.
- **Database:** PostgreSQL 16 + Prisma ORM (migrated from SQLite `dev.db`).
- **AI Engines:**
  - **Clinical / Authenticated AI:** Local Ollama (`qwen3.5:4b`) — zero cloud data egress.
  - **Vernacular Guest Triage & Report Explainer:** Local Ollama primary OR Gemini (`gemini-3.8-flash` with masked text only) dynamically switchable via Flagsmith `triage_ai_config` JSON + offline deterministic fallback.

---

## 2. Unified Directory Structure (Inside `oxicareOS/`)
```text
oxicareOS/
├── docs/blueprint/               # PRD.md, brain.md, project.md, tasks.md, design.md
├── shared/                       # Shared deterministic clinical & safety logic
│   ├── safety.ts                 # Ported verbatim from MediSamajh (EN/HI/Hinglish/TE red flags)
│   ├── privacy.ts                # Ported verbatim from MediSamajh (PII masking)
│   ├── medicine-safety.ts        # Deterministic brand->generic & pair interaction checker
│   └── flagsmith-types.ts        # Typed Remote Config schemas & safe fallback defaults
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma         # PostgreSQL schema (Better Auth + Clinical + Handoff + Audit)
│   │   └── seed.ts               # Seed hospitals (with lat/lng), doctors, Priya/Rajesh demo accounts
│   ├── src/
│   │   ├── lib/
│   │   │   ├── auth.ts           # Better Auth config (Google OAuth + Staff Email/Pass + RBAC)
│   │   │   ├── flagsmith.ts      # Local Evaluation client, HMAC identity, Remote Config parser
│   │   │   └── ollama.ts         # Local qwen3.5:4b client with AbortController & dose filter
│   │   ├── middleware/
│   │   │   ├── requireAuth.ts    # Better Auth session -> req.user adapter
│   │   │   ├── requireRole.ts    # RBAC guard (PATIENT, DOCTOR, LAB, RECEPTION, ADMIN)
│   │   │   └── rateLimit.ts      # Public 10KB limit + 1 active AI request per visitor
│   │   └── routes/
│   │       ├── publicTriage.ts   # Guest chat, safety check, hospital geospatial match
│   │       ├── appointments.ts   # Consented handoff booking + Doctor queue
│   │       ├── doctor.ts         # Workspace, AI Doctor Summary (Ollama), prescriptions, orders
│   │       ├── diagnostics.ts    # Lab lifecycle + report publishing
│   │       ├── experiments.ts    # A/B tracking, z-test, 95% CI, synthetic vs real split
│   │       └── webhooks.ts       # POST /api/webhooks/flagsmith-audit (HMAC verified)
└── frontend/
    └── src/
        ├── ui/                   # Clarity Design System primitives & tokens (Light/Dark/System)
        ├── lib/
        │   ├── auth-client.ts    # Better Auth React client (Google signIn + callbackURL)
        │   ├── flagsmith-client.ts
        │   ├── ocr.ts            # Browser-only tesseract.js + privacy.ts masking
        │   └── triage-storage.ts # 15-min TTL sessionStorage bridge for OAuth redirect
        └── app/
            ├── page.tsx          # Unified Landing + Instant Guest Triage Entry (EN/HI/TE)
            ├── triage/           # Guest Symptom Chat + Tier 1/2/3 Cards + Nearest Hospital Map/List
            ├── explainer/        # Browser OCR Report Explainer + Medicine Safety Check
            ├── book/confirm/     # Post-Google-OAuth Consent Preview & Booking Commit
            ├── patient/          # Patient Portal (Reports Vault + A/B Experiment + Local AI)
            ├── doctor/           # Doctor Workspace (Triage Brief + Ollama AI Doctor Summary)
            ├── lab/              # Live Diagnostics & Lab Result Upload
            └── admin/            # Experiments Dashboard + Flagsmith Governance Audit Log
```

---

## 3. PostgreSQL Prisma Schema Additions
Ensure `datasource db { provider = "postgresql"; url = env("DATABASE_URL") }` and include:
1. **Better Auth Models:** `User` (with `role`, `hospitalId`, `preferredLang`, `phone`), `Session`, `Account`, `Verification`.
2. **Hospital & Doctor Geospatial Fields:**
   - `Hospital`: `id`, `name`, `city`, `address`, `latitude Float`, `longitude Float`, `emergencyPhone`, `isPilot Boolean`.
   - `DoctorProfile`: `id`, `userId`, `hospitalId`, `specialty`, `consultationFee Int`, `rating Float`, `nextAvailableSlot DateTime`.
3. **Appointment + Triage Brief:**
   - `Appointment`: links `patientId`, `doctorId`, `hospitalId`, `slotTime`, `status`, `triageBriefJson Json?`, `triageConsentAt DateTime?`, `triageUrgencyTier String?`.
4. **Compliance Audit Log:**
   - `AuditLog`: `id`, `category` (`CLINICAL_CONSENT` | `FLAGSMITH_GOVERNANCE` | `AUTH`), `actorId`, `action`, `metadata Json`, `createdAt`.
5. **Experiment Events:**
   - `ExperimentEvent`: `id`, `experimentKey`, `pseudoUserId`, `variant`, `eventType` (`exposure` | `conversion`), `timeToActionMs Int?`, `isSynthetic Boolean @default(false)`, `createdAt`.

---

## 4. Complete Flagsmith Control Plane Specification

| Flag Key | Type | Scope / Segment | Default Safe Fallback |
|---|---|---|---|
| `triage_ai_config` | Remote Config (JSON) | Global | `{"provider":"ollama","max_guest_turns":8,"temperature":0.2}` |
| `hospital_ranking_weights` | Remote Config (JSON) | Global | `{"specialty":0.45,"distance":0.35,"slot":0.20,"radius_km":20}` |
| `after_chat_google_auth` | Boolean + Rollout | Global | `true` |
| `auth_provider_mode` | Remote Config (String) | Global | `"google_and_email"` |
| `guest_triage_entry` | Boolean | Global | `true` |
| `doctor_ai_summary` | Boolean | Segment: `pilot_hospitals` | `false` |
| `report_explainer_bridge` | Boolean | Segment: `vernacular_patients` | `true` |
| `patient_report_access_experiment` | Multivariate (A 50 / B 50) | Global (Overrides: Priya→B, Rajesh→A) | `"variant_a"` |
| `triage_handoff_cta_experiment` | Multivariate (A 50 / B 50) | Global | `"book_nearest"` |
| `ops_ai_paused` | Boolean (Kill-Switch) | Global | `false` |
| `diagnostic_booking` | Boolean | Global | `true` |
| `pharmacy_ordering` | Boolean (Demo) | Segment: `pilot_hospitals` | `true` |
| `legacy_static_modules` | Boolean | Global (OFF in Prod/Demo) | `false` |

### Flagsmith Segments to Configure
- `pilot_hospitals`: `hospital_id` IN `["hosp_hyd_01", "hosp_hyd_02"]`
- `vernacular_patients`: `role == "PATIENT"` AND `preferred_lang != "en"`
- `verified_staff_only`: `role` IN `["DOCTOR", "LAB", "ADMIN"]`

---

## 5. Key API Contracts
- `POST /api/public/triage/chat` — Body `{ sessionId, message, language, profile?, history[] }` (10KB max). Runs `safety.ts` first, returns `{ tier: 1|2|3, reply, specialty?, redFlagTriggered, maskedSummary?, aiPaused }`.
- `GET /api/public/hospitals/match?specialty=ENT&lat=17.385&lng=78.486` — Reads `hospital_ranking_weights` from Flagsmith Local Eval, computes Haversine distance + composite score, returns top 5 ranked doctors/hospitals + weights used.
- `POST /api/appointments` (Auth: `PATIENT`) — Accepts `{ doctorId, hospitalId, slotTime, triageBrief?, consentAccepted: boolean }`. Writes appointment + `AuditLog`.
- `POST /api/doctor/appointments/:id/ai-summary` (Auth: `DOCTOR`, gated by `doctor_ai_summary`) — Calls local Ollama `qwen3.5:4b` on masked/redacted clinical context; returns structured 5-bullet doctor brief.
- `POST /api/webhooks/flagsmith-audit` — Verifies HMAC signature, parses Flagsmith change payload, inserts into `AuditLog`.

---

## 6. Required Environment Variables
```env
# Backend (.env — NEVER commit)
DATABASE_URL="postgresql://oxicare:oxicare@localhost:5432/oxicare_os?schema=public"
BETTER_AUTH_SECRET="<32+ byte random hex>"
BETTER_AUTH_URL="http://localhost:4000"
GOOGLE_CLIENT_ID="<google-oauth-client-id>"
GOOGLE_CLIENT_SECRET="<google-oauth-client-secret>"
FRONTEND_URL="http://localhost:3000"
OLLAMA_BASE_URL="http://localhost:11434"
OLLAMA_MODEL="qwen3.5:4b"
GEMINI_API_KEY="<optional-paid-key-for-vernacular-explainer>"
FLAGSMITH_SERVER_KEY="<server-side-env-key>"
FLAGSMITH_HMAC_SECRET="<32+ byte random hex>"
FLAGSMITH_WEBHOOK_SECRET="<webhook-signing-secret>"

# Frontend (.env.local — NEVER commit)
NEXT_PUBLIC_API_URL="http://localhost:4000"
NEXT_PUBLIC_FLAGSMITH_CLIENT_KEY="<client-side-env-key>"
```
