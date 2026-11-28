# OxicareOS — UI Architecture ("Clarity" design system)

**Status:** APPROVED v0.2, 2026-11-28. Decisions D1–D5 confirmed (see §13).
**Owner roles:** principal architect · principal frontend designer
**Scope:** the visual language, design tokens, app shell, component library, navigation per
role, accessibility, motion, and the migration path for the existing Next.js 16 frontend.
Nothing in this document has been implemented yet.

> **Note on references.** iOS 27 and One UI 9.x are newer than anything I can verify. This
> system draws on the published direction of **iOS 26** (Liquid Glass materials, large
> titles, floating tab bars), **One UI 8 / 8.5** (reachability-first layouts, large
> collapsing headers, rounded grouped cards), **macOS** (source-list sidebar, toolbar,
> Spotlight), **Windows 11** (Mica layered surfaces, clear focus rings, Segoe Variable
> type) and **GNOME / libadwaita** (header bars, boxed lists, toasts, adaptive breakpoints).
> It extrapolates those trends rather than copying any platform. If you have specific iOS 27
> or One UI 9.5 screens in mind, share screenshots and I will align to them.

---

## 1. Why change the current UI

| Today | Problem | Clarity answer |
|---|---|---|
| Forced dark theme (`color-scheme: dark only`) | Clinical content (results, ranges) reads worse on near-black; many patients expect light; no system preference | System-default theme with Light / Dark override (decision D1) |
| ~90% inline `style={{…}}` | No reuse, inconsistent spacing and radii, no hover/focus states, hard to theme | Token-driven primitives in `src/ui/` (decision D3) |
| Badge colours designed for light (`--primary-muted` on black) | Low-contrast pills in dark mode | Semantic tokens defined per theme |
| Desktop-only shell (fixed 260 px sidebar) | Patient portal unusable on phones, where most patients are | Adaptive shell: sidebar ↔ bottom tab bar |
| Modals everywhere | Poor on mobile, no drag-to-dismiss | Sheets (bottom on mobile, side on desktop) |
| No command search | The ⌘K search box is a stub | Spotlight-style command palette |

## 2. Design principles

1. **Calm clinical clarity.** Content sits on solid surfaces; translucency is only for
   chrome. Nothing a clinician reads is ever behind glass.
2. **One thing per screen.** A large title, one primary action, and grouped content below.
3. **Reachable.** On phones, primary actions live in the lower half (One UI) and the title
   collapses on scroll (iOS large title).
4. **Status never by colour alone.** Every state carries an icon and a word.
5. **Native feel per platform.** System font stack, platform-correct focus and scroll,
   honours reduced motion, reduced transparency and contrast preferences.
6. **Honest UI.** Synthetic data, AI output, demo-only workflows and pending integrations
   are always labelled (carried over from the experiment work).
7. **Fast.** No layout shift; skeletons match final geometry; interactions respond in
   under 100 ms.

## 3. What we borrow from each platform

| Source | Element | Where it is used |
|---|---|---|
| iOS | Large title that collapses into a compact header on scroll | Every page header |
| iOS | Inset grouped lists (rounded group, hairline separators, chevrons) | Settings, consent, prescriptions, report lists on mobile |
| iOS | Segmented control | Real/Synthetic toggle, Upcoming/Past, filters ≤ 4 options |
| iOS | Detented bottom sheet (medium/large, grabber, drag to dismiss) | Report viewer, forms, and order actions on mobile |
| iOS 26 direction | Floating translucent tab bar and toolbar ("glass" chrome) | Mobile tab bar, desktop toolbar |
| One UI | Big viewing area: header takes the top third on load and collapses on scroll | Patient home and report list on phones |
| One UI | Rounded cards (24–28 px) with bold left-aligned headings | Dashboard cards |
| One UI | Bottom-anchored primary button | Mobile forms (request consultation, upload) |
| macOS | Source-list sidebar with section headers and badge counts | Desktop navigation |
| macOS | Spotlight command palette (⌘K / Ctrl K) | Global search and actions |
| macOS | Context menus on right-click / long-press | Table rows (open, copy ID, mark reviewed) |
| Windows 11 | Mica-like base layer (tinted background, cards above) | Desktop app background |
| Windows 11 | 2 px high-contrast focus ring with offset | All focusable elements |
| Windows 11 | Snap-friendly split views (list ↔ detail) | Doctor workspace, lab queue |
| GNOME/libadwaita | Toasts with one undo action, bottom-centre | Confirmations ("Order cancelled · Undo") |
| GNOME/libadwaita | Adaptive breakpoints that switch layout, not just size | Shell breakpoints (§6) |
| GNOME/libadwaita | Status pages (icon, title, description, action) | Empty and error states |

