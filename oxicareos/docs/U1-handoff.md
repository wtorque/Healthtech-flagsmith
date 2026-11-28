# U1 Handoff: Clarity foundations + adaptive shell

**Date:** 2026-11-28
**Phase:** U1 of 5 (`docs/ui-architecture.md` §15–16)
**Status:** 🟡 Built and reviewed (2 rounds). **Not yet tested.** You run every test.
**Design decisions applied:**
- D1: theme follows the system, with Light/Dark override
- D2: system font stack
- D3: Tailwind v4 + Radix in `src/ui`
- D5: 7-layer security + review loop
- D4 (experiment v2) applies in U2.

---

## 1. What changed, in plain words

| Area | Before | After U1 |
|---|---|---|
| Theme | Forced dark, no choice | Follows the device by default; **System / Light / Dark** switch |
| Fonts | Inter + Manrope downloaded from Google | Each OS's own UI font (SF Pro, Segoe UI Variable, Roboto, Cantarell); Inter as fallback; no Google request |
| Desktop navigation | Fixed 260 px sidebar | macOS-style source list (264 px), **collapsible to a 76 px icon rail**, preference remembered |
| Tablet (640–1023 px) | Sidebar disappeared (no navigation) | Icon rail; labels appear as tooltips on hover **and** keyboard focus |
| Phone (< 640 px) | No navigation | Floating glass **tab bar** (4 tabs + More) with a bottom **More sheet** |
| Top bar | Navbar with breadcrumbs, mock-style search | Glass **toolbar**: compact page title on scroll, notifications, account menu, **⌘K / Ctrl K quick find** (pages + actions) |
| Page titles | 24 px heading | iOS-style **large title** (34 px) that hands off to the toolbar on scroll |
| Components | Inline styles, no hover/focus/theme | Token-driven `src/ui` library; old `Button` / `PageHeader` now render through it |
| Existing pages | Dark-only colours | All pages re-themed automatically through variable aliases (no page code changed) |

---

## 2. Files

### New
| Path | Purpose |
|---|---|
| `frontend/src/ui/Button.tsx` | `Button` (filled / tinted / plain / gray / destructive) and `IconButton` (labelled, unread badge) |
| `frontend/src/ui/Card.tsx` | Solid content surface + header |
| `frontend/src/ui/ListGroup.tsx` | iOS inset-grouped list (`ListGroup`, `ListRow`) |
| `frontend/src/ui/SegmentedControl.tsx` | Radio-group segmented control (arrows, Home/End, RTL) |
| `frontend/src/ui/Switch.tsx` | iOS/One UI toggle (Radix) |
| `frontend/src/ui/StatusPill.tsx` | Status pill: icon + word, never colour alone |
| `frontend/src/ui/Banner.tsx` | Info / success / warning / emergency banner |
| `frontend/src/ui/Sheet.tsx` | Bottom sheet on phones, centred panel on larger screens; focus returns to the opener |
| `frontend/src/ui/LargeTitle.tsx`, `page-title-store.ts` | Large title + compact-title handoff to the toolbar |
| `frontend/src/ui/theme/ThemeProvider.tsx`, `ThemeSwitcher.tsx` | `next-themes` wrapper; System / Light / Dark control |
| `frontend/src/ui/shell/AppShell.tsx` | Adaptive layout + skip link |
| `frontend/src/ui/shell/SidebarNav.tsx` | Sidebar / icon rail |
| `frontend/src/ui/shell/TabBar.tsx` | Phone tab bar + More sheet |
| `frontend/src/ui/shell/Toolbar.tsx` | Glass toolbar |
| `frontend/src/ui/shell/QuickFind.tsx` | ⌘K quick find (actions + pages) |
| `frontend/src/ui/shell/NotificationsButton.tsx` | Notifications popover (60 s poll) |
| `frontend/src/ui/shell/AccountButton.tsx` | Account menu (role, theme, sign out) |
| `frontend/src/ui/shell/sidebar-store.ts`, `use-is-wide.ts` | Sidebar preference; breakpoint hook |
| `frontend/src/ui/index.ts` | Public exports |
| `frontend/src/lib/navigation.ts` | **Single source of truth** for sidebar, tab bar and quick find per role/flag |
| `frontend/src/lib/navigation.test.ts` | 8 unit tests for navigation |
| `frontend/vitest.config.ts` | Frontend test runner config |

