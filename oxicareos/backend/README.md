# Hospital OS V2 — Backend

Enterprise Node.js + Express + Prisma backend for Hospital OS V2.

## Tech Stack
- **Runtime**: Node.js + TypeScript
- **Framework**: Express.js
- **ORM**: Prisma
- **Database**: PostgreSQL
- **Auth**: JWT (access + refresh tokens)
- **Real-time**: Socket.IO
- **Validation**: Zod

## Quick Start

### 1. Copy env file
```bash
cp .env.example .env
```

### 2. Edit `.env` with your PostgreSQL connection string
```
DATABASE_URL="postgresql://postgres:password@localhost:5432/hospital_os_v2"
JWT_SECRET="your-secret-here"
JWT_REFRESH_SECRET="your-refresh-secret-here"
```

### 3. Install dependencies
```bash
npm install
```

### 4. Generate Prisma client
```bash
npm run db:generate
```

### 5. Push schema to database
```bash
npm run db:push
```

### 6. Seed demo data
```bash
npm run db:seed
```

### 7. Start development server
```bash
npm run dev
```

Server runs at: `http://localhost:5000`

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/auth/login` | User login |
| POST | `/api/v1/auth/register` | User registration |
| GET  | `/api/v1/auth/me` | Get current user |
| GET  | `/api/v1/patients` | List patients (paginated) |
| POST | `/api/v1/patients` | Create patient |
| GET  | `/api/v1/appointments` | List appointments |
| POST | `/api/v1/appointments` | Create appointment |
| GET  | `/api/v1/doctors` | List doctors |
| GET  | `/api/v1/billing` | List bills |
| POST | `/api/v1/billing` | Create bill |
| POST | `/api/v1/billing/:id/payment` | Record payment |
| GET  | `/api/v1/pharmacy/medicines` | List medicines |
| GET  | `/api/v1/pharmacy/low-stock` | Low stock alert |
| GET  | `/api/v1/lab` | List lab tests |
| GET  | `/api/v1/rooms` | List rooms |
| GET  | `/api/v1/dashboard/stats` | Dashboard KPIs |
| GET  | `/api/v1/notifications` | User notifications |
| GET  | `/health` | Health check |

## Demo Credentials (after seeding)
- **Admin**: admin@hospital.com / Admin@123456
- **Doctor**: anita.mehta@hospital.com / Doctor@123456

## Folder Structure
```
backend/
├── prisma/
│   ├── schema.prisma   # Database schema
│   └── seed.ts         # Demo data seed
├── src/
│   ├── server.ts       # Express app entry
│   ├── lib/
│   │   ├── prisma.ts   # Prisma singleton
│   │   └── socket.ts   # Socket.IO setup
│   ├── middleware/
│   │   ├── auth.middleware.ts   # JWT + RBAC
│   │   └── error.middleware.ts  # Global error handler
│   └── routes/         # All API route files
├── .env.example
├── package.json
└── tsconfig.json
```
