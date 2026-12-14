# NOVA PETZLIFE — E-Commerce Platform

A full-stack e-commerce platform for **NOVA PETZLIFE**, Thiruvananthapuram, Kerala, India (`8.528448, 76.953268`, 20 km local delivery radius).

---

## 1. Architecture & Repository Structure

```text
Nova Petzlife/
├── frontend/          # Customer Storefront (Angular 17.3, Port 4200)
├── admin/             # Admin Control Portal (Angular 17.3, Port 4201)
├── nextjs-backend/    # Next.js 16.5 App Router REST API (Port 8080)
├── db/                # MySQL 8.x schemas, V1-V15 migrations, seeds & docs
├── docs/              # Historical architecture & audit documentation
├── .env.example       # Environment variable template (zero secrets)
├── DEPLOYMENT.md      # Production & Render/Nginx deployment guide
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
   - Schema & V1-V15 SQL          - Redis REST (Rate Limiting)
                                  - SMTP / Resend (Email OTP)
                                  - Leaflet / OpenStreetMap
```

---

## 2. Technology Stack

| Component | Technology | Default Port | Documentation |
| :--- | :--- | :---: | :--- |
| **Customer Storefront** | Angular `17.3`, TypeScript, SCSS | `4200` | [frontend/README.md](file:///d:/Projects_StandAlone/Nova%20Petzlife/frontend/README.md) |
| **Admin Portal** | Angular `17.3`, TypeScript, SCSS | `4201` | [admin/README.md](file:///d:/Projects_StandAlone/Nova%20Petzlife/admin/README.md) |
| **Backend API** | Next.js `16.5.1`, React `19.3.1`, TypeScript, `mysql2` | `8080` | [nextjs-backend/README.md](file:///d:/Projects_StandAlone/Nova%20Petzlife/nextjs-backend/README.md) |
| **Database** | MySQL `8.x` | `3306` | [db/README.md](file:///d:/Projects_StandAlone/Nova%20Petzlife/db/README.md) |

---

## 3. Core Capabilities

- **Authentication & RBAC:** JWT access tokens (`jose`), `HttpOnly` refresh cookies with rotation (`refresh_tokens`), `bcrypt` password hashing, and role/permission checks (`ROLE_SUPER_ADMIN`, `ROLE_STAFF_ADMIN`, `ROLE_CUSTOMER`).
- **20 km Local Delivery Engine:** Haversine distance validation against the Kuravankonam store coordinates (`delivery.ts`), delivery slots, and order preparation buffers.
- **Pricing, Coupons & Payments:** Quantity discounts, coupon validation, welcome offers, COD fee rules, and Razorpay order creation, HMAC verification, and webhook reconciliation.
- **Registration & Recovery:** Email OTP (SMTP / Resend) and mobile OTP hooks with distributed rate limiting (`rate-limit.ts`).
- **Admin Operations:** Product/variant/category/brand management, inventory adjustments, order fulfillment, returns, invoices, analytics, and sales CSV/PDF exports.

---

## 4. Local Development Setup

### Prerequisites
- **Node.js 20+ / 22 LTS** & `npm`
- **MySQL 8.0+ / 8.4 LTS**

### 1. Database Initialization
```bash
mysql -u root -p < db/create_database_and_user.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V1__initial_schema.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V2__seed_baseline_data.sql
mysql -u novapetz -p nova_petzlife < db/migrations/V3__google_reviews_and_media.sql
```
*(See [db/README.md](file:///d:/Projects_StandAlone/Nova%20Petzlife/db/README.md) for `V4`–`V15` migration notes.)*

### 2. Configure Environment
Copy `.env.example` to `.env` (or `nextjs-backend/.env.local`) and fill in your local MySQL, `JWT_SECRET`, and Razorpay test credentials.

### 3. Run Services Locally
```bash
# Backend API (Port 8080)
cd nextjs-backend && npm install && npm run dev

# Customer Storefront (Port 4200)
cd frontend && npm install && npm start

# Admin Portal (Port 4201)
cd admin && npm install && npm start
```

---

## 5. Verification & Deployment

- **Backend Typecheck & Unit Tests:**
  ```bash
  cd nextjs-backend
  npx tsc --noEmit
  npm run test:unit
  ```
- **Production Deployment:** See [DEPLOYMENT.md](file:///d:/Projects_StandAlone/Nova%20Petzlife/DEPLOYMENT.md) for Render Docker (`nextjs-backend/Dockerfile`), Nginx static hosting, and security headers.
