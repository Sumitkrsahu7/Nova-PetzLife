# NOVA PETZLIFE — Next.js Backend API (`nextjs-backend`)

REST API and server runtime for **NOVA PETZLIFE**, built with **Next.js `16.5.1` (App Router)**, **TypeScript**, and **`mysql2/promise`**.

---

## Scripts (`package.json`)

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `next dev -p 8080` | Local development server on port `8080` |
| `npm run build` | `next build` | Production standalone build (`.next/standalone`) |
| `npm start` | `next start -p 8080` | Production server on port `8080` |
| `npm run migrate` | `node scripts/run-migrations.mjs` | Apply `migrations/V18..V21` (tracked in `nextjs_schema_migrations`) |
| `npm run lint` | `eslint` | Run ESLint checks |
| `npm run test:unit` | `node --import tsx --test ...` | Run unit tests (`pricing`, `delivery`, `razorpay`, `rbac`, `search`, `order-status`, `inventory-filter`, `order-payment-display`, `inventory-expiry`, `r2-media-read`) |
| `npm run test:integration` | `node --import tsx --test tests/integration.phase2.test.ts` | Phase 2 integration tests (requires running server/DB) |
| `npm run test:integration:p3` | `node --import tsx --test tests/integration.phase3.test.ts` | Phase 3 integration tests |
| `npm run test:integration:p4` | `node --import tsx --test tests/integration.phase4.test.ts` | Phase 4 integration tests |
| `npm run test:e2e` | `node --import tsx --test tests/e2e.full.test.ts` | Backend E2E suite (requires running server/DB) |

---

## Key Architecture

- **`app/api/v1/**`:** REST Route Handlers for authentication (portal-isolated `CUSTOMER` / `ADMIN`), catalog, variants, search & suggestions, cart, delivery, checkout, Razorpay payments/webhooks, orders, invoices, returns, reviews, support, media (`admin/media/upload`, `media/products/[filename]`), internal cron (`internal/cron/inventory-alerts`), and admin operations.
- **`proxy.ts`:** Request middleware handling `/api/:path*` CORS allowlists and CSRF (`X-Requested-With` + `Origin`) validation for cookie-authenticated mutations.
- **`lib/`:** Core domain modules (`auth.ts`, `db.ts`, `pricing.ts`, `delivery.ts`, `orders.ts`, `cart.ts`, `catalog.ts`, `variants.ts`, `search.ts`, `inventory-batches.ts`, `inventory-alerts.ts`, `media-storage.ts`, `r2-media.ts`, `razorpay.ts`, `rate-limit.ts`, `email-otp.ts`, `mobile-otp.ts`, `sales-report.ts`, `pdf-builder.ts`, `session-activity.ts`).
- **`migrations/` & `scripts/run-migrations.mjs`:** Incremental MySQL migrations `V18`–`V21` (schema sync, product variants, `media_assets` LONGBLOB storage, inventory expiry/FEFO/notifications).
- **`next.config.ts`:** Configures `output: "standalone"` and API security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`, and `Strict-Transport-Security` in production).
- **`Dockerfile`:** Multi-stage Node 22 Alpine build (`PORT=8080`).
