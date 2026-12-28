# NOVA PETZLIFE — Customer Storefront (`frontend`)

Angular `17.3` standalone-component storefront for **NOVA PETZLIFE**.

---

## Scripts (`package.json`)

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm start` / `npm run dev` | `ng serve --port 4200` | Local development server at `http://localhost:4200` |
| `npm run build` | `ng build` | Production build (`dist/frontend`) |
| `npm run build:staging` | `ng build --configuration=staging` | Staging build using `environment.staging.ts` |
| `npm run watch` | `ng build --watch --configuration development` | Watch mode development build |
| `npm test` | `ng test` | Karma/Jasmine unit tests |

---

## Configuration & Integrations

- **Environments (`src/environments/`):**
  - Development: `environment.ts` (`http://localhost:8080/api/v1`)
  - Staging: `environment.staging.ts`
  - Production: `environment.prod.ts` (`https://nova-petzlife.onrender.com/api/v1` — testing/staging target until Hostinger production cutover)
- **Authentication:** `AuthService` + `auth.interceptor.ts` (`withCredentials: true`, `X-Auth-Portal: CUSTOMER`, `X-Requested-With: XMLHttpRequest`, silent refresh via `/api/v1/auth/refresh`).
- **Catalog, Checkout & Maps:** Variant selection, typo-tolerant search & autocomplete suggestions, Razorpay Checkout SDK, and Leaflet/OpenStreetMap 20 km delivery eligibility check (`src/index.html`).
