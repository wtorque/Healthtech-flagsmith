# MedVi

A privacy-first helper that explains medical lab reports and prescriptions in
simple **English, Hindi and Telugu**, and warns about risky medicine
combinations. Built for rural and elderly patients in India who cannot read
English medical terms.

> Not a medical device and not medical advice. It explains; it never diagnoses.

**What is in it**

| Feature | What it does |
|---|---|
| Report explainer | Photo or PDF of a lab report or prescription, explained simply; personal details hidden first. |
| Medicine check | Brand names (about 2.5 lakh Indian products) matched to ingredients; risky pairs flagged from a local file, never by the AI. |
| Summary for my doctor | One-page PDF of the explanation, without personal details. |
| Compare two reports | Better, same or worse, test by test. Plain arithmetic in the browser. (flag `release_report_compare`) |
| Symptom guide | Chat that asks a few questions, then says how urgent it is and which doctor to see. Emergency and self-harm wording goes straight to 112 / Tele-MANAS. (flag `release_symptom_chat`) |
| Talk to the doctor | Patient and doctor type in their own language and read the translation; save as PDF; auto-deletes. (flag `release_doctor_interpreter`) |

Everything runs on Flagsmith feature flags and one A/B experiment (see below).

## How it works

1. **Upload**: photo or text PDF of a report or prescription (or a built-in sample).
2. **Read**: OCR runs **in the browser** (tesseract.js). The photo never leaves the phone.
3. **Protect**: names, phone numbers, Aadhaar, PAN, email, address, PIN and date
   of birth are masked **in the browser**. The user sees original vs. masked text.
4. **Explain**: only the masked text goes to the server, which masks it again
   and asks an LLM (Gemini) for a simple explanation: summary, test results,
   "when to see a doctor", questions for the doctor, and what each medicine is for.

**Medicine safety** runs in the browser too: brand names (e.g. Dolo, Ecosprin,
Warf) are matched to generics with typo tolerance and checked pair by pair
against `data/interactions.json`. The AI never decides whether an interaction
exists or how serious it is; it may only translate the fixed warning text.

## Feature flags and the A/B experiment (Flagsmith)

Built for the Toggle Wars hackathon (Track 01). Flags live in `src/lib/flags.ts`.

- **Experiment `exp_result_layout`**: does showing "When to see a doctor" before the summary make more
  people tap **Summary for my doctor**? Variants: `summary_first` (control) and `urgency_first`.
  Success event: `doctor_summary_clicked`. Only the order of two cards changes.
- **`ops_ai_paused`**: kill switch. Turn it ON to pause AI explanations; if the flag is missing the AI keeps running. The medicine safety check always keeps working.
- **`release_report_compare`**: **Compare two reports** (`#compare`). Plain arithmetic on both reports in the browser,
  no AI and no upload: for each test it shows better / same / worse against the normal range. If anything is worse or still
  outside the range it says to show both reports to the doctor; otherwise it only suggests mentioning them at the next visit.
  It never says a visit can be skipped. Off until the flag is turned ON in Flagsmith.
