# NOVA PETZLIFE — Admin Control Portal (`admin`)

Angular `17.3` standalone-component administration portal for **NOVA PETZLIFE**.

---

## Scripts (`package.json`)

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `npm start` / `npm run dev` | `ng serve --port 4201` | Local development server at `http://localhost:4201` |
| `npm run build` | `ng build` | Production build (`dist/admin`) |
| `npm run watch` | `ng build --watch --configuration development` | Watch mode development build |
| `npm test` | `ng test` | Karma/Jasmine unit tests |

---

## Configuration & Features

- **Environments:**
  - Development: `src/environments/environment.ts` (`http://localhost:8080/api/v1`)
  - Production: `src/environments/environment.prod.ts` (`https://nova-petzlife.onrender.com/api/v1`)
- **Authentication & Idle Timeout:** `AdminAuthService`, `admin-auth.interceptor.ts` (`X-Auth-Portal: ADMIN`, `withCredentials: true`), `admin-auth.guard.ts` (`ROLE_SUPER_ADMIN` / `ROLE_STAFF_ADMIN`), and `IdleSessionService`.
- **Operations:** Product/variant/category/brand management, inventory adjustments, order dispatch, returns, coupons, marketing hub, analytics, and sales CSV/PDF exports.
- **Nginx:** Production static hosting and `/api/` reverse-proxy template in [admin/nginx.conf](file:///d:/Projects_StandAlone/Nova%20Petzlife/admin/nginx.conf).
