# OxicareOS — Complete System Guide

OxicareOS (branded in the UI as **Hospital OS v2.0 Enterprise**) is a hospital operating system. It covers patient registration, appointments, doctors and staff, rooms and beds, billing, pharmacy, laboratory, internal chat, notifications, and reports in one web app.

This document explains what the system does, how each part works, and what is finished versus still placeholder. It reflects the code as of 2026-11-27.

---

## Table of contents

1. [At a glance](#1-at-a-glance)
2. [Architecture](#2-architecture)
3. [Tech stack](#3-tech-stack)
4. [Repository layout](#4-repository-layout)
5. [How a request flows](#5-how-a-request-flows)
6. [Authentication and sessions](#6-authentication-and-sessions)
7. [Roles and permissions (RBAC)](#7-roles-and-permissions-rbac)
8. [Feature modules](#8-feature-modules)
9. [Real-time layer (Socket.IO)](#9-real-time-layer-socketio)
10. [Redis: caching, analytics, rate limiting](#10-redis-caching-analytics-rate-limiting)
11. [Data model](#11-data-model)
12. [API reference](#12-api-reference)
13. [Frontend structure](#13-frontend-structure)
14. [Design system](#14-design-system)
15. [Setup and running locally](#15-setup-and-running-locally)
16. [Configuration (environment variables)](#16-configuration-environment-variables)
17. [Seed data and demo logins](#17-seed-data-and-demo-logins)
18. [Implementation status](#18-implementation-status)
19. [Known issues and risks](#19-known-issues-and-risks)
20. [Suggested roadmap](#20-suggested-roadmap)

---

> **2026-11-28 upgrade:** OxicareOS now includes a patient portal, a doctor workspace, a diagnostics
> lifecycle, prescription-linked pharmacy ordering, an AI-assistant adapter, and a Flagsmith-powered A/B
> experiment. Staff modules are staff-only and `/auth/register` is admin-only. See `docs/HACKATHON.md`,
> `docs/flagsmith-setup.md` and `docs/ai-assistant-contract.md`. Sections below describe the original
> system; §19 issues marked fixed there are resolved.

## 1. At a glance

| Item | Value |
|------|-------|
| Product | Hospital management / operating system for staff (not patients) |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4 |
| Backend | Node.js, Express 4, TypeScript, Prisma 5 |
| Database | SQLite in development (`backend/prisma/dev.db`), PostgreSQL schema ready for production |
| Real-time | Socket.IO |
| Cache / analytics | Redis (optional; the app keeps working without it) |
| Auth | JWT (Bearer header or HTTP-only cookie) plus express-session |
| API base | `http://localhost:5000/api/v1` |
| Web app | `http://localhost:3000` |
| Users | Admin, Doctor, Nurse, Receptionist, Pharmacist, Lab Tech (Patient role exists in schema only) |
| Locale | India-first: ₹ currency, `en-IN` time format, IFSC bank codes, country defaults to India |

---

## 2. Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI[Next.js app<br/>localhost:3000]
        LS[(localStorage<br/>accessToken, user)]
        UI --- LS
    end

    subgraph Backend [Express API · localhost:5000]
        MW[Middleware chain<br/>helmet · CORS · rate limit · session · analytics]
        R[Route modules<br/>/api/v1/*]
        IO[Socket.IO server]
        MW --> R
    end

    DB[(SQLite dev.db<br/>or PostgreSQL)]
    RD[(Redis<br/>optional)]

    UI -- "REST + JSON<br/>Bearer token / cookie" --> MW
    UI -. "WebSocket (planned)" .-> IO
    R -- Prisma ORM --> DB
    MW -- "rate limits, active users,<br/>API counters" --> RD
    R -- "emit events" --> IO
```

Three tiers:

1. **Frontend** — a Next.js client app. Every dashboard page is a client component that calls the REST API through a small `fetch` wrapper.
2. **Backend** — one Express server. It hosts the REST API and the Socket.IO server on the same HTTP port.
3. **Storage** — Prisma talks to SQLite (dev) or PostgreSQL (prod). Redis is used for rate limits, counters and caching; if Redis is down, those features fail open and the API still works.

---

## 3. Tech stack

### Frontend (`frontend/`)

| Concern | Library |
|---------|---------|
| Framework | Next.js 16.2 (App Router), React 19.2 |
| Language | TypeScript 5 |
| Styling | Tailwind CSS v4 + CSS variables in `globals.css` |
| UI primitives | Radix UI (dialog, dropdown, select, tabs, tooltip, switch, popover, …) |
| Icons | lucide-react |
| Charts | Recharts |
| Animation | Framer Motion |
| State | Zustand (persisted store) |
| Forms | React Hook Form + Zod |
| Tables | TanStack Table |
| Dates | date-fns |
| Real-time client | socket.io-client (installed, not wired yet) |
| Theming | next-themes |
| Fonts | Inter + Manrope via `next/font/google` |

### Backend (`backend/`)

| Concern | Library |
|---------|---------|
| Server | Express 4 |
| Language | TypeScript, run with `tsx` in dev |
| ORM | Prisma 5 |
| Auth | jsonwebtoken, bcryptjs (12 salt rounds) |
| Sessions | express-session (memory store; Redis store prepared but commented out) |
| Validation | Zod |
| Security | Helmet, CORS, express-rate-limit, custom Redis rate limiter |
| Real-time | Socket.IO 4 |
| Cache | ioredis |
| Misc | compression, cookie-parser, morgan logging |

---

## 4. Repository layout

```
oxicareOS/
├── README.md                    # Short product readme
├── OXICAREOS.md                 # This document
│
├── backend/                     # Express + Prisma API
│   ├── .env / .env.example      # Configuration
│   ├── check-users.js           # Debug script: lists users, checks admin password
│   ├── prisma/
│   │   ├── schema.prisma        # ACTIVE schema (SQLite, string enums)
│   │   ├── schema.postgres.prisma # Production schema (PostgreSQL, real enums)
│   │   ├── seed.ts              # Demo data
│   │   └── dev.db               # SQLite database file
│   └── src/
│       ├── server.ts            # App entry: middleware, routes, Socket.IO, listen
│       ├── test-api.ts          # Smoke test script against port 5009
│       ├── lib/
│       │   ├── prisma.ts        # Prisma singleton
│       │   ├── redis.ts         # ioredis client (lazy, fail-safe)
│       │   ├── cache.ts         # CacheService (domain cache helpers)
│       │   ├── analytics.ts     # Active users, API counters, metrics, login lockout
│       │   └── socket.ts        # Socket.IO rooms + emit helpers
│       ├── middleware/
│       │   ├── auth.middleware.ts       # authenticate / authorize / optionalAuth
│       │   ├── session.middleware.ts    # express-session config
│       │   ├── rate-limit.middleware.ts # Redis-backed limiter
│       │   └── error.middleware.ts      # Global error handler
│       └── routes/              # One file per module (12 files)
│
├── frontend/                    # Next.js web app
│   ├── next.config.ts           # Image hosts, API/socket URL env
│   ├── functions/               # Empty Firebase Cloud Functions template
│   ├── .firebase/               # Firebase Hosting cache
│   └── src/
│       ├── app/
│       │   ├── page.tsx         # "/" → redirects to /login
│       │   ├── (auth)/login/    # Login screen
│       │   └── (dashboard)/     # All signed-in pages (sidebar + navbar layout)
│       ├── components/
│       │   ├── layout/          # Sidebar, Navbar
│       │   ├── modals/          # AssignBedModal
│       │   └── ui/              # Shared UI pieces
│       ├── lib/
│       │   ├── api.ts           # Typed API client for every module
│       │   ├── store.ts         # Zustand store
│       │   └── utils.ts         # Helpers
│       └── types/index.ts       # Shared TypeScript types
│
└── functions/                   # Older copy of backend routes + schema (no package.json, not runnable)
```

---

## 5. How a request flows

Example: a receptionist registers a patient.

```mermaid
sequenceDiagram
    participant U as Browser (Next.js)
    participant E as Express
    participant A as authenticate()
    participant Z as authorize()
    participant P as Prisma
    participant D as Database

    U->>E: POST /api/v1/patients<br/>Authorization: Bearer <JWT>
    E->>E: helmet, CORS, rate limits,<br/>JSON parse, session, analytics
    E->>A: route-level middleware
    A->>A: session.userId? else verify JWT
    A->>P: user exists and isActive?
    P->>D: SELECT users
    A->>Z: req.user = {id, email, role}
    Z->>Z: role in [ADMIN, RECEPTIONIST, DOCTOR, NURSE]?
    Z->>E: next()
    E->>E: Zod validates body
    E->>P: count patients → HOS-YYYY-NNNN
    P->>D: INSERT patient
    E-->>U: 201 { success, message, data }
```

### Global middleware order (`backend/src/server.ts`)

1. **Helmet** — security headers, cross-origin resource policy relaxed.
2. **CORS** — only `CORS_ORIGIN` (default `http://localhost:3000`), credentials allowed.
3. **express-rate-limit** on `/api/` — 100 requests / 15 min per IP (configurable).
4. **Body parsers** — JSON and URL-encoded, 10 MB limit; cookie-parser; gzip compression.
5. **express-session** — cookie `hospital_os_session`, HTTP-only, `sameSite=lax`, 7 days, rolling.
6. **morgan** — `dev` format in development, `combined` otherwise.
7. **Analytics tracker** — counts each API call and active user in Redis (non-blocking).
8. **Redis rate limiter** on `/api/v1/` — 100 requests / 15 min per user ID or IP; sets `X-RateLimit-*` headers.
9. **Auth limiter** on `/api/v1/auth` — 10 attempts / 15 min.
10. **Routes**, then a 404 handler, then the global error handler.

### Response format

Every endpoint returns the same envelope:

```json
{ "success": true, "message": "optional", "data": { }, "pagination": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 } }
```

Errors return `{ "success": false, "message": "...", "errors": [ ...zod issues ] }` with status 400 (validation), 401 (no auth), 403 (wrong role), 404, 409 (duplicate), 429 (rate limit) or 500.

### Human-readable IDs

Records get a UUID primary key plus a readable code. Codes come from `count + 1`, zero-padded to 4 digits.

| Entity | Format | Example |
|--------|--------|---------|
| Patient | `HOS-<year>-<n>` | `HOS-2026-0006` |
| Appointment | `APT-<year>-<n>` | `APT-2026-0001` |
| Bill | `BILL-<year>-<n>` | `BILL-2026-0012` |
| Admission | `ADM-<year>-<n>` | `ADM-2026-0003` |
| Lab test | `LAB-<year>-<n>` | `LAB-2026-0020` |
| Doctor employee | `DOC-<n>` | `DOC-0005` |
| Staff employee | auto `cuid()` | — |

---

## 6. Authentication and sessions

### Login

1. User submits email and password on `/login`.
2. `POST /api/v1/auth/login` validates input with Zod.
3. Backend loads the user, rejects if missing or `isActive=false`, and checks the password with bcrypt.
4. Backend creates two JWTs:
   - **Access token** — payload `{id, email, role}`, signed with `JWT_SECRET`, expires in `JWT_EXPIRES_IN` (default 7 days).
   - **Refresh token** — payload `{id}`, signed with `JWT_REFRESH_SECRET`, expires in 30 days. Stored in `users.refreshToken`.
5. Backend sets the access token as an HTTP-only `accessToken` cookie and also returns it in the JSON body.
6. Frontend saves `accessToken` and `user` in `localStorage`, then redirects to `/dashboard`.

### Authenticating each request (`authenticate` middleware)

The middleware checks, in order:

1. `req.session.userId` (server session), else
2. `Authorization: Bearer <token>` header, else
3. `accessToken` cookie.

It then re-loads the user from the database and rejects the request if the user is gone or deactivated. So deactivating a user takes effect immediately, even with a valid token.

### Other auth endpoints

- `POST /auth/register` — creates a user with profile; default role `RECEPTIONIST`. Password minimum 8 characters.
- `GET /auth/me` — current user with profile and doctor record.
- `POST /auth/logout` — clears the stored refresh token and the cookie. The frontend also clears `localStorage`.

### Brute-force protection

- Auth routes are limited to 10 requests / 15 min.
- `Analytics.trackFailedLogin` / `isAccountLocked` support a 5-failure lockout for 15 minutes. These helpers exist but the login route does not call them yet.

---

## 7. Roles and permissions (RBAC)

Roles: `ADMIN`, `DOCTOR`, `NURSE`, `RECEPTIONIST`, `PHARMACIST`, `LAB_TECH`, `PATIENT`.

`authorize(...roles)` returns 403 when the caller's role is not listed. Routes without `authorize` accept any signed-in user.

| Action | ADMIN | DOCTOR | NURSE | RECEPTIONIST | PHARMACIST | LAB_TECH |
|--------|:-----:|:------:|:-----:|:------------:|:----------:|:--------:|
| View patients | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Create / edit patient | ✅ | ✅ | ✅ | ✅ | — | — |
| Deactivate patient | ✅ | — | — | — | — | — |
| View appointments | ✅ | own only | ✅ | ✅ | ✅ | ✅ |
| Book appointment | ✅ | ✅ | — | ✅ | — | — |
| Change appointment status | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Cancel appointment | ✅ | — | — | ✅ | — | — |
| Add doctor | ✅ | — | — | — | — | — |
| Create bill / record payment | ✅ | — | — | ✅ | — | — |
| Create / edit room | ✅ | — | — | ✅ | — | — |
| Admit patient to bed | ✅ | ✅ | — | ✅ | — | — |
| Discharge patient | ✅ | ✅ | — | — | — | — |
| Dashboard stats | ✅ | ✅ | — | ✅ | — | — |
| Revenue chart | ✅ | — | — | ✅ | — | — |
| Staff create / edit / role / salary / deactivate | ✅ | — | — | — | — | — |
| See salary and bank details | ✅ | — | — | — | — | — |
| Pharmacy, lab, chat, notifications | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

Special rules:

- **Doctors see only their own appointments.** The appointments list forces `doctorId` to the caller's doctor record.
- **Salary privacy.** Staff list and staff detail strip `monthlySalary`, `annualSalary`, `bankAccount`, `bankName`, `ifscCode` unless the caller is ADMIN.
- **Chat privacy.** Only conversation participants can read or post messages (403 otherwise).
- **Notifications** are always scoped to the caller's user ID.

---

## 8. Feature modules

Each module lists what it does, how it works, and its current UI state. "Live" means the page reads or writes real API data. "Static" means the page shows hard-coded sample data.

### 8.1 Login (`/login`) — Live

- Split screen: brand panel (feature list, marketing stats) and sign-in form.
- Show/hide password, loading state, error messages from the API.
- On success stores token and user, then redirects to `/dashboard`.
- `/` always redirects to `/login`.

### 8.2 Staff dashboard (`/dashboard`) — Static

The landing page is a **Staff & Attendance** board, not a clinical KPI board.

- KPI cards: total staff, present (incl. on duty), on leave, absent, half day, with attendance %.
- Per-role summary: doctors, nurses, lab technicians, receptionists, pharmacists — active vs total.
- Staff table with check-in / check-out times, shift, department, assigned task, phone.
- Filters by role and attendance status, plus name/department search.
- Shift coverage panel: Morning 07:00–15:00, Afternoon 13:00–21:00, Night 20:00–08:00.
- Live clock refreshed every minute.

Data comes from an in-file `staffList` array of 18 sample staff. The backend already has `/staff` and `/dashboard/*` endpoints that could feed this page.

### 8.3 Patients (`/patients`, `/patients/new`) — Live

**List page**

- Calls `GET /patients?search=` and maps results into rows (age from date of birth, blood group formatted as `B+`, etc.).
- Search matches first name, last name, patient ID, phone, email.
- Falls back to sample patients when the API returns nothing or fails.

**Register page** — a 4-step wizard:

1. Personal info (name, DOB, gender, blood group)
2. Contact (phone, email, address, city, state, pincode, emergency contact)
3. Medical (allergies, chronic conditions)
4. Insurance (provider, policy number)

On submit it calls `POST /patients`, shows success, then returns to the list after 2 seconds.

**Backend behaviour**

- Zod validation: names ≥ 2 chars, phone ≥ 10 chars, gender `MALE|FEMALE|OTHER`, blood group `A_POS … O_NEG`.
- `allergies` and `chronicConditions` are arrays in the API but stored as JSON strings (SQLite has no arrays). Routes convert both ways.
- `GET /patients/:id` returns the patient with last 5 appointments, latest vitals, last 5 bills, last 5 prescriptions.
- Delete is a **soft delete** (`isActive=false`). Inactive patients disappear from lists.

### 8.4 Appointments (`/appointments`, `/appointments/new`) — List static, booking live

**Booking page**

- Patient picker and doctor picker, each searching the API as you type.
- Date/time, type, symptoms, notes.
- Calls `POST /appointments`, then returns to the list.

**List page** shows sample appointments, a week calendar strip, and summary counts (static).

**Backend behaviour**

- Types: `CONSULTATION`, `FOLLOW_UP`, `EMERGENCY`, `ROUTINE_CHECKUP`, `SPECIALIST`, `PROCEDURE`, `LAB_TEST`, `RADIOLOGY`.
- Default duration 30 min; optional room.
- Filters: `status`, `doctorId`, `date` (whole day), with pagination.
- Doctors only see their own appointments.
- After creating, emits `appointment:new` to the `role:DOCTOR` Socket.IO room.
- Status change via `PATCH /:id/status` (with optional `cancelReason`). `DELETE` sets status `CANCELLED` (no hard delete).

### 8.5 Doctors & departments (`/doctors`) — Static

- UI shows doctor cards and counts (total, available, in clinic, on leave) from sample data.

**Backend behaviour**

- `GET /doctors` — available doctors with profile, department, active schedules, appointment count. Filter by department or search by specialization / first name.
- `GET /doctors/:id` — full profile with schedule, last 10 appointments, appointment and prescription counts.
- `GET /doctors/departments/list` — active departments.
- `POST /doctors` (ADMIN) — in one transaction creates the user (role DOCTOR), profile and doctor record. Employee ID `DOC-NNNN`. Default password `Doctor@123456`.

### 8.6 Rooms & beds (`/rooms`) — Live

- Grid of rooms with status colour, type, floor, wing, daily rate and current patient.
- Counters: total, occupied, available, maintenance.
- **Assign bed** modal: pick a patient (loads up to 100), enter admission reason and diagnosis.
- **Discharge** button frees the room.

**How admission works**

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE
    AVAILABLE --> OCCUPIED: POST /rooms/:id/assign<br/>creates Admission (ADM-…)
    OCCUPIED --> AVAILABLE: POST /rooms/:id/discharge<br/>Admission → DISCHARGED
    AVAILABLE --> MAINTENANCE: PATCH /rooms/:id
    MAINTENANCE --> AVAILABLE: PATCH /rooms/:id
```

- Room types: ICU, OPERATION_THEATER, PRIVATE, GENERAL, MATERNITY, ISOLATION, EMERGENCY, PEDIATRIC.
- `features` (e.g. oxygen, ventilator) stored as a JSON string.
- The room list includes the current admitted patient (`currentPatient`).

### 8.7 Billing (`/billing`) — Static UI, API ready

- UI: revenue cards (total revenue, collected today, pending dues, overdue) and a sample bills table.

**Backend behaviour**

- `POST /billing` takes line items `{description, quantity, unitPrice, category}`. Each item total = quantity × unitPrice. Bill `totalAmount` = sum of item totals. Discount and tax are stored separately; they are not subtracted or added to `totalAmount`.
- `POST /billing/:id/payment` records a payment and updates `paidAmount` in a transaction. Status becomes `PAID` when paid ≥ total, else `PARTIALLY_PAID`.
- Payment methods (by schema): CASH, CARD, UPI, NET_BANKING, INSURANCE, CHEQUE.
- `GET /billing` lists bills with patient, latest payment and item/payment counts. Filter by status.

### 8.8 Pharmacy (`/pharmacy`) — Static UI, API ready

- UI: medicine inventory table with stock, reorder level, price, expiry and status badge (In Stock / Low Stock / Critical).

**Backend behaviour**

- `GET /pharmacy/medicines?search=&lowStock=true` — search by name, generic name, category. `lowStock` returns items at or below their own reorder level.
- `GET /pharmacy/low-stock` — items with stock ≤ 50 (fixed threshold).
- `POST /pharmacy/medicines` — add a medicine.
- `PATCH /pharmacy/medicines/:id/stock` — `{quantity, operation: "add" | "subtract"}`. Stock never goes below 0.
- Each medicine tracks purchase and selling price, batch number, expiry date and whether it needs a prescription.

### 8.9 Laboratory (`/lab`) — Static UI, API ready

- UI: summary cards (tests today, pending, completed, abnormal) and a sample tests table.

**Backend behaviour**

- `POST /lab` orders a test; `orderedById` = current user; ID `LAB-YYYY-NNNN`.
- `PATCH /lab/:id/results` saves results, normal range, unit and remarks, then sets status `COMPLETED` and `completedAt`.
- Lifecycle in schema: ORDERED → SAMPLE_COLLECTED → PROCESSING → COMPLETED (or CANCELLED). Only ORDERED and COMPLETED are set by the API today.

### 8.10 Messages & chat (`/chat`) — Live (with a token bug, see §19)

- Left: conversation list with last message. Right: message thread with auto-scroll.
- "New chat" modal searches active users by name or email.
- Direct chats are de-duplicated: opening a chat with someone you already talk to returns the existing conversation.
- Group and support conversations take a list of participant IDs.
- Mark-as-read updates `lastReadAt` and flags others' messages as read.
- Backend emits `chat:message` to the `chat:<conversationId>` Socket.IO room on every new message. Typing indicators are relayed via `chat:typing`.
- Message types: TEXT, IMAGE, FILE, SYSTEM (file upload is not built yet; `fileUrl` must be an existing URL).

### 8.11 Staff management (API only)

No dedicated page yet; the "Doctors & Staff" sidebar entry points to the doctors page.

- `GET /staff` — list users who have a staff profile; filter by role, department, search; paginated.
- `POST /staff` (ADMIN) — create user + profile + staff profile (designation, department, monthly/annual salary, bank details, joining date, shift, emergency contact). Annual salary defaults to monthly × 12.
- `PATCH /staff/:id/role` — change role, designation, department.
- `PATCH /staff/:id/salary` — change pay and bank details (creates a staff profile if missing).
- `PATCH /staff/:id` — activate/deactivate, name, phone, shift, emergency contact.
- `DELETE /staff/:id` — soft delete (deactivate).
- Shift types: MORNING, AFTERNOON, NIGHT.

### 8.12 Notifications — API live, bell static

- `GET /notifications` — last 50 for the current user.
- `PATCH /notifications/:id/read` and `PATCH /notifications/read-all`.
- The navbar bell currently shows 3 sample notifications. Nothing in the backend creates notification rows yet.

### 8.13 Reports (`/reports`) — Static

- Area chart (monthly revenue) and bar chart from Recharts using sample monthly data, plus an export button.
- `GET /dashboard/revenue-chart` already returns real revenue per month for the last 6 months and can replace the sample data.

### 8.14 Dashboard API (backend, not yet used by UI)

- `GET /dashboard/stats` — active patients, available doctors, today's appointments, today's pending appointments, total and occupied rooms, bed occupancy %, revenue this month, pending lab orders ("critical alerts").
- `GET /dashboard/recent-appointments` — last 10.
- `GET /dashboard/revenue-chart` — last 6 months of payments.
- `GET /dashboard/department-stats` — departments with doctor counts.

### 8.15 Settings (`/settings`) — Static

Tabs: Profile, Security (change password), Notifications (toggles for new appointment, lab results, billing, emergency, low stock, system updates), Appearance, Localization, Roles & Access, Integrations, Help & Support. Forms are not connected to the API.

### 8.16 Navbar and global UI

- Breadcrumb, global search opened with **Ctrl/⌘ + K** (Esc closes).
- Notification bell with unread count.
- Profile menu: My Profile, Settings, Activity Log, Sign out.
- Quick actions: Add New Patient, Schedule Appointment, Create Bill, View Reports.
- Collapsible sidebar (72 px collapsed), grouped into Overview, Clinical, Operations, Analytics.

---

## 9. Real-time layer (Socket.IO)

The Socket.IO server shares the API port and the same CORS origin.

### Rooms a client can join

| Client emits | Joins room | Purpose |
|--------------|-----------|---------|
| `join:user` (userId) | `user:<id>` | Personal notifications |
| `join:department` (deptId) | `department:<id>` | Department broadcasts |
| `join:role` (role) | `role:<ROLE>` | Role broadcasts (e.g. all doctors) |
| `chat:join` (conversationId) | `chat:<id>` | Live chat thread |
| `chat:leave` (conversationId) | leaves `chat:<id>` | — |

### Events the server emits

| Event | Room | Trigger |
|-------|------|---------|
| `appointment:new` | `role:DOCTOR` | Appointment created |
| `chat:message` | `chat:<id>` | Message sent |
| `chat:typing` | `chat:<id>` (except sender) | Client typing |

Helpers in `lib/socket.ts`: `emitToUser`, `emitToRole`, `broadcast`.

The frontend has `socket.io-client` installed but does not connect yet; chat reloads data over REST after sending.

---

## 10. Redis: caching, analytics, rate limiting

Redis is optional. The client connects lazily with no retry, and every helper catches errors, so the API runs without Redis. All keys use the prefix `hospital_os:`.

### Analytics (`lib/analytics.ts`)

| Feature | Redis structure | Retention |
|---------|-----------------|-----------|
| Active users | Sorted set `analytics:active_users` (score = last seen) | Users idle > 30 min removed |
| API call counts | `analytics:api:<date>:<method>:<path>` counters | 7 days |
| Daily business metrics | Hash `analytics:metrics:<date>` | 30 days |
| Recent events feed | List `analytics:events:recent` (max 100) | 1 hour |
| Failed logins | `security:failed_login:<id>`; lock at 5 | 15 min |

`/health` reports the active user count and uses it to guess Redis status.

### Cache (`lib/cache.ts`)

`CacheService` provides get/set/delete/pattern-invalidate plus ready-made helpers:

| Data | Key | TTL |
|------|-----|-----|
| Patient list page | `patients:page:<n>` | 5 min |
| Doctor schedule | `doctor:<id>:schedule` | 30 min |
| Appointment list | `appointments:<filters>` | 5 min |
| Dashboard stats | `dashboard:stats` | 1 min |
| Medicine list | `pharmacy:medicines` | 10 min |

These helpers exist but routes do not call them yet.

### Rate limiting

- `express-rate-limit` (in memory): 100 req / 15 min on `/api/`, 10 req / 15 min on `/api/v1/auth`.
- Redis limiter (`rate-limit.middleware.ts`): 100 req / 15 min per user or IP on `/api/v1/`, with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` headers and `retryAfter` on 429. Fails open if Redis is down.
- Also available but unused: `strictRateLimitMiddleware` (5 / 15 min) and `endpointRateLimitMiddleware` (per endpoint, 5 min window).

---

## 11. Data model

Active schema: `backend/prisma/schema.prisma` (SQLite). SQLite has no enums or arrays, so enum-like fields are strings and lists are JSON strings. `schema.postgres.prisma` has the same models with real enums for production.

```mermaid
erDiagram
    User ||--o| UserProfile : has
    User ||--o| Doctor : "is a"
    User ||--o| StaffProfile : "is staff"
    User ||--o| Patient : "may be"
    User ||--o{ Notification : receives
    User ||--o{ AuditLog : creates
    User ||--o{ ChatMessage : sends
    User ||--o{ ConversationParticipant : joins

    Department ||--o{ Doctor : employs
    Department ||--o{ Room : owns
    Doctor ||--o{ DoctorSchedule : works
    Doctor ||--o{ Appointment : attends
    Doctor ||--o{ Prescription : writes

    Patient ||--o{ Appointment : books
    Patient ||--o{ Admission : "admitted via"
    Patient ||--o{ Bill : owes
    Patient ||--o{ Prescription : gets
    Patient ||--o{ LabTest : takes
    Patient ||--o{ Vital : has

    Room ||--o{ Admission : hosts
    Room ||--o{ Appointment : "used for"
    Appointment ||--o{ Prescription : produces
    Appointment ||--o{ LabTest : orders

    Bill ||--o{ BillItem : contains
    Bill ||--o{ Payment : "paid by"
    Prescription ||--o{ PrescriptionItem : lists
    Medicine ||--o{ PrescriptionItem : "used in"

    Conversation ||--o{ ConversationParticipant : has
    Conversation ||--o{ ChatMessage : contains
```

### Models

| Group | Model | Key fields |
|-------|-------|-----------|
| Identity | **User** | email (unique), password hash, role, isActive, isEmailVerified, lastLoginAt, refreshToken |
| | **UserProfile** | firstName, lastName, phone, avatar, address, city, state, country (India), pincode |
| | **StaffProfile** | employeeId, designation, department, monthly/annual salary, bank account/name, IFSC, joiningDate, shiftType, emergencyContact |
| Clinical org | **Department** | name, code (unique), description, headId |
| | **Doctor** | employeeId, specialization, qualification, experience (years), licenseNumber, consultationFee, isAvailable, bio |
| | **DoctorSchedule** | dayOfWeek (0 = Sunday), startTime/endTime ("09:00"), slotDuration (30 min) |
| Patients | **Patient** | patientId, name, DOB, gender, bloodGroup, contact, emergency contact, allergies (JSON), chronicConditions (JSON), insurance |
| | **Vital** | temperature, BP systolic/diastolic, heart rate, respiratory rate, SpO₂, weight, height, BMI |
| Scheduling | **Appointment** | appointmentId, type, status, scheduledAt, duration, symptoms, diagnosis, followUpDate, roomId, cancelReason |
| Inpatient | **Room** | roomNumber, type, status, floor, wing, capacity, dailyRate, features (JSON) |
| | **Admission** | admissionId, status, admittedAt, dischargedAt, reason, diagnosis, treatmentPlan, dischargeNotes |
| Finance | **Bill** | billId, status, totalAmount, paidAmount, discount, tax, dueDate |
| | **BillItem** | description, quantity, unitPrice, total, category |
| | **Payment** | amount, method, transactionId, paidAt |
| Pharmacy | **Medicine** | name, genericName, category, manufacturer, unit, stock, reorderLevel, purchase/selling price, expiry, batch, requiresPrescription |
| | **Prescription** | prescriptionId, status, diagnosis, validUntil |
| | **PrescriptionItem** | dosage, frequency, duration, instructions, quantity |
| Lab | **LabTest** | testId, testName, testCode, status, results, normalRange, unit, remarks, collectedAt, completedAt, reportUrl, price |
| System | **Notification** | type, title, message, isRead, actionUrl, metadata |
| | **AuditLog** | action, entity, entityId, old/new values, IP, user agent |
| Chat | **Conversation** | type (DIRECT/GROUP/SUPPORT), title, lastMessage, lastMessageAt |
| | **ConversationParticipant** | joinedAt, lastReadAt; unique (conversation, user) |
| | **ChatMessage** | content, messageType, fileUrl, isRead |

### Status values

| Field | Values |
|-------|--------|
| Appointment status | SCHEDULED, CONFIRMED, IN_PROGRESS, COMPLETED, CANCELLED, NO_SHOW |
| Room status | AVAILABLE, OCCUPIED, MAINTENANCE, RESERVED, OUT_OF_SERVICE |
| Admission status | ADMITTED, DISCHARGED, TRANSFERRED |
| Bill status | PENDING, PARTIAL (Postgres) / PARTIALLY_PAID (API), PAID, OVERDUE, CANCELLED |
| Lab status | ORDERED, SAMPLE_COLLECTED, PROCESSING, COMPLETED, CANCELLED |
| Prescription status | ACTIVE, COMPLETED, EXPIRED, CANCELLED |

Prescriptions, vitals, doctor schedules and audit logs exist in the schema but have no create endpoints yet.

### Switching to PostgreSQL

`schema.postgres.prisma` is behind the SQLite schema: it has no `StaffProfile`, `Conversation`, `ConversationParticipant` or `ChatMessage` models. To switch:

1. Copy the missing models (StaffProfile, Conversation, ConversationParticipant, ChatMessage) into the Postgres schema.
2. Replace `schema.prisma` with it, or run Prisma with `--schema prisma/schema.postgres.prisma`.
3. Set `DATABASE_URL` to the Postgres connection string.
4. Run `npm run db:generate`, then `npm run db:push`, then `npm run db:seed`.
5. Remove the `JSON.parse`/`JSON.stringify` handling for fields that become native arrays/JSON.

---

## 12. API reference

Base URL: `/api/v1`. All routes except login and register need authentication.

| Method | Path | Roles | Purpose |
|--------|------|-------|---------|
| GET | `/health` (no prefix) | public | Health, version, active users |
| POST | `/auth/login` | public | Login, returns JWT |
| POST | `/auth/register` | public | Create user |
| GET | `/auth/me` | any | Current user |
| POST | `/auth/logout` | any | Logout |
| GET | `/patients?page&limit&search` | any | List patients |
| GET | `/patients/:id` | any | Patient detail |
| POST | `/patients` | ADMIN, RECEPTIONIST, DOCTOR, NURSE | Create patient |
| PATCH | `/patients/:id` | ADMIN, RECEPTIONIST, DOCTOR, NURSE | Update patient |
| DELETE | `/patients/:id` | ADMIN | Soft delete |
| GET | `/appointments?page&limit&status&doctorId&date` | any (doctor = own) | List |
| POST | `/appointments` | ADMIN, RECEPTIONIST, DOCTOR | Book |
| PATCH | `/appointments/:id/status` | any | Change status |
| DELETE | `/appointments/:id` | ADMIN, RECEPTIONIST | Cancel |
| GET | `/doctors?search&departmentId` | any | List doctors |
| GET | `/doctors/departments/list` | any | Departments |
| GET | `/doctors/:id` | any | Doctor detail |
| POST | `/doctors` | ADMIN | Add doctor |
| GET | `/billing?page&limit&status` | any | List bills |
| POST | `/billing` | ADMIN, RECEPTIONIST | Create bill |
| POST | `/billing/:id/payment` | ADMIN, RECEPTIONIST | Record payment |
| GET | `/pharmacy/medicines?search&lowStock` | any | Inventory |
| GET | `/pharmacy/low-stock` | any | Stock ≤ 50 |
| POST | `/pharmacy/medicines` | any | Add medicine |
| PATCH | `/pharmacy/medicines/:id/stock` | any | Add/subtract stock |
| GET | `/lab` | any | List tests |
| POST | `/lab` | any | Order test |
| PATCH | `/lab/:id/results` | any | Enter results |
| GET | `/rooms` | any | Rooms + current patient |
| POST | `/rooms` | ADMIN, RECEPTIONIST | Create room |
| PATCH | `/rooms/:id` | ADMIN, RECEPTIONIST | Update room |
| POST | `/rooms/:id/assign` | ADMIN, RECEPTIONIST, DOCTOR | Admit patient |
| POST | `/rooms/:id/discharge` | ADMIN, DOCTOR | Discharge |
| GET | `/notifications` | any | My notifications |
| PATCH | `/notifications/read-all` | any | Mark all read |
| PATCH | `/notifications/:id/read` | any | Mark one read |
| GET | `/dashboard/stats` | ADMIN, RECEPTIONIST, DOCTOR | KPIs |
| GET | `/dashboard/recent-appointments` | any | Last 10 |
| GET | `/dashboard/revenue-chart` | ADMIN, RECEPTIONIST | 6-month revenue |
| GET | `/dashboard/department-stats` | any | Departments |
| GET | `/chat/users?search` | any | Chat contacts |
| GET | `/chat/conversations` | any | My conversations |
| POST | `/chat/conversations` | any | Start / reuse chat |
| GET | `/chat/conversations/:id/messages?limit` | participant | Messages |
| POST | `/chat/conversations/:id/messages` | participant | Send |
| PATCH | `/chat/conversations/:id/read` | participant | Mark read |
| GET | `/staff?search&role&department&page&limit` | any | List staff |
| GET | `/staff/:id` | any | Staff detail |
| POST | `/staff` | ADMIN | Create staff |
| PATCH | `/staff/:id/role` | ADMIN | Change role |
| PATCH | `/staff/:id/salary` | ADMIN | Change salary |
| PATCH | `/staff/:id` | ADMIN | Update details |
| DELETE | `/staff/:id` | ADMIN | Deactivate |

Example login:

```bash
curl -X POST http://localhost:5000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@hospital.com","password":"Admin@123456"}'
```

---

## 13. Frontend structure

### Routing (App Router)

| URL | File | Group |
|-----|------|-------|
| `/` | `app/page.tsx` | redirect to `/login` |
| `/login` | `app/(auth)/login/page.tsx` | auth layout |
| `/dashboard` | `app/(dashboard)/dashboard/page.tsx` | dashboard layout |
| `/patients`, `/patients/new` | `app/(dashboard)/patients/…` | 〃 |
| `/appointments`, `/appointments/new` | `app/(dashboard)/appointments/…` | 〃 |
| `/doctors` | `app/(dashboard)/doctors/page.tsx` | 〃 |
| `/rooms` | `app/(dashboard)/rooms/page.tsx` | 〃 |
| `/billing` | `app/(dashboard)/billing/page.tsx` | 〃 |
| `/pharmacy` | `app/(dashboard)/pharmacy/page.tsx` | 〃 |
| `/lab` | `app/(dashboard)/lab/page.tsx` | 〃 |
| `/chat` | `app/(dashboard)/chat/page.tsx` | 〃 |
| `/reports` | `app/(dashboard)/reports/page.tsx` | 〃 |
| `/settings` | `app/(dashboard)/settings/page.tsx` | 〃 |

The `(dashboard)` layout renders the Sidebar and Navbar around every page.

### API client (`src/lib/api.ts`)

- `apiFetch()` adds `Content-Type`, `credentials: "include"` and `Authorization: Bearer <localStorage.accessToken>`, then throws on non-2xx.
- Grouped clients: `authApi`, `dashboardApi`, `patientApi`, `appointmentApi`, `doctorApi`, `billingApi`, `pharmacyApi`, `labApi`, `notificationApi`, `roomApi`, `staffApi`.
- Base URL from `NEXT_PUBLIC_API_URL` (default `http://localhost:5000/api/v1`).

### State (`src/lib/store.ts`)

Zustand store persisted to `localStorage` key `hospital-os-store`: user, access token, sidebar collapsed flag, unread notification count, and a `logout()` that clears storage and redirects to `/login`. Pages currently read the token directly from `localStorage` rather than from this store.

### Hosting

`frontend/.firebase/` and `frontend/functions/` show the frontend was set up for Firebase Hosting. The Functions folder is the empty default template. `next.config.ts` allows images from Cloudinary, Unsplash and ui-avatars.

---

## 14. Design system

- Look: "Linear + Stripe Dashboard" — calm, enterprise SaaS.
- 95% solid surfaces, 5% subtle glass (navbar, dropdowns, modals).
- Colours: Medical Blue `#2563EB`, Healthcare Teal `#0D9488`; status colours green `#16A34A`, amber `#D97706`, red `#DC2626`, violet `#7C3AED`.
- Logo: blue-to-teal gradient tile with an activity (pulse) icon.
- Fonts: Inter (body), Manrope (headings).
- Corner radius 12–18 px.
- Tokens are CSS variables in `globals.css` (`--primary`, `--text-primary`, `--surface-1`, `--sidebar-width`, `--navbar-height`, …).

---

## 15. Setup and running locally

### Prerequisites

- Node.js 18+ (npm 9+)
- Optional: Redis on `localhost:6379`
- Optional: PostgreSQL 15+ (only if you switch from SQLite)

### Backend

```bash
cd backend
cp .env.example .env        # then edit secrets
npm install
npm run db:generate         # Prisma client
npm run db:push             # create tables in dev.db
npm run db:seed             # demo data
npm run dev                 # http://localhost:5000
```

Other scripts: `npm run build` (tsc → `dist/`), `npm start` (run build), `npm run db:migrate`, `npm run db:studio` (Prisma Studio GUI).

Smoke test: `npx tsx src/test-api.ts` starts the app on port 5009 and calls health, login and other endpoints. `node check-users.js` lists users and checks the admin password.

### Frontend

```bash
cd frontend
npm install
npm run dev                 # http://localhost:3000
```

Create `frontend/.env.local` if the API is not on `localhost:5000`:

```
NEXT_PUBLIC_API_URL=http://localhost:5000/api/v1
NEXT_PUBLIC_SOCKET_URL=http://localhost:5000
```

Note: the login page calls `http://localhost:5000/api/v1/auth/login` directly, so change it too when the API moves.

---

## 16. Configuration (environment variables)

Backend (`backend/.env`):

| Variable | Default | Purpose |
|----------|---------|---------|
| `DATABASE_PROVIDER` | `postgresql` | Informational; the schema file decides |
| `DATABASE_URL` | Postgres URL | Used by the Postgres schema |
| `SQLITE_DATABASE_URL` | `file:./dev.db` | Informational; SQLite path is hard-coded in schema |
| `PORT` | `5000` | API port |
| `NODE_ENV` | `development` | Logging, error stacks, Redis auto-connect |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | — / `7d` | Access token |
| `JWT_REFRESH_SECRET` / `JWT_REFRESH_EXPIRES_IN` | — / `30d` | Refresh token |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed web origin (API + sockets) |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_PREFIX`, `REDIS_URL` | localhost:6379, db 0, `hospital_os:` | Redis |
| `SESSION_SECRET`, `SESSION_MAX_AGE`, `SESSION_NAME` | —, 7 days, `hospital_os_session` | Sessions |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | — | Reserved for file uploads (not used yet) |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | 900000, 100 | Global API limit |

---

## 17. Seed data and demo logins

`npm run db:seed` is idempotent (upserts) and creates:

- **7 departments:** Cardiology, Orthopedics, Pediatrics, Neurology, Gynecology, Dermatology, Emergency.
- **1 admin** and **4 doctors** (Anita Mehta – Cardiology, Suresh Patel – Orthopedics, Rekha Gupta – Pediatrics, Vijay Sharma – Neurology).
- **Rooms:** ICU-001/002, PVT-101/102, GEN-201/202 (4 beds each), ER-001, OT-001, MAT-301.
- **5 patients:** HOS-2024-0001 … 0005.
- **6 medicines:** Amoxicillin, Metformin, Paracetamol, Atorvastatin, Omeprazole, Azithromycin (some below reorder level, to demo alerts).

| Role | Email | Password |
|------|-------|----------|
| Admin | `admin@hospital.com` | `Admin@123456` |
| Doctor | `anita.mehta@hospital.com` | `Doctor@123456` |

All seeded doctors use `Doctor@123456`.

---

## 18. Implementation status

| Module | Backend API | Frontend page |
|--------|:-----------:|:-------------:|
| Login / auth | ✅ | ✅ live |
| Patients list + register | ✅ | ✅ live (sample fallback) |
| Patient detail / edit | ✅ | ❌ no page |
| Appointment booking | ✅ | ✅ live |
| Appointment list / calendar | ✅ | ⚠️ static |
| Doctors | ✅ | ⚠️ static |
| Rooms & beds, admit, discharge | ✅ | ✅ live |
| Billing | ✅ | ⚠️ static |
| Pharmacy | ✅ | ⚠️ static |
| Laboratory | ✅ | ⚠️ static |
| Chat | ✅ | ✅ live (token bug) |
| Staff management | ✅ | ❌ no page |
| Staff attendance dashboard | ❌ no attendance model | ⚠️ static |
| Clinical KPI dashboard | ✅ | ❌ not used |
| Notifications | ✅ read only | ⚠️ static bell |
| Reports | ✅ revenue chart | ⚠️ static |
| Settings | ❌ | ⚠️ static |
| Prescriptions | ❌ schema only | ❌ |
| Vitals | ❌ schema only | ❌ |
| Doctor schedules / slots | ❌ schema only | ❌ |
| Audit log | ❌ schema only | ❌ |
| File uploads (Cloudinary) | ❌ env only | ❌ |
| Socket.IO client | server ✅ | ❌ not connected |
| Redis cache | helpers ✅, unused | — |

---

## 19. Known issues and risks

### Security

- **`backend/.env` and `backend/prisma/dev.db` are committed to git.** Anyone with repo access sees the secrets and database. Remove them from tracking, add them to `.gitignore`, and rotate `JWT_SECRET`, `JWT_REFRESH_SECRET` and `SESSION_SECRET`.
- **Open registration with role choice.** `POST /auth/register` is public and accepts `role: "ADMIN"`. Anyone can create an admin account. Restrict it to admins or remove the role field.
- **No role checks on pharmacy and lab writes.** Any signed-in user can add medicines, change stock, order tests or enter results.
- **Mass assignment.** `PATCH /patients/:id`, `PATCH /rooms/:id`, `POST /lab` and `POST /pharmacy/medicines` pass `req.body` straight to Prisma without a schema.
- **Fixed default doctor password** (`Doctor@123456`), returned in the API message. Force a reset on first login.
- **Tokens in `localStorage`** are readable by any injected script. The HTTP-only cookie alone would be safer.
- **Session cookie `secure: false`** and an in-memory session store; set `secure` behind HTTPS and enable the Redis store in production.
- **Login lockout helpers are not wired** into the login route.
- **Refresh token is stored but no refresh endpoint exists**, so access tokens are long-lived (7 days).

### Bugs

- **Chat auth:** the chat page reads `localStorage.getItem("token")`, but login saves `accessToken`. Chat requests are sent with an empty Bearer token and fail with 401.
- **Bill status mismatch:** the API writes `PARTIALLY_PAID`; the Postgres enum has `PARTIAL`. Payments will fail after switching to Postgres.
- **Appointment type mismatch:** the API accepts SPECIALIST, PROCEDURE, LAB_TEST, RADIOLOGY; the Postgres enum has SURGERY and DIAGNOSTIC instead.
- **ID race condition:** IDs come from `count() + 1`. Two simultaneous creates can produce the same ID and one will fail on the unique constraint. Soft deletes do not affect this, but hard deletes would cause reuse.
- **Bill totals ignore discount and tax** when deciding `PAID`.
- **Room assignment** does not check that the room is free or has capacity, and the admission + room update are not in one transaction.
- **Pharmacy stock update** is read-then-write; concurrent updates can lose changes. Use Prisma `increment`/`decrement`.
- **`staff.routes.ts` creates its own `PrismaClient`** instead of the shared singleton.
- **Two rate limiters** run on every API request (in-memory and Redis).
- **Broken links:** `/help`, `/profile`, `/activity`, `/billing/new` have no pages.
- **Login page hard-codes** `http://localhost:5000` instead of using `NEXT_PUBLIC_API_URL`.
- **`functions/` at repo root** is an out-of-date copy of the backend routes (no chat or staff routes, no package.json). It is not used and can confuse contributors.
- **README says PostgreSQL**, but the active schema is SQLite.

---

## 20. Suggested roadmap

**Phase 1 — Secure and fix (do first)**

1. Untrack `.env` and `dev.db`; rotate secrets.
2. Lock down `/auth/register`; add role checks to pharmacy and lab; add Zod schemas to every write.
3. Fix the chat token key; connect `socket.io-client` for live chat and appointment alerts.
4. Replace `count()+1` IDs with a DB sequence or a counter table updated in a transaction.

**Phase 2 — Connect the UI**

5. Wire appointments list, doctors, billing, pharmacy, lab and reports to the existing APIs.
6. Add a clinical KPI dashboard from `/dashboard/stats`.
7. Build staff management and patient detail pages.
8. Create notifications from server events (new appointment, lab ready, low stock) and show them in the bell.

**Phase 3 — Complete the clinical workflow**

9. Prescriptions (with automatic stock deduction), vitals entry, doctor schedules with slot booking and clash checks.
10. Real attendance tracking (check-in/out model) to back the staff dashboard.
11. Audit logging middleware on all writes.
12. File uploads to Cloudinary for lab reports and chat attachments.

**Phase 4 — Production**

13. Move to PostgreSQL; turn on the Redis session store and route caching.
14. Refresh-token endpoint with short-lived access tokens; HTTPS-only cookies.
15. Automated tests (API + UI), CI pipeline, and deployment config.