- **`release_symptom_chat`**: **Symptom guide** (`#chat`). The user types symptoms (in the chat box on the home page, or on the page itself). Right after the first message the
  chat asks quick tap-questions inside the conversation: age group, and pregnancy for adults. If the words are vague ("I feel
  low") it also asks about long-term conditions. A side box (above the chat on phones) lets people who already have a
  condition say so first; the bot then asks age and pregnancy. Nothing goes to the AI until these are answered, because code
  uses them to decide what is allowed. The medicine note is only ever shown after the person has actually been asked about
  long-term conditions (`conditionsKnown`); otherwise a "tell us now" card opens the side box. Then the AI asks follow-ups. Safety is decided in code, not by the AI
  (`shared/safety.ts`, tested in `tests/safety.test.ts` and `tests/chat.test.ts`):
  emergency or self-harm wording (English, Hindi, Telugu) shows "Call 112 / 108" or Tele-MANAS 14416 before anything is
  sent; urgency can only be raised by the AI, never lowered below a code-set floor (e.g. any illness in a baby under 1 year
  means "see a doctor today"); and the only medicine information shown (paracetamol, ORS) comes from a code gate for plain
  adult cases, with no dose and no instruction. The AI only asks questions and words the answer, and its output is rejected
  if it names a medicine, a dose or false comfort. It works without AI for emergencies. Off until the flag is turned ON.
  Hindi and Telugu keyword lists need review by native speakers.
- **`release_doctor_interpreter`**: **Talk to the doctor** (`#translator`). Patient and doctor each type in their own language
  (English, Hindi, Telugu) and see the original and the translation. The AI only translates (`server/translate.ts`: it must not
  answer, explain, add or remove anything). Text is masked in the browser and again on the server. Code checks that every number
  (doses, days, times) in the translation matches the original and shows a loud warning if not (`numbersMatch`); number
  words are not checked. "Check translation" translates it back, on demand only. Emergency wording shows 112/108 or
  Tele-MANAS but the message is still translated. **Save as PDF** uses the browser print dialog (so Hindi and Telugu letters
  come out right) and says it is a memory aid, not a medical record or proof. Nothing is stored: the conversation lives only in
  memory and is deleted 15 minutes after the last activity, with a 60-second warning and "keep it longer", or at once with
  "Delete now". Not built on purpose: voice input (the browser would send audio to a third party) and audio recording (needs
  the doctor's consent and a microphone permission the app currently blocks).
- **`release_hospital_dashboard`**: reserved for a later feature, off until released.
- **Simulated traffic:** `npm run simulate -- --users 800` sends fake visitors (`sim_*`) through the same
  experiment, with tap rates that the script itself chooses (12% vs 17%). The resulting "lift" is **built in
  and is not evidence**. Say so wherever the numbers are shown. Inside a sandbox that forces an HTTPS proxy,
  run it as `NODE_USE_ENV_PROXY=1 npm run simulate`.
- If Flagsmith cannot be reached the app runs on the defaults in `flags.ts`.
- `VITE_FLAGSMITH_ENVIRONMENT_KEY` overrides the (public) client-side environment key.

## Privacy and safety rules

- No login, no database, nothing stored. The server keeps a short-lived
  in-memory cache (15 min) of masked explanations only, to save AI cost.
- The server has no request logging, so medical text never reaches logs.
- OCR engine and model are served by this app (`/ocr`), no third-party CDN.
- AI output is schema-checked; severity and English warning text are pinned
  to the reference file.
- `/api/explain` is rate limited per visitor (30 requests / 10 minutes).

## Run locally

Needs Node.js 20+.

```bash
npm install
npm run dev:demo      # offline demo mode, no AI key needed
```

Open http://localhost:5000. For real AI explanations, copy `.env.example` to
`.env` and set `GEMINI_API_KEY`, then run `npm run dev`.

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Your Google Gemini API key (Google AI Studio). |
| `AI_INTEGRATIONS_GEMINI_API_KEY`, `AI_INTEGRATIONS_GEMINI_BASE_URL` | Set automatically by Replit AI Integrations. |
| `GEMINI_MODEL` | Main model. Default `gemini-3.8-flash`. |
| `GEMINI_FALLBACK_MODELS` | Comma-separated models tried when the main one is busy. Default `gemini-3.8-flash,gemini-3.5-flash,gemini-3.1-flash-lite` (each model has its own free-tier quota). |
| `LLM_PROVIDER=mock` | Demo mode: fixed sample explanations, no AI cost, shown with a banner. |
| `PORT` | Default `5000`. |

## Build and deploy

```bash
npm run build   # browser app -> dist/public, server -> dist/server.mjs
npm start       # serves everything on one port
```

Works on any Node host (Replit, Render, Railway, a VPS). On Replit, `.replit`
already sets the build and run commands; turn on AI Integrations for Gemini.

## Tests

```bash
npm test          # privacy masking, medicine matching, interaction rules, AI output checks
npm run typecheck
```

## Project structure

```
src/            browser app (React + Tailwind)
  lib/privacy.ts          personal-detail masking
  lib/medicine-safety.ts  brand matching and interaction checks
  lib/read-file.ts        OCR and PDF text extraction
  lib/i18n.ts             all UI text in English, Hindi, Telugu
  pages/home.tsx          home and the 4-step report flow
  pages/chat.tsx          symptom guide (#chat)
  pages/translator.tsx    doctor-patient translator (#translator)
  pages/compare.tsx       compare two reports (#compare)
server/         Express server: /api/explain, /api/chat, /api/translate, /data, static files
  explain.ts              LLM call, validation, cache, model fallback
  chat.ts                 symptom guide: safety checks around the model
  translate.ts            translation only, with a number check
  demo.ts, chat-demo.ts   offline demo answers
shared/         contracts (zod) and the safety rules in code
  schema.ts, chat.ts, translate.ts
  safety.ts               emergency wording, urgency floor, medicine gate
data/           medicine reference files (see data/README.md)
tests/          unit tests (vitest)
```

## Known limitations

- **Medicine data is a small, unreviewed starter list** (123 brands, 31 rules).
  It must be replaced with pharmacist-reviewed, commercially licensed data
  before real use. See `data/README.md`.
- OCR reads English print only; handwriting and Hindi/Telugu print are not supported yet.
- Hindi and Telugu text has not yet been reviewed by native speakers.
- Masking is rule-based and can miss details; users are asked to check it.
- **The A/B experiment numbers in the Flagsmith dashboard come from simulated visitors** (`npm run simulate`), made to
  test the pipeline. They are not evidence about real users.
- The symptom guide's emergency keyword lists (English, Hindi, Telugu) need review by native speakers and a doctor.
  It never diagnoses; the only medicine information it can show is code-gated and has no dose.
- AI answers depend on the Gemini free tier. When a quota or capacity error happens the symptom guide falls back to fixed,
  code-decided advice (urgency, doctor type) and the translator shows an error.
- Not built: hospital dashboard (the `release_hospital_dashboard` flag is reserved), audio recording and voice input in the
  translator, online doctor consultation.
- Cost protection is basic: rate limits are per visitor and per server instance, and the `ops_ai_paused` switch stops the
  browser from calling the AI but not someone calling the API directly. A real launch needs sign-in and server-side limits.
- The fonts come from Google Fonts, so Google sees the visitor's IP address. Self-host them for full privacy.