### Changed
| Path | Change |
|---|---|
| `frontend/src/app/globals.css` | Rewritten token layer: light / dark / system-dark tokens, legacy aliases, Tailwind bridge, CSS layers, accessibility media |
| `frontend/src/app/layout.tsx` | ThemeProvider; forced dark removed; system fonts; light/dark `theme-color` |
| `frontend/src/app/(dashboard)/layout.tsx` | Uses `AppShell` |
| `frontend/src/app/(auth)/layout.tsx` | Sign-in pinned to light until U4 |
| `frontend/src/components/ui/index.tsx` | `Button` and `PageHeader` are adapters over `src/ui` |
| `frontend/src/app/(dashboard)/portal/privacy/page.tsx` | Appearance switch; renamed "Privacy & settings" |
| `frontend/src/lib/utils.ts` | `cn` knows the Clarity type scale (tailwind-merge config) |
| `frontend/src/lib/session.ts` | Sign-out keeps theme/sidebar preferences |
| `frontend/tsconfig.json` | Test files excluded from the app build |
| `frontend/package.json` | `vitest` dev dependency + `npm test` |
| `backend/src/lib/notify.ts` | Only plain in-app paths stored as notification links |

### Removed
- `frontend/src/components/layout/Navbar.tsx`
- `frontend/src/components/layout/Sidebar.tsx`

---

## 3. Design tokens (quick reference)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg-app` | `#F2F2F7` | `#000000` | Page background |
| `--bg-surface` | `#FFFFFF` | `#1C1C1E` | Cards, lists, sheets |
| `--fg-primary` / `-secondary` / `-tertiary` | `#111114` / `#4F4F5A` / `#66666F` | `#F5F5F7` / `#AEAEB6` / `#9C9CA3` | Text |
| `--accent` (text, icons, focus) | `#0A66E8` | `#3D8BFF` | Links, selection |
| `--accent-fill` (filled buttons) | `#0A66E8` | `#0A66E8` | White text ≥ 5:1 in both themes |
| `--status-ok` / `warn` / `critical` | `#116B35` / `#974509` / `#B42318` | `#30D158` / `#FFB340` / `#FF6961` | Reserved for state, always with icon + label |
| `--bg-glass` | 90% white | 90% `#1C1C1E` | Toolbar and tab bar only |

Contrast checked to WCAG 2.2 AA (≥ 4.5:1 for text, ≥ 3:1 for controls) in both themes.

---

## 4. Review loop results (D5)

| Round | Reviewer | Findings | Outcome |
|---|---|---|---|
| 1 | Code | 2 × P0, 1 × P1, 8 × P2 | ✅ Fixed |
| 1 | Security (L1–L7) | 0 critical/high/medium · 2 low | ✅ L4 fixed · L1 (CSP nonce) documented for later |
| 1 | Accessibility (WCAG 2.2 AA) | 5 high · 9 medium · ~10 low | ✅ All high/medium fixed, most low |
| 2 | Verification | 8/9 pass; test tooling vs build failed | ✅ Fixed (tests excluded from build; `npm install` by you) |
| 2 | Verification | 3 new P2 | ✅ Fixed |

**Most important fixes:**
- Old CSS rules were silently overriding every new Tailwind class. Moved into CSS layers.
- The class-merge helper was deleting text colours. It now knows the Clarity type scale.
- In dark mode, white on blue and white on red failed contrast. Added dedicated fill colours.
- In light mode, the status colours on their tints failed contrast. Darkened them.
- After a sheet closed, focus was lost. It now returns to the button that opened it.
- In Windows High Contrast, the switch, selected segment and active tab were invisible. Fixed.
- A notification link could redirect off-site (`/\evil.com`). Blocked in the browser and in the backend.

---

## 5. How to test (you run these)

### 5.1 Automated

```bash
cd ~/Desktop/code/oxicareOS/frontend
npm install
npm test
npx tsc --noEmit
npx eslint src/ui src/lib src/app/layout.tsx "src/app/(dashboard)/layout.tsx"
npm run build
npm run start            # http://localhost:3000

cd ../backend
npm test
```

| Command | Expected result |
|---|---|
| `npm install` | Installs `vitest`; `package-lock.json` updated |
| `npm test` (frontend) | **8 passed** |
| `npx tsc --noEmit` | No output (no errors) |
| `npx eslint …` | No errors in these paths |
| `npm run build` | `✓ Compiled successfully`, 29 routes |
| `npm test` (backend) | **48 passed** |

The backend must be running on port **5050**, and `frontend/.env.local` must contain
`NEXT_PUBLIC_API_URL=http://localhost:5050/api/v1`.