## 4. Design tokens

All tokens are CSS custom properties exposed to Tailwind v4 through `@theme`, defined once
per theme. Components reference **semantic** tokens only, never raw hex.

### 4.1 Colour: semantic roles

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg-app` | `#F2F2F7` | `#000000` | App background (iOS grouped bg / Mica base) |
| `--bg-surface` | `#FFFFFF` | `#1C1C1E` | Cards, lists, sheets |
| `--bg-surface-2` | `#F7F7FA` | `#2C2C2E` | Nested surface, inputs |
| `--bg-glass` | `rgba(255,255,255,0.72)` | `rgba(28,28,30,0.72)` | Chrome only (tab bar, toolbar) |
| `--fg-primary` | `#111114` | `#F5F5F7` | Body text |
| `--fg-secondary` | `#5B5B66` | `#AEAEB6` | Supporting text |
| `--fg-tertiary` | `#8A8A94` | `#7C7C85` | Captions, placeholders (≥ 4.5:1 for small text is verified per pair) |
| `--separator` | `rgba(60,60,67,0.18)` | `rgba(84,84,88,0.6)` | Hairlines |
| `--accent` | `#0A66E8` | `#3D8BFF` | Primary actions, links, selection (OxicareOS medical blue) |
| `--accent-2` | `#0D9488` | `#2DD4BF` | Secondary brand (teal) |
| `--status-ok` / `-warn` / `-serious` / `-critical` | green / amber / orange / red steps | stepped for dark | **Reserved** for clinical and system state, always with icon + label |
| `--focus` | `#0A66E8` | `#8AB8FF` | Focus ring |

Every text/background pair is checked to WCAG 2.2 AA (4.5:1 body, 3:1 large text and UI
components) before tokens are frozen.

### 4.2 Typography

- **Font stack (native feel):** `system-ui, -apple-system, "SF Pro Text", "Segoe UI Variable Text", "Roboto Flex", "Cantarell", "Inter", sans-serif`.
  Each OS renders its own UI face. Inter stays as the fallback. Manrope is retired (D2).
- **Scale (rem, honours browser text size):**

| Role | Size / line | Weight |
|---|---|---|
| Large title | 2.125rem / 1.2 | 700 |
| Title 1 | 1.75rem / 1.25 | 700 |
| Title 2 | 1.375rem / 1.3 | 650 |
| Headline | 1.0625rem / 1.35 | 600 |
| Body | 1rem / 1.5 | 400 |
| Callout | 0.9375rem / 1.45 | 400 |
| Footnote | 0.8125rem / 1.4 | 400 |
| Caption | 0.75rem / 1.35 | 500 |

- Numbers in tables and results use `font-variant-numeric: tabular-nums`.

### 4.3 Shape, spacing, elevation

- **Spacing:** 4 px base grid. Steps 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.
- **Radius:** `--r-xs 6` (chips) · `--r-sm 10` (inputs, buttons) · `--r-md 14` (list groups) · `--r-lg 20` (cards) · `--r-xl 28` (sheets, One UI hero cards) · `--r-full`.
  Radii are **continuous-corner style**, approximated in CSS with generous radii and no
  borders on large surfaces.
- **Elevation:** surfaces are separated by tone first and shadow second. Three levels:
  `0` flat · `1` card (`0 1px 2px rgb(0 0 0 / .06)`) · `2` floating (sheets, menus:
  `0 12px 32px rgb(0 0 0 / .18)`). In dark mode elevation uses lighter surface tones
  instead of shadow.
- **Materials:** `glass` = `--bg-glass` + `backdrop-filter: blur(24px) saturate(180%)`,
  used only on the tab bar, toolbar, sheet grabber area and command palette backdrop. With
  `prefers-reduced-transparency: reduce` (and as fallback) it becomes a solid `--bg-surface`.

### 4.4 Motion

