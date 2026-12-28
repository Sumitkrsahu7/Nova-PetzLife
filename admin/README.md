# NOVA PETZLIFE — Admin Control Portal (`admin`)

Angular `17.3` standalone-component administration portal for **NOVA PETZLIFE**.

---

## Scripts (`package.json`)

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm start` / `npm run dev` | `ng serve --port 4201` | Local development server at `http://localhost:4201` |
| `npm run build` | `ng build` | Production build (`dist/admin`) |
| `npm run build:staging` | `ng build --configuration=staging` | Staging build using `environment.staging.ts` |
| `npm run watch` | `ng build --watch --configuration development` | Watch mode development build |
| `npm test` | `ng test` | Karma/Jasmine unit tests |

---

## Configuration & Features

- **Environments (`src/environments/`):**
  - Development: `environment.ts` (`http://localhost:8080/api/v1`)
  - Staging: `environment.staging.ts`
  - Production: `environment.prod.ts` (`https://nova-petzlife.onrender.com/api/v1` — testing/staging target until Hostinger production cutover)
- **Authentication & Idle Timeout:** `AdminAuthService`, `admin-auth.interceptor.ts` (`X-Auth-Portal: ADMIN`, `withCredentials: true`), `admin-auth.guard.ts` (`ROLE_SUPER_ADMIN` / `ROLE_STAFF_ADMIN`), and `IdleSessionService`.
- **Operations:** Product/variant/category/brand management, product gallery uploads (min 2 images), inventory stock adjustments, **Batches & Expiry** management, **Edit Thresholds** (`minThreshold` / `criticalThreshold` for simple, variant, and batch-tracked items), **Inventory Expiry & Stock Alerts** notification centre, order dispatch, returns, coupons, analytics, and sales CSV/PDF exports.
- **Nginx:** Static hosting and `/api/` reverse-proxy template in [nginx.conf](nginx.conf).
