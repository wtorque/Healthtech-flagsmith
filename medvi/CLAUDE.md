# Project rules for AI coding assistants

Medical helper app. These rules are product safety rules, not style preferences.

- Never let the LLM decide whether a medicine interaction exists or its severity.
  Interactions come only from `data/interactions.json` (see `server/explain.ts` `finalize`).
- Never send unmasked text to the LLM. Keep masking in the browser AND on the server.
- Never log request bodies, report text, OCR output or AI responses. No request logger.
- No database, no storing uploads. Photos never leave the browser.
- The app explains; it must never diagnose, suggest doses, or tell anyone to start/stop a medicine.
- Never say a medicine combination is "safe". Missing results mean "not in our limited list".
- Every user-facing string lives in `src/lib/i18n.ts` in all three languages (en, hi, te).
- Keep the OCR engine self-hosted under `/ocr` (no third-party CDN).
- Flagsmith (feature flags and the A/B experiment) only ever gets a random anonymous id, flag names and
  event names. Never put report text, names or health data in a flag, trait or event.
- Flags may switch features on or off or choose a layout. They must NEVER gate medicine-interaction checks,
  masking or emergency advice. Those stay in code and `data/interactions.json`.
- The app must work with Flagsmith unreachable: every flag has a default in `src/lib/flags.ts`.
- Flag names: `exp_` = experiment, `release_` = rollout, `ops_` = operational switch.

Before finishing a change: `npm test`, `npm run typecheck`, `npm run build`.
Use `npm run dev:demo` to try the app without an AI key.
