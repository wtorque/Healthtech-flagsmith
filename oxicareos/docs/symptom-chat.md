# Symptom check, voice input and patient sign-up

**Status:** design approved 2026-11-29. Origin: the symptom guide from MediSamajh
(`medicose-ai/health-report-app`, same company), ported into OxiCareOS so one platform
covers the whole journey.

## 1. The journey

```
Visitor → /symptom-check (no account) → types or speaks symptoms
  → code checks red flags (112 / 108 / Tele-MANAS) BEFORE any AI
  → 1–2 quick tap questions (age group, pregnancy, long-term conditions)
  → local AI asks up to 4 follow-ups, then guidance:
       urgency (code-floored), kind of doctor, what to watch for, questions for the doctor
  → "Talk to a doctor" → sign in or create an account (/signup)
  → Portal → Appointments: consultation form pre-filled with the chat summary
  → Doctor workspace → checkup, tests, prescription → lab report → portal → pharmacy order
```

## 2. Decisions (confirmed with the product owner)

| Topic | Decision | Why |
|---|---|---|
| Voice | **Whisper in the browser** (transformers.js 4.3.2, q8): `whisper-base` for English, `whisper-small` for Hindi. Telugu is not offered yet. | Audio never leaves the device. The browser Web Speech API sends audio to Google, so we do not use it. |
| Access | **Public chat**, sign-in only to book | A first-time visitor can try it. Nothing from the chat is stored. |
| Sign-up | **Patient self sign-up** | A new visitor can finish the online flow. Creates the PATIENT role only. |
| AI | Local Ollama (same as the AI assistant) | Free; no health text leaves the server. |
| Languages | English, हिन्दी, తెలుగు in the chat | Same as MediSamajh; red-flag lists cover all three. |

## 3. Safety model (ported unchanged from MediSamajh)

Code decides; the model only asks questions and words the answer.

- `backend/src/lib/symptom/safety.ts` is a verbatim copy of MediSamajh `shared/safety.ts`:
  - red-flag detection (EN / Hindi / Hinglish / Telugu)
  - urgency floors: an infant is always "see a doctor today"; pregnancy and seniors raise it
  - the medicine gate: paracetamol / ORS only, adult, not pregnant, conditions asked and none
  - code-only fallback advice
- The same file is also used in the browser, so an emergency message is answered **before** it is sent.
- `backend/src/lib/symptom/chat.ts` holds the prompt, `finalizeChat` and `unsafeText`:
  - the model's urgency can only be raised, never lowered
  - a child is always routed to a pediatrician
  - any line with a medicine name, a dose or false comfort is dropped
  - a rejected follow-up question forces guidance on the retry
- If the AI fails after the first question, the user gets code-only guidance, never a dead end.
  Before that, they get a "try again" message.

## 4. Privacy

- **No storage.** The public endpoint writes nothing to the database. Request bodies are never logged (morgan logs the path only).
- **Masking.** Names, phone, Aadhaar, PAN, email, address, PIN and DOB are masked on the server (`symptom/privacy.ts`, ported) before the model sees anything.
- **Flagsmith.** Public visitors are evaluated with environment flags only: no identity and no traits.
- **Voice.**
  - Audio is decoded and transcribed in a Web Worker.
  - The transcript goes into the text box so the user can **review and edit** it before sending.
  - Model weights download once from huggingface.co (only weights, no user data). The JS and WASM runtime are self-hosted under `/vendor/transformers/`.
- **Booking hand-off.** The chat summary goes through `sessionStorage` (this tab only), never in the URL. The patient sees and can edit it in the consultation form before sending.

## 4a. Voice: measured results (2026-11-29)

Test audio came from macOS text-to-speech, so real voices may differ.

**Node (same model and options as the worker):**

| Model | Download | English | Hindi | Telugu |
|---|---|---|---|---|
| whisper-base | 77 MB | ✅ exact, 0.4 s | ❌ Urdu script, wrong words | not tested |
| whisper-small | 249 MB | ✅ exact, 0.9 s | ✅ Devanagari, near-exact, 1.1 s | ❌ wrong script |

**Headless Chrome, real worker, first run including download:**
- English: 6.3 s. Hindi: 17.6 s.
- Hosts contacted: only `localhost` (app, runtime, WASM) plus `huggingface.co` and its CDN (weight GETs). No audio is uploaded.

**Decision:**
- English uses base and Hindi uses small.
- Telugu speakers are asked to type.
- The transcript always goes into the text box for review before sending.

## 5. API

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/v1/symptom-chat/status` | none | `{ enabled, voice, ai }` from environment flags |
| POST | `/api/v1/symptom-chat` | none | Body: `{ language, profile, messages[≤14] }`. Response: `redflag` / `question` / `guidance`. 404 when the flag is off; 429 above 40 requests per 10 min per IP; 503 `BUSY` above 3 concurrent model calls. |
| POST | `/api/v1/auth/signup` | none | Patient self sign-up (§6). |

## 6. Patient sign-up

- **Fields:** first and last name, email, password, phone (Indian mobile), date of birth, gender, and accepting the terms.
- **Password:** at least 10 characters, with at least one letter and one digit. Hashed with bcrypt (12 rounds).
- **Eligibility:** must be 18 or older. Minors are registered by the hospital with a guardian.
- **What it creates:** in one transaction, a `User` (role `PATIENT`, never anything else) and a linked `Patient`. `patientId` is a random code, so it cannot collide.
- **Duplicates:** an existing email gets a generic 409 ("could not create an account with these details").
- **Rate limit:** the existing auth limiter (10 per 15 min per IP). The action is written to the audit log.
- **After sign-up:** returns the same `{ user, accessToken }` as login, so the visitor goes straight to the booking.
- **Not built yet:** email or phone verification (accounts start with `isEmailVerified=false`), and CAPTCHA.

## 7. Flags (Flagsmith)

| Flag | Default | Fallback | Controls |
|---|---|---|---|
| `symptom_chat` | ON | OFF | Public symptom check page + endpoint |
| `symptom_chat_voice` | ON | OFF | Microphone button (rollout of on-device voice) |
| `patient_signup` | ON | OFF | Sign-up page + endpoint |

Flags never gate the red-flag screen or masking. Those always run in code.

## 8. Not in scope

- Storing chat history.
- Telugu/Hindi review by native speakers (still pending from MediSamajh).
- Voice output (text-to-speech).
- A doctor-type → department mapping beyond simple keywords.