| Token | Value | Use |
|---|---|---|
| `--motion-fast` | 120 ms ease-out | Hover, press |
| `--motion-base` | 220 ms `cubic-bezier(.2,.8,.2,1)` | Expand, toast |
| `--motion-sheet` | spring (Framer Motion `stiffness 400, damping 38`) | Sheets, tab bar |
| Press feedback | scale 0.97 for 120 ms | Buttons, list rows |

Everything respects `prefers-reduced-motion`: springs become 0 ms fades, and the large
title collapses without animation.

### 4.5 Iconography

`lucide-react` (already installed), 1.75 px stroke, sized 16/20/24 and optically matched
to text. Filled variants only for the selected tab-bar item (iOS convention).

## 5. Theming

- Three modes: **System** (default), **Light**, **Dark**. Stored per user in `localStorage`
  (a viewer convenience) and applied pre-paint by a tiny inline script to avoid a flash.
- `next-themes` (already a dependency) manages the `data-theme` attribute.
- High contrast: `@media (prefers-contrast: more)` raises separators and `fg-tertiary`.
- Forced colors (Windows High Contrast): `@media (forced-colors: active)` uses system colours
  and drops glass and shadows.

## 6. App shell and adaptive layout

| Breakpoint | Width | Shell |
|---|---|---|
| Compact | < 640 px | Floating **bottom tab bar** (≤ 5 items) · large collapsing title · bottom sheets · One UI header zone on the home screen |
| Medium | 640–1023 px | Collapsible **icon sidebar** (72 px) + toolbar · sheets become centred dialogs |
| Expanded | ≥ 1024 px | Full **source-list sidebar** (264 px) + glass toolbar + content max-width 1280 px |
| Extra-wide | ≥ 1440 px | **Split view** (list ↔ detail) for workspace, lab queue, pharmacy orders |

Shell regions: `Sidebar` / `TabBar` (nav) · `Toolbar` (page title when collapsed, search,
notifications, account) · `Page` (large title + content) · `SheetHost` · `ToastHost` ·
`CommandPalette`.

## 7. Navigation per role (information architecture)

| Role | Tab bar (compact) / sidebar sections |
|---|---|
| **Patient** | Home · Reports · Care (appointments + diagnostics) · Medicines (prescriptions + pharmacy) · More (history, AI assistant if enabled, privacy, settings) |
| **Doctor** | Today (workspace queue) · Patients · Schedule · Messages · More |
| **Nurse / Receptionist** | Dashboard · Patients · Appointments · Rooms · More |
| **Lab tech** | Queue · Completed · Catalogue · More |
| **Pharmacist** | Orders · Inventory · More |
| **Admin** | Dashboard · Operations (patients, rooms, billing) · Clinical · Experiments · Admin (staff, settings) |

Navigation is computed from `role + flags` in one place (an extension of
`navGroupsFor` in `Sidebar.tsx`). It decides what is **shown**; the backend still
authorises everything.

## 8. Component library (`frontend/src/ui/`)

Built on **Radix primitives** (already installed) for behaviour and accessibility,
styled with Tailwind v4 utilities that read the tokens. Each component lives in
`src/ui/<name>/` with an index, a stories-style usage block in its doc comment, and no
inline styles.

| Group | Components |
|---|---|
| Foundations | `ThemeProvider`, `Text` (role-based), `Icon`, `VisuallyHidden`, `Surface` |
| Actions | `Button` (filled / tinted / plain / destructive; sm/md/lg), `IconButton`, `ButtonGroup`, `Menu`, `ContextMenu` |
| Inputs | `TextField`, `TextArea`, `SearchField`, `Select` (Radix), `DateTimeField`, `Switch`, `Checkbox`, `Radio`, `SegmentedControl`, `FileDrop` |
| Lists & data | `ListGroup` + `ListRow` (iOS inset grouped: leading icon, title, subtitle, trailing value/chevron/switch), `DataTable` (TanStack; collapses to `ListGroup` on compact), `KeyValue`, `Timeline` |
| Containers | `Card`, `HeroCard` (One UI), `Sheet` (bottom detents on compact, side sheet on expanded), `Dialog`, `Popover`, `Disclosure` |
| Navigation | `Sidebar`, `TabBar`, `Toolbar`, `LargeTitle` (collapsing), `Breadcrumbs`, `Tabs`, `CommandPalette` |
| Feedback | `Toast` (+ undo), `Banner` (info / warning / emergency), `StatusPill` (icon + label, reserved colours), `ProgressSteps`, `Spinner`, `Skeleton`, `StatusPage` (empty / error / offline) |
| Domain | `ReportRow`, `ResultPanel`, `OrderTracker`, `ConsentRow`, `AIMessage` (always labelled "AI-generated"), `EmergencyBanner`, `SyntheticDataBadge` |

