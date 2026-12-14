# NOVA PETZLIFE — Next.js Backend API (`nextjs-backend`)

REST API and server runtime for **NOVA PETZLIFE**, built with **Next.js `16.5.1` (App Router)**, **TypeScript**, and **`mysql2/promise`**.

---

## Scripts (`package.json`)

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `next dev -p 8080` | Local development server on port `8080` |
| `npm run build` | `next build` | Production standalone build (`.next/standalone`) |
| `npm start` | `next start -p 8080` | Production server on port `8080` |
| `npm run lint` | `eslint` | Run ESLint checks |
| `npm run test:unit` | `node --import tsx --test tests/pricing.test.ts ...` | Run unit test suite (`pricing`, `delivery`, `razorpay`, `rbac`, `search`) |
| `npm run test:integration` | `node --import tsx --test tests/integration.phase2.test.ts` | Integration tests (requires running server/DB) |
| `npm run test:integration:p3` | `node --import tsx --test tests/integration.phase3.test.ts` | Phase 3 integration tests |
| `npm run test:integration:p4` | `node --import tsx --test tests/integration.phase4.test.ts` | Phase 4 integration tests |
| `npm run test:e2e` | `node --import tsx --test tests/e2e.full.test.ts` | End-to-end suite (requires running server/DB) |

---

## Key Architecture

- **`app/api/v1/**`:** REST Route Handlers for authentication, catalog, cart, delivery, checkout, Razorpay payments/webhooks, orders, invoices, returns, reviews, support, and admin endpoints.
- **`proxy.ts`:** Request middleware handling `/api/:path*` CORS allowlists and CSRF (`X-Requested-With` + `Origin`) validation for cookie-authenticated mutations.
- **`lib/`:** Core domain modules (`auth.ts`, `db.ts`, `pricing.ts`, `delivery.ts`, `orders.ts`, `cart.ts`, `catalog.ts`, `razorpay.ts`, `rate-limit.ts`, `email-otp.ts`, `mobile-otp.ts`, `sales-report.ts`, `pdf-builder.ts`, `session-activity.ts`).
- **`next.config.ts`:** Configures `output: "standalone"` and API security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`, and `Strict-Transport-Security` in production).
- **`Dockerfile`:** Multi-stage Node 22 Alpine build for Render deployment (`PORT=8080`).
