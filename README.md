# NOVA PETZLIFE — E-Commerce Platform

A full-stack e-commerce platform for **NOVA PETZLIFE**, Thiruvananthapuram, Kerala, India (`8.528448, 76.953268`, 20 km local delivery radius).

---

## 1. Architecture & Repository Structure

```text
Nova Petzlife/
├── frontend/          # Customer Storefront (Angular 17.3, Port 4200)
├── admin/             # Admin Control Portal (Angular 17.3, Port 4201)
├── nextjs-backend/    # Next.js 16.5.1 App Router REST API & Migrations V18–V21 (Port 8080)
├── db/                # MySQL 8.x baseline schemas, V1–V18 migrations, seeds & docs
├── e2e/               # Playwright E2E suites (real-API + mocked) & Phase 3 local runner
├── docs/              # Historical architecture & audit documentation
├── .env.example       # Environment variable template (placeholders only)
├── DEPLOYMENT.md      # Deployment guide
└── README.md          # Project overview & local development guide
```

### System Flow

```text
CUSTOMERS (Port 4200)                   ADMINS / STAFF (Port 4201)
   Angular Storefront                      Angular Admin Portal
          │                                       │
          └───────────────────┬───────────────────┘
                              │ HTTPS / REST (/api/v1/*)
                              ▼
             Next.js 16 App Router API (Port 8080)
             [nextjs-backend / Standalone Node 22]
                              │
              ┌───────────────┴───────────────┐
              ▼                               ▼
     MySQL 8.x Database               External Services
   (mysql2/promise pool)          - Razorpay Checkout & Webhooks
   - db/ V1–V18 +                 - Upstash / Redis REST (Rate Limiting)
     nextjs-backend/ V18–V21      - SMTP / Resend (Email OTP & Alerts)
   - media_assets (LONGBLOB       - SMS OTP hooks (Fast2SMS / MSG91 / Twilio)
     + local disk fallback)       - Google Maps / Places & Leaflet/OSM
```

---

## 2. Technology Stack

| Component | Technology | Default Port | Documentation |
| :--- | :--- | :---: | :--- |
| **Customer Storefront** | Angular `17.3`, TypeScript, SCSS | `4200` | [frontend/README.md](frontend/README.md) |
| **Admin Portal** | Angular `17.3`, TypeScript, SCSS | `4201` | [admin/README.md](admin/README.md) |
| **Backend API** | Next.js `16.5.1`, React `19.3.1`, TypeScript, `mysql2` | `8080` | [nextjs-backend/README.md](nextjs-backend/README.md) |
| **Database** | MySQL `8.x` | `3306` | [db/README.md](db/README.md) |
| **E2E Testing** | Playwright `1.52.0` (`e2e/`) | — | `e2e/tests/` |

---

## 3. Implemented Features

- **Portal-Isolated Authentication & RBAC:** JWT access tokens (`jose`), `HttpOnly` refresh cookies with rotation (`refresh_tokens`), `bcrypt` password hashing, and strict `X-Auth-Portal` (`CUSTOMER` / `ADMIN`) cookie/session isolation (`ROLE_SUPER_ADMIN`, `ROLE_STAFF_ADMIN`, `ROLE_CUSTOMER`).
- **Customer Storefront Workflows:** Catalog browsing, product variants (`V19`), lightweight SQL + JS fuzzy/typo-tolerant search & top-8 suggestions, guest/authenticated cart with server-side merge, 20 km Haversine local delivery eligibility & slots, coupons, welcome/daily offers, checkout, Razorpay & COD payments, order tracking, invoices, returns, reviews, pets profile, and support inquiries.
- **Admin Operations & Inventory Expiry/FEFO (`V21`):** Product/variant/category/brand CRUD, gallery image management (minimum 2 images: Front & Back), batch/expiry tracking (`inventory_batches`), FEFO batch allocation on order fulfillment, threshold-only updates (`min_stock_threshold`, `critical_stock_threshold`) for both simple and batch-tracked/variant items, automated low-stock & expiry alert evaluation (`/api/v1/internal/cron/inventory-alerts`), internal staff notification centre, order fulfillment, returns, analytics, and CSV/PDF exports.
- **Media Storage (Phase 1 R2 Read Integration):** Uploaded product images (`POST /api/v1/admin/media/upload`) are persisted to MySQL `media_assets` (`LONGBLOB`, `V20`) with local disk fallback (`MEDIA_UPLOAD_DIR` / `uploads/products` / OS temp). `GET /api/v1/media/products/[filename]` supports optional Cloudflare R2 dual-read when `R2_READ_ENABLED=true` (disabled by default), falling back to local disk and MySQL `media_assets`. **R2 writes, backfill, and orphan cleanup are NOT enabled.**