The existing `src/components/ui/index.tsx` exports (`Button`, `Card`, `Badge`, …) are kept
as thin adapters over the new primitives during migration, so older pages keep compiling.

## 9. Key screen blueprints

**Patient · Home (compact)**
```
┌──────────────────────────────┐
│                              │  ← One UI header zone (top ~30%)
│  Good morning, Priya         │     collapses to the toolbar on scroll
│  2 new results ready         │
├──────────────────────────────┤
│ ╭ Next visit ──────────────╮ │  HeroCard
│ │ Dr. Anita Mehta · Tomorrow│ │
│ ╰───────────────────────────╯ │
│ ╭ Inset group ─────────────╮ │
│ │ 📄 Reports        2 new › │ │
│ │ 🧪 Tests in progress  1 › │ │
│ │ 💊 Medicines    1 active › │ │
│ ╰───────────────────────────╯ │
│ [ Request a consultation ]    │  ← bottom-anchored primary
├──────────────────────────────┤
│ ⌂ Home  📄 Reports  ✚ Care  💊  ⋯ │  floating glass tab bar
└──────────────────────────────┘
```

**Doctor · Workspace (expanded / extra-wide):** sidebar | queue list (segmented:
Requests / Today) | detail pane with large title, a `StatusPill` for record consent, and
tabs (Record · Notes · Orders · Prescribe). Actions sit in the toolbar.

**Admin · Experiments:** `SegmentedControl` (Real / Synthetic) in the toolbar · hypothesis
card · KPI tiles · chart card · metrics `DataTable` · identity `ListGroup` with copy actions.

## 10. Accessibility contract (WCAG 2.2 AA)

- Targets ≥ 44 × 44 px (compact) / 32 px with spacing (expanded).
- Visible focus on every interactive element (2 px ring, 2 px offset); skip-to-content link.
- Fully keyboard-operable sheets, menus and the palette (Radix handles focus traps).
- `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast`, `forced-colors` all honoured.
- Text scales to 200% without loss; layouts reflow at 320 CSS px.
- Status, AI labels and emergency banners announced via `role="status"` / `role="alert"`.
- Logical CSS properties throughout (`margin-inline`, `padding-block`), so RTL is ready.

## 11. Healthcare-specific UI rules

- Clinical values (results, ranges, doses) are never truncated, never on glass, and always tabular.
- Status colours are reserved for state. Brand colours never mean "normal / abnormal".
- AI output is visually distinct, labelled, and never styled as a clinical result.
- The emergency banner pattern is fixed (red, icon, numbers) and not themeable.
- **Privacy screen:** report and record views blur when the tab is hidden (`visibilitychange`) — shoulder-surfing protection on shared devices.
- Session timeout warning sheet at 2 minutes before expiry (needs the refresh-token work).

## 12. Impact on the running experiment ⚠️

The redesign changes the look of **both** experiment variants (`patient_report_access_experiment`).
Results collected before and after the change are not comparable. Options are in D4. My
recommendation: ship the redesign as **experiment version 2**, so v1 data stays separate,
and keep A vs B **behaviourally** identical to today (flat table vs guided). Only the
visual language changes, equally in both arms.

## 13. Decisions (confirmed 2026-11-28)

| # | Decision | Outcome |
|---|---|---|
| D1 | Theme model | ✅ **System default**, with a Light / Dark override. Both themes have validated tokens. Replaces forced dark. |
| D2 | Typeface | ✅ Native system font stack per OS, Inter fallback; Manrope retired (non-critical, decided by design lead) |
| D3 | Styling architecture | ✅ Tailwind v4 tokens + Radix primitives in `src/ui/`; no new inline styles; old components become adapters |
| D4 | Experiment validity | ✅ Bump `patient_report_access_experiment` to **v2** when the reports page is restyled; v1 data kept separate |
| D5 | Subagent model | ✅ 7 security layers + full review loop as in §14 |

