# NOVA PETZLIFE — Customer Storefront (`frontend`)

Angular `17.3` standalone-component storefront for **NOVA PETZLIFE**.

---

## Scripts (`package.json`)

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm start` / `npm run dev` | `ng serve --port 4200` | Local development server at `http://localhost:4200` |
| `npm run build` | `ng build` | Production build (`dist/frontend`) |
| `npm run watch` | `ng build --watch --configuration development` | Watch mode development build |
| `npm test` | `ng test` | Karma/Jasmine unit tests |

---

## Configuration & Integrations

- **Environments:**
  - Development: `src/environments/environment.ts` (`http://localhost:8080/api/v1`)
  - Production: `src/environments/environment.prod.ts` (`https://nova-petzlife.onrender.com/api/v1`)
- **Authentication:** `AuthService` + `auth.interceptor.ts` (`withCredentials: true`, `X-Auth-Portal: CUSTOMER`, `X-Requested-With: XMLHttpRequest`, silent refresh via `/api/v1/auth/refresh`).
- **Checkout & Maps:** Razorpay Checkout SDK and Leaflet/OpenStreetMap 20 km delivery eligibility check (`src/index.html`).
