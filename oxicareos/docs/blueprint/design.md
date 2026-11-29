# UI/UX Design System: "Clarity Medical OS" (`design.md`)

> Building on OxiCareOS's U1 Clarity tokens while uniting MediSamajh's accessible vernacular care with a calm, high-trust clinical interface. Designed to feel like Linear + Apple Health—never like a cluttered legacy hospital ERP.

---

## 1. Design Philosophy (Dual-Density Adaptive UI)
- **Calm, Clinical, Zero-Clutter:** Healthcare users are often anxious (patients) or time-starved (doctors). Every screen has 1 primary focal action, generous whitespace, and clear visual hierarchy.
- **Dual Density:**
  - **Guest & Patient Views (Mobile-First, Calm):** Large touch targets (min 44px), conversational cards, 1-click language switcher (`EN | हिन्दी | తెలుగు`) always visible in top bar, translucent subtle frosted surfaces (liquid-glass inspired headers/cards without sacrificing contrast).
  - **Doctor, Lab & Admin Views (Desktop-First, Information-Dense):** Clean split-pane layouts, tabular numbers (`font-variant-numeric: tabular-nums`), crisp 1px hairline borders, scannable status pills, zero decorative fluff.
- **Full Theme Support:** Seamless `System / Light / Dark` modes driven by semantic CSS variables.

---

## 2. Color System (Semantic Tokens)

| Token | Light Mode | Dark Mode | Clinical Usage |
|---|---|---|---|
| `--bg-canvas` | `#F8FAFC` (Porcelain Slate) | `#090D12` (Obsidian Slate) | App background |
| `--bg-surface` | `#FFFFFF` | `#111822` | Cards, panels, modals |
| `--bg-glass` | `rgba(255,255,255,0.78)` + `blur(14px)` | `rgba(17,24,34,0.78)` + `blur(14px)` | Sticky navbars, floating action bars |
| `--border-subtle` | `#E2E8F0` | `#1E293B` | Hairline 1px card/table dividers |
| `--text-primary` | `#0F172A` | `#F1F5F9` | Headings, clinical values |
| `--text-secondary` | `#475569` | `#94A3B8` | Metadata, helper text |
| `--accent-primary` | `#0D9488` (Clinical Teal 600) | `#2DD4BF` (Teal 400) | Primary CTAs, active nav, verified badges |
| `--accent-soft` | `#CCFBF1` | `rgba(45,212,191,0.14)` | Highlighted badges, selected slots |
| `--tier-1-mild` | `#059669` (Emerald) | `#34D399` | Self-care / normal lab range |
| `--tier-2-moderate` | `#D97706` (Amber) | `#FBBF24` | Specialist recommended / caution |
| `--tier-3-emergency` | `#DC2626` (Crimson) | `#F87171` | Red-flag emergency banner (108/112) |

*Contrast Rule:* All text and clinical badges MUST pass **WCAG AA (≥ 4.5:1)** in both Light and Dark themes. Never use color alone to convey severity—always pair with icon + clear label (`Self-Care`, `Specialist Needed`, `Emergency`).

---

## 3. Typography & Multilingual Script Support
- **Latin UI Font:** `Plus Jakarta Sans` (headings) + `Inter` (body) + `JetBrains Mono` (lab values, HMAC IDs, Flagsmith keys, timestamps).
- **Indic Script Stack (Seamless Fallback):** `Noto Sans Devanagari` (हिन्दी) and `Noto Sans Telugu` (తెలుగు) loaded via `next/font/google` with `line-height: 1.65` on Indic copy so matras/diacritics never clip.
- **Scale:**
  - Page Title: `24px–28px`, SemiBold (`-0.02em` tracking)
  - Card Title: `16px`, SemiBold
  - Body / Chat Bubble: `15px` (Patient views), `14px` (Clinical tables)
  - Clinical Metrics / Lab Numbers: `14px–20px` `tabular-nums`

---

## 4. Signature Screen Blueprints

### A. Unified Landing & Instant Guest Triage (`/`)
- **Top Bar (Frosted Glass):** OxiCareOS logo, Language Pill (`EN | हिं | తె`), Theme Toggle, and discrete "Staff / Patient Sign In" link (never blocking the hero).
- **Hero Centerpiece:** Clean search/chat composer: *"Tell us how you're feeling—or upload a lab report to understand it."* + 3 quick-tap symptom chips + 1-click "Upload Report (Private OCR)" shortcut.
- **Trust Strip:** Micro-badges: *"No login needed for symptom check"*, *"Photos never leave your browser"*, *"Verified local doctors"*.

### B. Triage Conversation & Tier Cards (`/triage`)
- **One question at a time (owner request, 2026-11-29).** There is no upfront form. The chat itself asks, in this order:
  1. "What is the age…?" Type a number (e.g. 17) or tap an option.
  2. "Are you pregnant?" Adults only.
  3. "Any long-term illness?" yes / no.
  4. "Which ones?" Multi-select, then Done.
  5. "Now tell me what is bothering you."
  - After that, the AI follow-ups also come one per turn.
  - Emergency wording is caught at every step, including the age question.
  - Switching the language re-renders the questions.
- Clean single-column chat (`max-w-2xl mx-auto`) with smooth `150ms–220ms` micro-transitions.
- **Tier 1 Card:** Soft emerald border, actionable 3-bullet self-care checklist, "Watch for these warning signs" expandable footer.
- **Tier 2 Specialist Card:** Amber header showing detected Specialty + distance-ranked Hospital/Doctor Cards:
  - Doctor Name, Specialty, Hospital Name, Distance (`2.4 km`), Next Available Slot pill, Consultation Fee (`₹400`), and Match Reason tag.
  - Primary CTA (A/B tested via `triage_handoff_cta_experiment`): **"Continue with Google & Book"** (or Variant B copy).
- **Tier 3 Emergency Takeover:** High-contrast crimson banner pinned to top with one-tap **Call 108 / 112** button, nearest ER address + Google Maps directions link, and chat input locked.

### C. After-Chat Google Consent Screen (`/book/confirm`)
- Split confirmation card:
  - Left: Selected Doctor, Hospital, Date/Time Slot.
  - Right: Exact **Masked Triage Summary** box (showing `[REDACTED]` tags transparently so the patient sees their privacy is respected).
  - Mandatory unchecked Consent Checkbox + **"Confirm Appointment"** primary teal button.

### D. Doctor Workspace (`/doctor`)
- 3-column adaptive layout (collapses cleanly on tablet):
  1. Left rail: Today's Queue (filterable by urgency tier badge).
  2. Center pane: Patient Clinical Timeline + attached **Pre-Consultation Triage Brief** + collapsible **AI Doctor Summary Card** (shows local Ollama badge + Flagsmith `pilot_hospitals` badge when enabled).
  3. Right action drawer: Order Diagnostics, Write e-Prescription, Review Lab Results.

### E. Admin Flagsmith Governance & A/B Lab (`/admin`)
- Top KPI bar: Flagsmith Local Evaluation status (`Connected · 0ms eval`), Active Kill-Switches, Synthetic vs Real Experiment Counter.
- Two clean tabs:
  1. **A/B Experiments:** Variant A vs B side-by-side conversion cards, z-score, 95% CI progress bar, explicit toggle/tab separating `Synthetic Seeded (n=200)` from `Real Users`.
  2. **Governance Audit Log:** Real-time table from PostgreSQL `AuditLog` showing Flagsmith webhook events (`Timestamp | Flag Key | Change | Source`).