## 14. Subagent operating model (confirmed, D5)

**Security layers** (each owned by a review pass from the `security-engineer` subagent):

| Layer | Covers |
|---|---|
| L1 Edge & transport | HTTPS/HSTS, CORS, security headers, rate limits |
| L2 Identity | Authentication, sessions, token lifetime and refresh, lockout |
| L3 Authorisation | RBAC, patient scoping, consent, care relationships |
| L4 Input & output | Validation, upload safety, XSS/CSRF, injection |
| L5 Data protection | Encryption in transit and at rest, field-level encryption for PHI, key management |
| L6 Observability | Audit logs, structured logging, alerting, tamper evidence |
| L7 Supply chain & secrets | Dependency audit, secret handling, build integrity |

**Prompt looping** (functional review loop per feature):
`design doc → implement → parallel subagent review (code-reviewer + security-engineer
L1–L7 + ui-ux accessibility) → fix → re-review until no high findings → hand you the test
checklist`.

## 15. Migration plan (after confirmation)

| Phase | Work | You test |
|---|---|---|
| U1 | Tokens, theming, `src/ui` foundations + adapters; app shell (sidebar / tab bar / toolbar / large title) | Theme toggle, every page still renders, keyboard navigation |
| U2 | Patient portal on new components (mobile-first) + report experiment v2 | Phone-width walkthrough; variants A and B |
| U3 | Doctor workspace, lab, pharmacy (split views) | Clinical flow end-to-end |
| U4 | Admin, experiments, legacy staff pages | Admin walkthrough |
| U5 | Command palette, context menus, privacy screen, a11y audit pass | Screen reader + keyboard checklist |

Each phase ends with a PROGRESS.md entry and a test checklist for you to run.

## 16. U1 implementation spec (foundations + shell)

**Goal:** every existing page renders in the new visual language and theme system without
touching page code. Pages migrate to `src/ui` components in U2–U4.

### 16.1 Token layer (`frontend/src/app/globals.css`)
- Semantic tokens (§4.1) defined three times:
  - `:root`: light values
  - `:root[data-theme="dark"]`: dark values
  - `@media (prefers-color-scheme: dark)` scoped to `:root:not([data-theme="light"])`
- `next-themes` always writes the **resolved** theme (`light`/`dark`) to `data-theme`, including for System. The `prefers-color-scheme` block only covers first paint before its script runs.
- **Legacy aliases:** the old variable names (`--text-primary`, `--surface-1`, `--primary`,
  `--border-default`, `--success`, `--badge-*` …) are redefined as references to the
  semantic tokens. Every existing inline style is therefore themed automatically.
- Tailwind v4 `@theme inline` maps semantic tokens to utilities (`bg-surface`, `text-fg`,
  `text-fg-2`, `border-sep`, `bg-accent`, `rounded-card`, …) for `src/ui` components.
- External Google Fonts `@import` removed (privacy / L7). The font stack is §4.2; the
  `--font-manrope` / `--font-heading` aliases point at it.
- Legacy classes (`.btn*`, `.card`, `.badge*`, `.input`, `.table*`, `.nav-item`, …) are
  restyled to Clarity (radii, tints, focus ring, press scale) but keep their names.
- Accessibility media: reduced motion, reduced transparency, more contrast, forced colors.

### 16.2 Theme
- `src/ui/theme/ThemeProvider.tsx` wraps `next-themes` (`attribute="data-theme"`,
  `defaultTheme="system"`, `enableSystem`, `disableTransitionOnChange`). It is mounted in
  the root layout, so `/login` is themed too.
- `src/ui/theme/ThemeSwitcher.tsx`: a `SegmentedControl` (System · Light · Dark), shown in
  the account menu and on the patient Privacy page.
- Root layout: remove the forced `dark` class, `colorScheme` style and `bg-black`.

### 16.3 `src/ui` foundations (Tailwind + Radix, no inline styles)
`cn` helper · `Button` · `IconButton` · `Card` · `ListGroup`/`ListRow` · `SegmentedControl` ·
`Switch` · `StatusPill` · `Banner` · `Sheet` (Radix Dialog: bottom sheet on compact,
centred on larger) · `LargeTitle` · shell (`AppShell`, `SidebarNav`, `TabBar`, `Toolbar`).
`components/ui/index.tsx` keeps its exports as adapters: `Button`/`Badge`/`PageHeader`
delegate to the new primitives with compatible props.

