# Hospital OS V2 — Enterprise Healthcare Platform

A production-quality hospital operating system built with **Next.js 14**, **TypeScript**, **Tailwind CSS**, **Express**, **Prisma**, and **PostgreSQL**.

> Designed with the elegance of Linear + Stripe Dashboard, tailored for healthcare professionals.

---

## 📁 Project Structure

```
HOSPITAL OS V2/
├── frontend/          # Next.js 14 App Router (TypeScript + Tailwind)
└── backend/           # Node.js + Express + Prisma API
```

---

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- PostgreSQL 15+
- npm 9+

---

### Backend Setup

```bash
cd backend
cp .env.example .env
# Edit .env with your PostgreSQL credentials
npm install
npm run db:generate
npm run db:push
npm run db:seed      # Seeds demo data + users
npm run dev          # Starts on http://localhost:5000
```

### Frontend Setup

```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run dev          # Starts on http://localhost:3000
```

---

## 🔐 Demo Login

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@hospital.com | Admin@123456 |
| Doctor | anita.mehta@hospital.com | Doctor@123456 |

---

## 🏥 Modules

| Module | Description |
|--------|-------------|
| Dashboard | Staff workforce roster, active shift coverage, attendance alerts, live check-in/out & task assignments |
| Patients | Registration, medical history, vitals |
| Appointments | Scheduling, calendar view, status tracking |
| Doctors | Staff profiles, schedules, departments |
| Rooms & Beds | Occupancy tracking, bed management |
| Billing | Invoice creation, payments, overdue tracking |
| Pharmacy | Medicine inventory, prescriptions, low-stock alerts |
| Laboratory | Test orders, sample tracking, results |
| Reports | Analytics charts, monthly summaries |
| Settings | Profile, security, notifications, appearance |

---

## 🛠 Tech Stack

**Frontend**
- Next.js 14 (App Router) + TypeScript
- Tailwind CSS v4
- Radix UI primitives
- Recharts (analytics)
- Framer Motion
- Zustand (state)
- React Hook Form + Zod
- TanStack Table
- Socket.IO client

**Backend**
- Node.js + Express + TypeScript
- Prisma ORM + PostgreSQL
- JWT Authentication + RBAC
- Socket.IO (real-time)
- Zod validation
- Helmet, CORS, Rate Limiting

---

## 🎨 Design Philosophy

- 95% solid components, 5% subtle glass (navbar, dropdowns, modals)
- Medical Blue (`#2563EB`) + Healthcare Teal (`#0D9488`) palette
- Inter + Manrope typography
- 12–18px border radius throughout
- Enterprise SaaS aesthetic — calm, trustworthy, professional

---

*Built for leading hospitals. Not consumers.*
