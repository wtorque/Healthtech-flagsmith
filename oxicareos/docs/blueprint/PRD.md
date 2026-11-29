# Product Requirements Document (PRD)
## OxiCareOS × MediSamajh: End-to-End Connected Healthcare OS

### 1. Executive Summary
Indian healthcare suffers from a two-sided breakdown:
1. **Patient-Side Gap:** Citizens struggle to judge whether symptoms need home care or a specialist, often panic-searching online or visiting the wrong doctor, and cannot understand complex English lab reports or prescriptions.
2. **Clinic/Hospital-Side Gap:** Small and mid-size clinics run on fragmented paper registers, disconnected labs, and manual histories—while sending real patient clinical records to third-party cloud LLMs creates severe privacy risks.

**Solution:** A unified, privacy-first healthcare platform merging **MediSamajh's zero-friction patient triage & report literacy** with **OxiCareOS's full-lifecycle clinical OS**, using an **After-Chat Google Login (Lazy Auth)** flow, **PostgreSQL + Better Auth**, **local Ollama clinical AI**, and a **Flagsmith-governed control plane** for Toggle Wars Track 01.

---

### 2. Core User Personas
1. **Guest / Patient (Mobile-first, EN/HI/TE):** Wants fast symptom clarity without a login wall, nearest right specialist when needed, 1-click Google booking, and a permanent digital Reports Vault with simple vernacular explanations.
2. **Doctor (Desktop-first):** Wants a 1-page pre-consultation AI brief (from consented triage + past reports), structured e-prescriptions, diagnostic ordering, and report sign-off.
3. **Lab Technician & Reception / Admin Staff (Desktop-first):** Manages live bookings/queues, diagnostic sample lifecycle (`ordered → collected → processing → result_uploaded → doctor_reviewed`), pharmacy demo fulfillment, and Flagsmith feature governance audit logs.

---

### 3. End-to-End User Journey (The Two-Zone Flow)

#### Zone 1: Guest / Zero-Auth Front Door (No Login Required, Zero DB Writes)
1. **Symptom Triage Chat (EN / HI / Hinglish / TE):**
   - Patient describes symptoms in plain language.
   - Deterministic `shared/safety.ts` evaluates raw user text BEFORE any AI call.
   - AI asks 2–4 targeted follow-up questions (duration, severity 1–10, age group, existing conditions)—never repeating answered questions.
2. **3-Tier Severity Classification:**
   - **Tier 1 (Mild / Self-Care):** Safe home care guidance, hydration/rest advice, clear "see a doctor if unresolved in 24–48h" warning, strict no-diagnosis / no-prescription disclaimer. Ends cleanly with zero account needed.
   - **Tier 2 (Moderate / Specialist Needed):** Maps symptoms to exact Medical Specialty (e.g., ENT, General Physician, Dermatology, Orthopedics). Triggers browser Geolocation (with manual city fallback) to rank nearest verified hospitals & doctors using Flagsmith-configured weights (`specialty`, `distance`, `next_slot`).
   - **Tier 3 (Emergency / Red-Flag Override):** Hardcoded code-level detection (chest pain, breathing difficulty, stroke signs, severe bleeding, high fever + seizures). Immediately halts chat, displays **108 / 112 emergency dial banner**, and routes to nearest ER.
3. **Standalone Vernacular Utilities (Accessible Pre- or Post-Login):**
   - **Browser-side Report & Prescription Explainer:** `tesseract.js` OCR in-browser → dual PII masking (`privacy.ts`) → plain-language explanation in EN/HI/TE.
   - **Deterministic Medicine Safety Check:** Brand → generic fuzzy lookup + pair-by-pair interaction warnings from structured data files (never decided by AI, never gated off by flags).

#### The Bridge: After-Chat Google Login (Lazy Auth + Explicit Consent)
1. Guest clicks **"Book Nearest Doctor & Share Summary"** on a Tier 2 hospital/doctor card.
2. Frontend stores `{ maskedBrief, hospitalId, doctorId, slot, createdAt }` in `sessionStorage` (15-min TTL).
3. Patient authenticates in 1 click via **Better Auth Google OAuth** (`callbackURL: /book/confirm?from=triage`).
4. On return, Patient sees a transparent **Consent Preview** of the exact masked triage brief.
5. Patient checks consent → Booking is committed to PostgreSQL, brief attaches to Doctor Workspace, `PATIENT_CONSENT_TRIAGE_HANDOFF` is written to `AuditLog`, and `sessionStorage` is wiped.

#### Zone 2: Authenticated OxiCareOS Clinical Platform
1. **Patient Portal:**
   - Overview, Appointments, Diagnostics tracking, Prescriptions, History, Privacy & Consent Controls.
   - **Reports Vault:** View verified hospital lab reports (governed by `patient_report_access_experiment` A/B test) + 1-click **"Explain in Hindi / Telugu"** powered by MediSamajh explainer.
   - **Local AI Health Assistant:** Consented Q&A running on local Ollama (`qwen3.5:4b`) with PII redaction and dose-filter guardrails.
2. **Doctor Workspace:**
   - Incoming appointment requests with attached **Pre-Consultation Triage Brief**.
   - **AI Doctor Summary (`doctor_ai_summary`):** Local Ollama synthesizes patient's consented history + triage brief + latest lab deltas into a structured 5-bullet clinical summary (gated by Flagsmith `pilot_hospitals` segment).
   - Order Diagnostics, write e-Prescriptions, review & release Lab Reports.
3. **Lab & Diagnostics Lifecycle:**
   - Catalogue → Order → Sample Collection → Processing → Live Result Upload → Doctor Review → Auto-sync to Patient Reports Vault.
4. **Pharmacy Module (Demo Mode):**
   - Clearly labeled demo ordering workflow gated by `pharmacy_ordering`.
5. **Admin Governance & Experimentation Console:**
   - Live A/B Experiment Analytics (sticky bucketing, exposure/conversion, z-test, 95% CI, lift, time-to-access; clearly separating *Synthetic Seeded Data* vs *Real Users*).
   - **Feature Governance Audit Log:** Real-time PostgreSQL table populated by Flagsmith Webhooks showing every live flag/config change.

---

### 4. Non-Functional & Compliance Requirements
- **Privacy by Design:** Zero raw PII sent to Flagsmith or external LLMs. Hospital clinical records stay on-server with local Ollama.
- **Resilience:** App must never crash if Flagsmith, Ollama, or Geolocation is unavailable (graceful deterministic fallbacks).
- **Performance:** Backend flag evaluation must add 0ms network overhead per API request (Flagsmith Local Evaluation Mode).
- **Honest Metrics:** Simulated A/B datasets must be tagged `isSynthetic: true` and displayed separately from real user traffic.