### 5.2 Manual: tick each one

Logins:
- Admin: `admin@hospital.com` / `Admin@123456`
- Doctor: `anita.mehta@hospital.com` / `Doctor@123456`
- Patient: `priya.sharma@patient.demo` / `Patient@123456`

| # | Area | Steps | Expected | ✓ / ✗ |
|---|---|---|---|---|
| T1 | Theme: system | Set OS to dark, open the app, then switch OS to light | App follows the OS live | |
| T2 | Theme: override | Account menu → Light, then Dark, then System | Changes instantly; selected segment is clearly marked | |
| T3 | Theme: persistence | Choose Dark → reload → sign out → sign in | Still Dark; no light flash on reload | |
| T4 | Sidebar (≥ 1024 px) | Click "Collapse" at the bottom of the sidebar, then reload | Rail stays collapsed; icons centred | |
| T5 | Icon rail (~800 px) | Press Tab into the sidebar icons | Each icon shows its label tooltip on focus | |
| T6 | Phone (~390 px) | Resize or use device mode | Bottom tab bar visible, sidebar hidden, content not hidden behind the bar | |
| T7 | More sheet | Phone width → More → tap any item | Navigates and the sheet closes | |
| T8 | More sheet: same page | Open More → tap the page you are already on | Sheet closes | |
| T9 | Patient tabs | Log in as Priya at phone width | Tabs: Home, Reports, Care, Medicines, More | |
| T10 | Care tab | Patient → Diagnostics page | "Care" tab highlighted | |
| T11 | Doctor nav | Log in as Dr. Anita | "My Workspace" first in sidebar and tab bar | |
| T12 | Admin nav | Log in as admin | "Experiments" and "Prescription Orders" present | |
| T13 | Compact title | Scroll down any page with a large title | Title fades into the toolbar | |
| T14 | Quick find | Press ⌘K (Mac) or Ctrl K (Windows) | Sheet with **Actions** (e.g. "Add new patient") and **Pages** | |
| T15 | Quick find in text field | Focus any text input, press ⌘K / Ctrl K | Does **not** open (browser default instead) | |
| T16 | Notifications | Open the bell, use "Mark all read" | Badge clears; focus stays on the button; screen reader says "All notifications marked as read" | |
| T17 | Skip link | Load a page, press Tab once | "Skip to content" appears; Enter moves focus to the page | |
| T18 | Sheet focus | Open More or quick find, press Esc | Sheet closes; focus returns to the button that opened it | |
| T19 | Segmented keys | Focus the theme switcher, use ← → Home End | Moves and selects | |
| T20 | Legacy pages | Visit Dashboard, Patients, Billing, Lab, Rooms in **both** themes | Readable everywhere; screenshot anything that isn't | |
| T21 | Patient flow smoke | Priya: Reports → open a report; Privacy → Appearance switch | Works as before, in the new look | |
| T22 | Sign out | Sign out from the account menu, the sidebar, and the More sheet | Returns to login each time | |
| T23 (optional) | Accessibility settings | macOS: Reduce motion / Reduce transparency / Increase contrast. Windows: High Contrast | No animations / solid bars / stronger lines / all controls visible | |

### 5.3 How to report
For each ✗, give the test number, the browser and width, what you saw, and a screenshot if
possible. I'll fix it and give you a re-test list for only the affected items.

---

## 6. Known limitations (by design for U1)

- **Sign-in screen** is light-only until U4.
- **Old pages** use the new colours and type, but still have their own layouts and inline
  styles. They are rebuilt on `src/ui` in U2–U4.
- **Quick find** covers pages and a few actions. Full search across records is U5.
- **Sheets** don't support drag-to-dismiss yet (U2).
- **Report experiment** is still version 1. It moves to v2 when the reports page is restyled in U2.

## 7. Security backlog (pre-existing; needs your decision before we change it)

| Item | Layer | Current | Proposal |
|---|---|---|---|
| Access token storage | L2/L5 | JWT in `localStorage`, valid 7 days | httpOnly cookie only; 15-min access token + refresh |
| Logout revocation | L2 | Token keeps working after logout | Token version / denylist checked in `authenticate` |
| Security headers / CSP | L1 | None | `headers()` in `next.config.ts` + nonce-based CSP (theme script gets the nonce) |

## 8. Next phase (after U1 passes)

**U2: patient portal on the new components (mobile-first), and report experiment v2.**
Followed by the same loop: design → build → 3 reviewers → fixes → your test list.
