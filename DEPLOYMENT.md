# NOVA PETZLIFE — Staging & Production Render Deployment Guide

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

## 2. Database Migration Deployment Preparation (V1–V20)

`nextjs-backend` does **not** run database migrations automatically on container startup (`CMD ["node", "server.js"]`). Always take a full MySQL backup (`mysqldump`) before applying migrations to staging or production.

### 2.1 Fresh Database Sequence (Staging or New MySQL 8.x Instance)
1. Create database and least-privilege application user (see `db/create_database_and_user.sql`).
2. Apply baseline migrations `db/migrations/V1__initial_schema.sql` through `V17__catalog_import_staging_and_traceability.sql` in strict numerical order (`V1` → `V17`).
   - **MySQL 8.0 compatibility note**: `db/migrations/V5__feature_enhancements.sql` uses MariaDB `ADD COLUMN IF NOT EXISTS` syntax on 4 `ALTER TABLE` statements (`delivery_slots.available_days`, `orders.cancellation_reason`, `orders.cancelled_at`, `orders.cancelled_by`). On MySQL 8.0, strip `IF NOT EXISTS` from those 4 `ADD COLUMN` statements before executing `V5`.
3. Apply Next.js migrations `V18`–`V20` using the idempotent migration runner (tracks checksums and status in `nextjs_schema_migrations`):
   ```bash
   cd nextjs-backend
   npm run migrate
   ```
   This applies:
   - `V18__production_schema_sync.sql`
   - `V19__product_variant_system.sql`
   - `V20__media_assets.sql` (creates `media_assets` LONGBLOB table for persistent product images)

### 2.2 Existing Database Upgrade Sequence
1. Take a pre-migration backup (`mysqldump --single-transaction --routines --triggers`).
2. Verify which versions are already applied before running `V18`–`V20`.
3. Run `cd nextjs-backend && npm run migrate` (uses `GET_LOCK('novapetz_nextjs_migrations', 30)` and skips `APPLIED` migrations with matching SHA-256 checksums).
4. **Failure & recovery**: MySQL DDL statements commit implicitly; if a migration is marked `FAILED` in `nextjs_schema_migrations`, inspect `error_message` and fix the schema/state (or restore from the pre-migration backup) before re-running.

---

### 3. Render Deployment — Staging Services (Separate Infrastructure)

Never connect staging services to the production database, production Redis, or live Razorpay keys.

#### 3.1 Staging Backend (Render Web Service — Docker)
- **Root Directory**: `nextjs-backend`
- **Environment**: Docker (`nextjs-backend/Dockerfile`, non-root `nextjs` user, `PORT=8080`, `node server.js`)
- **Health Check Path**: `/api/v1/health`
- **Non-secret environment variables**:
  - `NODE_ENV=production` *(recommended so dev OTP console logs are suppressed, or keep `NODE_ENV` aligned with staging policy)*
  - `PORT=8080`
  - `PUBLIC_API_URL=https://<your-staging-backend-host>`
  - `ALLOWED_HOSTS=<your-staging-backend-host>`
  - `APP_CORS_ALLOWED_ORIGINS=https://<staging-frontend-host>,https://<staging-admin-host>`
  - `TRUST_PROXY_HEADERS=true`
  - `TRUST_X_REAL_IP=true` *(set only if verified that Render/edge proxy overwrites `X-Real-IP`)*
  - `COOKIE_SAME_SITE=none` *(required if staging frontend/admin and backend are on different Render subdomains over HTTPS)*
  - `DB_SSL=true`
  - `STORE_GSTIN=` *(optional; set only with client-verified GSTIN)*
  - `STORE_PHONE=` *(optional)*
- **Client/Staging-provided secrets**:
  - `DATABASE_URL` (staging MySQL 8 URI) or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`
  - `JWT_SECRET` (staging-only 32+ char random secret)
  - `REDIS_REST_URL`, `REDIS_REST_TOKEN` (staging Upstash/Redis)
  - `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (Test Mode only)
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (or `RESEND_API_KEY`), `EMAIL_FROM`

#### 3.2 Staging Customer Frontend (Render Static Site)
- **Root Directory**: `frontend`
- **Build Command**:
  Replace the staging placeholder in `src/environments/environment.staging.ts` with the staging backend origin at build time, then run:
  ```bash
  npm ci && npm run build:staging
  ```
- **Publish Directory**: `dist/frontend`
- **Rewrite Rule**: `/*` → `/index.html` (`200`)

#### 3.3 Staging Admin Portal (Render Static Site)
- **Root Directory**: `admin`
- **Build Command**:
  Replace the staging placeholder in `src/environments/environment.staging.ts` with the staging backend origin at build time, then run:
  ```bash
  npm ci && npm run build:staging
  ```
- **Publish Directory**: `dist/admin`
- **Rewrite Rule**: `/*` → `/index.html` (`200`)

---

## 4. Render Deployment — Production Services

#### 4.1 Production Backend (Render Web Service — Docker)
- **Root Directory**: `nextjs-backend`
- **Environment**: Docker (`nextjs-backend/Dockerfile`, `PORT=8080`, `CMD ["node", "server.js"]`)
- **Health Check Path**: `/api/v1/health`
- **Non-secret environment variables**:
  - `NODE_ENV=production` (required: enables HSTS and suppresses dev OTP logs)
  - `PORT=8080`
  - `PUBLIC_API_URL=https://nova-petzlife.onrender.com`
  - `ALLOWED_HOSTS=nova-petzlife.onrender.com,novapetzlife.com,www.novapetzlife.com,admin.novapetzlife.com`
  - `APP_CORS_ALLOWED_ORIGINS=https://novapetzlife.com,https://www.novapetzlife.com,https://admin.novapetzlife.com,https://nova-petzlife-frontend.onrender.com,https://nova-petzlife-admin.onrender.com`
  - `TRUST_PROXY_HEADERS=true`, `COOKIE_SAME_SITE=none` (if cross-site), `DB_SSL=true`
- **Client-owned production secrets**:
  - `DATABASE_URL` (production MySQL 8), `JWT_SECRET`, `REDIS_REST_URL`, `REDIS_REST_TOKEN`
  - `RAZORPAY_KEY_ID` (`rzp_live_...`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
  - `SMTP_*` / `RESEND_API_KEY`, `EMAIL_FROM`, SMS gateway keys (`MSG91_*` / `FAST2SMS_API_KEY` / `TWILIO_*`), `GOOGLE_PLACES_API_KEY`, `STORE_GSTIN`, `STORE_PHONE`

#### 4.2 Production Customer Frontend (Render Static Site)
- **Root Directory**: `frontend`
- **Build Command**: `npm ci && npm run build` (uses `src/environments/environment.prod.ts` → `https://nova-petzlife.onrender.com/api/v1`)
- **Publish Directory**: `dist/frontend`

#### 4.3 Production Admin Portal (Render Static Site)
- **Root Directory**: `admin`
- **Build Command**: `npm ci && npm run build` (uses `src/environments/environment.prod.ts` → `https://nova-petzlife.onrender.com/api/v1`)
- **Publish Directory**: `dist/admin`