### 16.4 Navigation source of truth
`src/lib/navigation.ts`: `navigationFor(role, flags)` returns sidebar sections **and**
tab-bar items (≤ 4 + More), so desktop and mobile can never drift apart. It replaces the
inline `navGroupsFor` in `Sidebar.tsx`.

### 16.5 Shell behaviour
| Width | Behaviour |
|---|---|
| < 640 px | Sidebar hidden · floating glass `TabBar` at the bottom (safe-area aware) · "More" opens a `Sheet` with the remaining items · page gets bottom padding |
| 640–1023 px | 76 px icon rail (labels as tooltips) |
| ≥ 1024 px | 264 px source-list sidebar; collapsible to the rail (preference stored locally) |

- `Toolbar` (glass, sticky): compact page title (appears when the `LargeTitle` scrolls
  away, via IntersectionObserver), search button, notifications popover, account menu
  (name, role, theme switcher, sign out).
- Features carried over from the old `Navbar`: real notifications (60 s poll, mark
  read / all read), quick links (now a `Sheet`; the full ⌘K palette is U5), sign-out.
- Old `components/layout/Navbar.tsx` and `Sidebar.tsx` are removed once `AppShell`
  replaces them in `(dashboard)/layout.tsx`.

### 16.6 Out of scope for U1
Page-level migrations (U2–U4), experiment v2 bump (U2), command palette, context menus,
privacy screen (U5), sheet drag-to-dismiss (U2).

### 16.7 Security notes (L1–L7 relevant to U1)
- The `next-themes` pre-paint script is inline. If a strict CSP is added later, it needs a
  nonce (`ThemeProvider nonce`).
- `localStorage` holds only the theme and sidebar preferences, which are non-sensitive.
- No new network calls. The Google Fonts request is removed.

### 16.8 Review loop results (D5): round 1

Three reviewers ran in parallel. All were read-only and ran no builds or tests.

| Reviewer | Verdict | Fixed |
|---|---|---|
| Code | 2 × P0, 1 × P1, 8 × P2 | ✅ All except the token-rename nit (done differently: `--ff-*` / `--elev-*` source tokens) |
| Security (L1–L7) | No critical, high or medium findings. 2 × low (L4 notification open redirect, L1 CSP nonce for the theme script) | ✅ L4 fixed client-side and server-side (`notify.ts` path allowlist) · L1 documented (nonce when CSP lands) |
| Accessibility (WCAG 2.2 AA) | 5 high, 9 medium, ~10 low | ✅ All high and medium · most low |

Key fixes:
- Base and legacy CSS moved into `@layer base` / `@layer components`. Unlayered rules were overriding every Tailwind utility.
- `cn` registers the Clarity type scale with tailwind-merge. Before this, `text-callout` stripped `text-fg`.
- New fill tokens: `--accent-fill` (white text 5.15:1 in both themes) and `--critical-fill` (6.4:1).
- Darker light-mode status colours (≥ 5:1 on their tints). `--fg-tertiary` adjusted. `--switch-off` (≥ 3:1).
- Glass alpha raised to 0.9.
- Forced-colours outlines and borders on all interactive chrome.
- `prefers-contrast` now beats the theme selectors.
- Sheet focus returns to the opener.
- One `nav "Main"` landmark.
- Rail tooltips appear on keyboard focus.
- 44 px compact targets.
- Scroll padding under the sticky chrome.
- "Mark all read" keeps focus and announces itself.
- ⌘K is ignored while typing.
- Quick actions restored ("Add new patient", "Schedule appointment"; patient: request consultation, upload report).
- Unread count is now computed over all notifications.
- Sign-out keeps the device's theme and sidebar preferences.
- Navigation unit tests added: `frontend/src/lib/navigation.test.ts`.

Carried to backlog (pre-existing, need an architecture decision, so they will be confirmed with the owner first):
- Access JWT in `localStorage` with a 7-day lifetime. Proposal: httpOnly cookie only, 15 min access token + refresh.
- `/logout` does not revoke the access token. Proposal: token version / denylist.
- No security headers or CSP in `next.config.ts`. Proposal: `headers()` + nonce-based CSP.
