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

Before finishing a change: `npm test`, `npm run typecheck`, `npm run build`.
Use `npm run dev:demo` to try the app without an AI key.
