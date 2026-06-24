# Backend — Context & Architecture

> Read this first when continuing backend work. Pairs with root `PROGRESS.md`.

## Stack (per WRD §16)
- **Node.js + Express.js** (ESM — `"type": "module"`)
- **MySQL** via `mysql2/promise` — **raw SQL, NO ORM** (no Prisma)
- **JWT + OTP** auth (`jsonwebtoken`, `bcryptjs`)
- Validation light-touch in routes (zod installed for later use)

## How to run
```bash
cd backend
npm install
cp .env.example .env      # fill DB creds + JWT_SECRET
npm run migrate           # creates DB + tables from src/db/schema.sql
npm run seed              # reference data + demo accounts
npm run dev               # node --watch, http://localhost:4000
```
⚠️ Needs a running **MySQL** server. None is installed in the dev sandbox yet —
server boots anyway and warns; it just can't serve data until DB is up.

**Demo accounts** (password `password123`): super@ibiea.com, ops@ibiea.com,
finance@ibiea.com, exhibitor@ibiea.com, sponsor@ibiea.com

## Structure
```
src/
├── server.js              # entry — listen + DB ping
├── app.js                 # express app, route mounting, middleware
├── config/env.js          # env loader + validation
├── db/
│   ├── pool.js            # mysql2 pool + query()/queryOne() helpers
│   ├── schema.sql         # full normalized schema (source of truth)
│   ├── migrate.js         # creates DB + runs schema.sql
│   └── seed.js            # segments, packages, tiers, categories, stalls, users
├── middleware/index.js    # requireAuth, requireRole, requireAdmin, asyncH, errorHandler
├── utils/auth.js          # JWT sign/verify, bcrypt, OTP gen
├── services/
│   ├── notifications.js   # Email + WhatsApp stubs (Phase 5 wiring point)
│   └── payments.js        # Cashfree + bank transfer stubs (Phase 5)
└── routes/
    ├── auth.js            # /api/auth — login (→OTP) → verify-otp (→JWT), me
    ├── public.js          # /api/public — theme, segments, packages, tiers, categories, stalls, exhibitors, awardees
    ├── registrations.js   # /api/registrations — create (QR code), lookup by code
    ├── enquiries.js       # /api/enquiries — all quote/proposal/callback (NO pricing)
    ├── awards.js          # /api/awards/nominations — submit
    ├── exhibitor.js       # /api/exhibitor — stall soft-hold, leads, projects (auth)
    └── admin.js           # /api/admin — role-gated mgmt (overview, regs, exhibitors, sponsors, awards, finance, cms, users)
```

## Auth flow (JWT + OTP, WRD §16.4)
1. `POST /api/auth/login {email,password}` → validates, stores OTP, returns `{requiresOtp:true, devOtp}` (devOtp only in dev).
2. `POST /api/auth/verify-otp {email,code}` → returns `{token, user}`.
3. Send `Authorization: Bearer <token>` on protected routes.
- OTP delivery (email/SMS/WhatsApp) is stubbed — wire in Phase 5.

## Role-based access (WRD §14.7 — enforced at API level, §17.2)
Roles: `super_admin | ops_admin | finance_admin` (+ exhibitor, sponsor, jury, visitor, delegate).
- `requireRole(...)` middleware on admin sub-routes.
- e.g. Awards routes = ops/super only (finance NO access); Finance = finance/super full, ops view-only; Users = super only.

## Key model notes
- **No pricing columns exposed publicly** — `exhibitor_packages.internal_price_note` is internal; `/api/public/packages` omits it.
- **Soft-hold**: `stalls.hold_until` (15 min) set by `POST /api/exhibitor/stalls/:id/hold`.
- **Bank transfer** payments → `status='pending_verification'`; Finance approves via `POST /api/admin/payments/:ref/verify` which confirms exhibitor + locks stall.
- **QR ticket** = `registrations.reg_code` (e.g. `IBIEA-AB12CD`); lead scanner looks up by it.
- **Theme layer** in `site_settings` key `theme` (JSON) — editable via `PUT /api/admin/cms/theme`.

## Phase 5 wiring points (search these)
- `services/notifications.js` — `// TODO Phase 5` email + WhatsApp
- `services/payments.js` — `// TODO Phase 5` Cashfree order + webhook signature
- Frontend forms still simulate success — point them at these endpoints.

## NOT done yet
- Frontend ↔ backend wiring (forms still local-only)
- Real Cashfree / WhatsApp / Email / SMS-OTP providers
- File upload storage (logos, attachments) — currently JSON URL fields
- Multi-currency conversion, i18n content
