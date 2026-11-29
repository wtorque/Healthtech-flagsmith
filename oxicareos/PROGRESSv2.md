# Progress v2: OxiCareOS and MediSamajh

Snapshot on **2026-11-29** of both products: what is built, what is not, and what is
waiting on someone.

**Legend:** ✅ done and verified · 🟡 partial, demo-only or not verified · ❌ not done · 👤 needs you

---

## 1. The two products

| | **OxiCareOS** | **MediSamajh** (folder `medicose-ai/health-report-app`) |
|---|---|---|
| For | Hospitals (staff, doctors, lab, pharmacy) **and** their patients | Patients directly, especially rural and elderly people in India |
| What it does | Hospital OS and patient portal: reports, appointments, diagnostics, prescriptions, pharmacy orders, an AI assistant | Explains lab reports and prescriptions in simple words, warns about risky medicine combinations, symptom guide, doctor–patient translator |
| Accounts / data | Login (JWT), database (Prisma, SQLite by default), consent, audit log | No login, no database, nothing stored |
| Languages | English | English, हिन्दी, తెలుగు |
| AI | Local open-source model through Ollama (`qwen3.5:4b`), free, data stays on the server | Google Gemini (`gemini-3.8-flash` with fallbacks), plus an offline demo mode |
| Flagsmith | Server-side SDK, project **OxiCareOS (#56953)** | Client-side SDK with its own environment key |
| Repository | `github.com/wtorque/oxicareOS` (**public**) | `github.com/SaharanVishal07/health-report-app`, a separate git repo |
| Hackathon | Toggle Wars, Track 01 | Toggle Wars, Track 01 |

**Integration status:**
- The two products are **not connected** right now.
- On 2026-11-29 MediSamajh's symptom guide was ported into OxiCareOS, together with voice input and patient sign-up. All of that was **reverted** the same day at your request (commit `dac39a7`), and the 3 extra Flagsmith flags were deleted.
- What we learned from that attempt is in §4.

---

## 2. OxiCareOS

### Status at a glance

| Area | Status | Notes |
|---|---|---|
| Patient portal | ✅ | Overview, reports, appointments, diagnostics, prescriptions, history, privacy and consent |
| Doctor workspace | ✅ | Requests, consented record, notes, follow-up, test orders, prescriptions, report review |
| Diagnostics lifecycle | ✅ | Catalogue → order → sample → processing → results → doctor review |
| Lab page | ✅ | Live data (was static) |
| Pharmacy ordering | 🟡 | Full workflow, but **demo only**: no licensed pharmacy partner |
| Flagsmith (code) | ✅ | Server-side evaluation, pseudonymous `sub_<HMAC>` identities, 3 allowlisted traits, safe fallbacks, rollout gates |
| Flagsmith (live) | ✅ | Project #56953. All 5 flags verified live. Overrides: Priya → B, Rajesh → A |
| Report-access A/B experiment | ✅ | `patient_report_access_experiment`: sticky assignment, exposure and conversion events, z-test, 95% CI, lift, time to access |
| Experiment data | 🟡 | 200 **simulated** patients bucketed by Flagsmith (A 96 / B 104), 699 events mirrored, tagged synthetic. The *Real users* tab is still empty. Simulated numbers are not evidence. |
| Safe fallback | ✅ | Verified live: an invalid key or an unreachable Flagsmith gives Variant A, untracked, with no crash |
| AI health assistant | ✅ | Local Ollama. Consent check, emergency screen before the model, guardrails (no diagnosis or prescribing), identifiers redacted, output dose filter, one request per patient |
| AI doctor summary | ❌ | Not built. The flag is **ON** in your Flagsmith dashboard; the UI says "not connected". |
| Security baseline | ✅ | Staff-only modules, admin-only register, validation, audit logs. JWT/session secrets rotated locally after the old ones leaked in commit `924762d`. |
| Dependencies | ✅ | Next.js **16.4.6** (critical image-optimizer fix), express 4.22.3, audit fixes. Frontend prod audit: 0 issues. |
| Automated tests | ✅ | Backend 69/69, frontend 8/8, production build 29/29 routes (checked after the revert) |
| UI redesign "Clarity" (U1) | 🟡 | Tokens, System/Light/Dark themes, `src/ui`, adaptive shell built and reviewed. Your browser test is still pending. U2–U5 not started. |
| Browser click-through | 🟡 | API-level walkthrough done; no full click-through by you yet |
| Old static pages (dashboard, appointments list, billing, doctors, reports) | ❌ | Still sample data |
| Chat token bug | ❌ | Pre-existing, not fixed |

### Flags in Flagsmith (project #56953, Development)

| Flag | State now | Used for |
|---|---|---|
| `patient_report_access_experiment` | ON, A 50 / B 50 | The A/B experiment |
| `patient_ai_assistant` | ON | AI assistant page |
| `doctor_ai_summary` | **ON** (feature not built) | Reserved |
| `diagnostic_booking` | ON | Sample-collection booking |
| `pharmacy_ordering` | ON | Medicine orders |
| `show_demo_button` | exists, not created by Claude | Unknown. Check if it belongs to MediSamajh or a test. |

### Repository

- 119 commits on `main`. The latest is `dac39a7` (the revert).
- `backend/.env`, `frontend/.env.local` and `dev.db` are gitignored and untracked.

---

## 3. MediSamajh (medicose-ai)

The source of this section is the repo's README, code and git history (24 commits,
2026-11-20 → 2026-11-28). The app was **not run** in this session: `node_modules` is not
installed in that folder.

