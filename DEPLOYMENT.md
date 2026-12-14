# NOVA PETZLIFE — Production & Render Deployment Guide

## 1. Architecture Overview

The **NOVA PETZLIFE** platform runs on a **Next.js `16.5.1` App Router API**, **Angular `17.3` static frontends**, and **MySQL `8.x`**:

```text
INTERNET / USERS (HTTPS)
   ├── Customer Storefront (Angular 17 static bundle)
   ├── Admin Control Portal (Angular 17 static bundle)
   └── REST API /api/v1/*  ──▶  Next.js 16 Standalone Server (Node 22, Port 8080)
                                      │
                       ┌──────────────┴──────────────┐
                       ▼                             ▼
               MySQL 8.x Database          Upstash / Redis REST
          (mysql2/promise connection)     (Distributed Rate Limits)
```

---

## 2. Backend Deployment (Render Docker / Node 22 Standalone)

`nextjs-backend/Dockerfile` builds a minimal multi-stage Node 22 Alpine image:
- Build command: `npm ci || npm install --no-audit --no-fund` then `npm run build` (`output: "standalone"`).
- Runtime command: `node server.js` on `PORT=8080`.
- Media uploads directory: `/app/uploads/products` (configurable via `MEDIA_UPLOAD_DIR`; mount a persistent disk or set `PUBLIC_API_URL`).

---

## 3. Database Initialization (MySQL 8.x)

`nextjs-backend` does **not** execute Flyway migrations on startup. Initialize a new database explicitly:

```bash
mysql -u root -p < db/create_database_and_user.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V1__initial_schema.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V2__seed_baseline_data.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V3__google_reviews_and_media.sql
```

*(Note: `V5__feature_enhancements.sql` uses MariaDB `ADD COLUMN IF NOT EXISTS` syntax; apply MySQL `8.0`-compatible statements separately if upgrading a MySQL `8.0` instance.)*

---

## 4. Angular Frontend & Admin Builds

```bash
# Customer Storefront
cd frontend && npm ci && npm run build
# Output: frontend/dist/frontend

# Admin Control Portal
cd admin && npm ci && npm run build
# Output: admin/dist/admin
```

See [admin/nginx.conf](file:///d:/Projects_StandAlone/Nova%20Petzlife/admin/nginx.conf) for static SPA routing and `/api/` reverse-proxy headers (`X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`).

---

## 5. Required Production Environment Variables

Configure these in Render / your production host (never commit `.env` files):

- **Database:** `DATABASE_URL` (or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`, `DB_SSL=true`)
- **Auth & Cookies:** `NODE_ENV=production`, `JWT_SECRET` (32+ chars), `COOKIE_SAME_SITE`, `TRUST_PROXY_HEADERS=true`, `CORS_ALLOWED_ORIGINS`
- **Payments:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- **Rate Limiting:** `REDIS_REST_URL`, `REDIS_REST_TOKEN`
- **Email OTP:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (or `RESEND_API_KEY`), `EMAIL_FROM`
- **URLs & Media:** `PUBLIC_API_URL`, `ALLOWED_HOSTS`, `MEDIA_UPLOAD_DIR`
- **Store, Invoice & Delivery:** `STORE_GSTIN` (optional; when set, PDF downloads render `"TAX INVOICE"` instead of `"ORDER RECEIPT"` and populate invoice `storeGstin` in `invoice/route.ts`), `STORE_PHONE` (optional store contact phone on invoices, defaults to `+91 98765 43200`), `DELIVERY_PREP_BUFFER_MINUTES` (delivery slot lead-time buffer in `lib/delivery.ts`, defaults to `120`)