---

## 4. Environment Configuration

Copy `.env.example` to `.env` (or `nextjs-backend/.env.local`) and set placeholders with local/test values only (never commit secrets). Key variable groups from `.env.example`:

- **Runtime & Media:** `NODE_ENV`, `PORT`, `STORE_TIMEZONE`, `STORE_GSTIN`, `STORE_PHONE`, `DELIVERY_PREP_BUFFER_MINUTES`, `PUBLIC_API_URL`, `ALLOWED_HOSTS`, `MEDIA_UPLOAD_DIR`, `R2_READ_ENABLED`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_KEY_PREFIX`, `R2_READ_TIMEOUT_MS`
- **Database:** `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`, `DB_SSL`, `DB_POOL_LIMIT` (or `DATABASE_URL`)
- **Auth & Security:** `JWT_SECRET`, `JWT_EXPIRATION_MS`, `JWT_REFRESH_EXPIRATION_MS`, `COOKIE_SAME_SITE`, `TRUST_PROXY_HEADERS`, `CORS_ALLOWED_ORIGINS`
- **Integrations:** `REDIS_REST_URL`, `REDIS_REST_TOKEN`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_OTP_COOLDOWN_SECONDS`, `FAST2SMS_API_KEY`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `GOOGLE_MAPS_API_KEY`, `GOOGLE_PLACES_API_KEY`, `GOOGLE_PLACE_ID`, `INVENTORY_CRON_SECRET`

---

## 5. Local Development Setup

### Prerequisites
- **Node.js 20+ / 22 LTS** & `npm`
- **MySQL 8.0+ / 8.4 LTS**

### 1. Database Initialization & Migrations
```bash
mysql -u root -p < db/create_database_and_user.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V1__initial_schema.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V2__seed_baseline_data.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V3__google_reviews_and_media.sql

# Apply V18–V21 incremental migrations (tracked in nextjs_schema_migrations)
cd nextjs-backend && npm install && npm run migrate
```
*(See [db/README.md](db/README.md) for `V4`–`V18` notes and the `V5` MySQL 8.0 syntax caveat.)*

### 2. Run Services Locally
```bash
# Backend API (Port 8080)
cd nextjs-backend && npm install && npm run dev

# Customer Storefront (Port 4200)
cd frontend && npm install && npm start

# Admin Portal (Port 4201)
cd admin && npm install && npm start
```

---

## 6. Testing & Builds

- **Backend Typecheck & Unit Tests:**
  ```bash
  cd nextjs-backend
  npx tsc --noEmit
  npm run test:unit
  ```
- **Backend Security, Integration & E2E Tests (require isolated test DB/server):**
  ```bash
  cd nextjs-backend
  node --import tsx --test tests/security.test.ts tests/security-hardening.test.ts
  npm run test:integration
  npm run test:integration:p3
  npm run test:integration:p4
  npm run test:e2e
  ```
- **Angular Builds (Production & Staging):**
  ```bash
  cd frontend && npm run build        # or npm run build:staging
  cd admin && npm run build           # or npm run build:staging
  ```
- **Full Local Phase 3 Verification (Windows PowerShell, isolated `nova_petzlife_test`):**
  ```powershell
  .\e2e\run-phase3-local.ps1
  ```

---

## 7. Deployment Status & Known Limitations

- **Current Testing/Staging:** Render is used for testing/staging (`nova-petzlife.onrender.com`).
- **Planned Production Hosting:** Hostinger Node.js / Web Apps hosting is planned for production (not yet deployed).
- **Pending / Not Implemented:**
  - **Cloudflare R2 Media Storage (Phase 2+):** Phase 1 read integration (`R2_READ_ENABLED=false` by default) is implemented for `GET /api/v1/media/products/[filename]` with disk + MySQL fallback. R2 writes, backfill, and orphan cleanup are not yet implemented.
  - **MySQL `FULLTEXT` Search:** Search currently uses lightweight SQL eligibility filtering + JavaScript scoring (`O(N)` table scan); `FULLTEXT` indexing is deferred.