### Features

| Feature | Flag | Status (from code and README) |
|---|---|---|
| Report and prescription explainer: OCR **in the browser** (tesseract.js), personal details masked in the browser and again on the server, simple explanation by Gemini | always on; `ops_ai_paused` is the kill switch | ✅ built |
| Medicine safety check: brand → generic matching with typo tolerance, pair-by-pair interaction rules, severity from data files only (never from the AI) | always on (flags may never gate it) | 🟡 built. **Data not reviewed by a pharmacist** (123 brands / 31 rules starter list, plus a large 2.5-lakh-product brand index) |
| A/B experiment `exp_result_layout`: "When to see a doctor" first vs summary first; metric `doctor_summary_clicked` | `exp_result_layout` | ✅ built. Simulated traffic script; its lift is built in and is **not evidence** |
| Compare two reports: plain arithmetic in the browser, no AI | `release_report_compare` | ✅ built, off by default |
| Symptom guide: red flags (EN/HI/Hinglish/TE), urgency floor and medicine gate decided in code, AI asks follow-ups | `release_symptom_chat` | ✅ built, off by default |
| Doctor–patient translator: two-way, number check, save as PDF, auto-delete after 15 min | `release_doctor_interpreter` | ✅ built, off by default |
| Hospital dashboard | `release_hospital_dashboard` | ❌ reserved, not built |
| PWA (installable), self-hosted OCR engine | — | ✅ built |

### Safety and privacy rules (from the repo's CLAUDE.md)

- No login, no database, no stored uploads. Photos never leave the browser. No request logging.
- Masking runs in the browser **and** on the server. The AI never sees unmasked text.
- The AI explains; it never diagnoses, gives doses, or says a combination is "safe".
- Flagsmith only ever gets a random anonymous ID, flag names and event names.
- All UI text exists in en / hi / te.

### Tests

- 102 test cases are defined across 8 files: safety, chat, translate, compare, medicine index, server, flags, local processing.
- They were **not run** in this session.

### Known limitations (from its README)

- ❌ Medicine data must be replaced with pharmacist-reviewed, licensed data before real use.
- ❌ OCR reads English print only. No handwriting, and no Hindi/Telugu print.
- ❌ Hindi and Telugu text not yet reviewed by native speakers.
- 🟡 Masking is rule-based and can miss details; users are asked to check it.
- 🟡 Gemini free tier: Google may use prompts to improve its products. Use a paid key for real health data.

---

## 4. Notes from the reverted integration attempt (2026-11-29)

Kept here so the next attempt starts from facts, not from scratch.

- **Approach that worked:** port MediSamajh's `shared/safety.ts` and `src/lib/privacy.ts` **verbatim** into OxiCareOS. Run the chat on the local Ollama model instead of Gemini. Hand the chat summary to the consultation form through `sessionStorage`.
- **Voice (on-device Whisper via transformers.js), measured:**

  | Model | Download | English | Hindi | Telugu |
  |---|---|---|---|---|
  | whisper-base | 77 MB | ✅ exact | ❌ Urdu script, wrong words | — |
  | whisper-small | 249 MB | ✅ exact | ✅ Devanagari, near-exact | ❌ wrong script |

  - In headless Chrome the browser contacted only the app itself and huggingface.co (for weights). No audio was uploaded.
- **Small-model issues seen:**
  - It re-asked things the profile already answered; fixed by restating the profile in plain words.
  - It repeated questions; fixed by rejecting repeats in code.
- **Security review findings worth reusing:**
  - Take the urgency floor from the person's own words, not only from the model's category.
  - Allow one model call per visitor and abort it if they disconnect.
  - Use a small body limit on public endpoints.
  - Lowercase the email at login.
  - Strip `+91` from phone numbers only when the full 12 digits are there.
  - Never echo bodies from a JSON parse error.

---

## 5. Waiting on you 👤

1. **Git safety:**
   - `medicose-ai/` is inside the OxiCareOS folder and **not gitignored** anymore (the revert removed that line).
   - Do not run `git add -A` or `git add .` in OxiCareOS, or the separate repo gets embedded.
   - Add the ignore line back, or move the folder out.
2. **Flagsmith:**
   - Turn `doctor_ai_summary` OFF (not built).
   - Check what `show_demo_button` is.
   - Revoke the Flagsmith account token that was pasted in chat (Account → Keys). The backend only needs `FLAGSMITH_SERVER_KEY`.
3. **OxiCareOS browser test:** `docs/U1-handoff.md` §5 and the README demo flow.
4. **Backend advisories still open:**
   - `zod` <4.6.6 (high; needs a major upgrade)
   - `uuid` (moderate; not imported, so not reachable)
5. **MediSamajh:** decide whether it is part of the submission, run its tests (`npm install && npm test`), and confirm with its repo owner before any code is copied across.
6. **Submission:** both repos need clear READMEs for the judges. OxiCareOS's README is up to date.
