# NOVA PETZLIFE — Repository Cleanup & Final Verification Report

**Target Branch:** `main` (`19d3c15`)  
**Status:** Corrections applied (uncommitted on `main`; no commit, push, merge, deployment, or database modification executed)

---

## 1. Corrections Applied in This Pass

1. **Java Residue Cleanup:**
   - Updated obsolete Spring Boot comment in [frontend/nginx.conf](file:///d:/Projects_StandAlone/Nova%20Petzlife/frontend/nginx.conf#L20) to `# Reverse proxy backend API calls to Next.js API server` (matching its `proxy_pass http://backend:8080/api/;` target and [admin/nginx.conf](file:///d:/Projects_StandAlone/Nova%20Petzlife/admin/nginx.conf#L20)).
   - Removed empty obsolete directories under `backend/src/` (`backend/src/main/java/com/novapetzlife/admin` and `backend/src/test/resources`).
   - Preserved `backend/.env` locally (3,036 bytes; verified ignored by `.gitignore:6:.env`).
2. **Documentation & Configuration:**
   - Added `STORE_GSTIN`, `STORE_PHONE`, and `DELIVERY_PREP_BUFFER_MINUTES` (default `120`) to [.env.example](file:///d:/Projects_StandAlone/Nova%20Petzlife/.env.example#L15-L17) without inventing business values or secrets.
   - Documented `STORE_GSTIN`, `STORE_PHONE`, and `DELIVERY_PREP_BUFFER_MINUTES` behavior in [DEPLOYMENT.md](file:///d:/Projects_StandAlone/Nova%20Petzlife/DEPLOYMENT.md#L71) based on `invoice/route.ts`, `invoice/download/route.ts`, and `lib/delivery.ts`.
   - Removed empty 0-byte obsolete file `docs/NOVA_PETZLIFE_SIMPLE_PET_PROFILE_AND_FEEDBACK_AUDIT.md` (already untracked from Git via `git rm -r --cached docs/`).
   - Verified all README migration instructions (`README.md`, `db/README.md`, `DEPLOYMENT.md`) match the actual `V1`–`V15` files present on `main`.

---

## 2. Complete V1–V17 Migration Inventory & Branch Comparison

### A. `main` (`19d3c15`) vs. `f063f165` (Pre-Java-Removal)

- **`V1`–`V4`:** Tracked on `main`.
  - `V2__seed_baseline_data.sql` (`3,389 B`) and `V4__demo_test_data_seed.sql` (`57,549 B`) were committed in `f4e5682` (`chore: initial Nova Petzlife project setup`) on `main` and intentionally differ from `f063f165` (`V2` sets `shop_location.is_verified = FALSE` pending owner verification; `V4` has updated demo seed data).
  - `V1` and `V3` are exact byte-for-byte matches with `f063f165`.
- **`V5`–`V15`:** Untracked in [db/migrations/](file:///d:/Projects_StandAlone/Nova%20Petzlife/db/migrations/) (copied from compiled Java target before removing `backend/target/`).
  - `V10`–`V15` are exact byte-for-byte matches with `f063f165:backend/src/main/resources/db/migration/`.
  - `V6`–`V9` are content-identical after LF normalization (Windows CRLF `\r\n` vs Git LF `\n`).
  - `V5__feature_enhancements.sql` matches `f063f165:backend/src/main/resources/db/migration-prod/V5__feature_enhancements.sql` (contains MariaDB `ADD COLUMN IF NOT EXISTS`, preserved unmodified to protect Flyway checksums and documented in [db/README.md](file:///d:/Projects_StandAlone/Nova%20Petzlife/db/README.md)).

### B. Why `V16`, `V17`, and `db/fresh-install/` Are Absent From `main`

- `V16__gst_pricing_margin_and_inventory_fixes.sql` (`38` lines), `V17__catalog_import_staging_and_traceability.sql` (`64` lines), `db/fresh-install/01_schema_consolidated.sql`, `db/fresh-install/02_baseline_system_data.sql`, and `db/scripts/cleanup_demo_data_and_seed_test_accounts.sql` exist only on branch `security/remediation` (`5ec4dff`), **not** on `main` (`19d3c15`).
- *(Older Java-era `V16`–`V20` migrations were deleted in commit `dfeaf22` during the transition to Next.js.)*
- **Associated Code & Test Dependencies on `security/remediation` (`5ec4dff`):**
  - `nextjs-backend/lib/gst.ts`, `nextjs-backend/lib/orders.ts` (GST/margin/invoice columns from `V16`), `nextjs-backend/lib/sales-report.ts`
  - `nextjs-backend/scripts/*` (`import-monge-catalog.ts`, `rollback-monge-catalog.ts`, `seed-test-accounts.ts`, `lib/monge-*.ts`, `lib/biff8-xls.ts`, `lib/db-guard.ts`)
  - `nextjs-backend/tests/*` (`gst-and-margin.test.ts`, `monge-import.test.ts`, `monge-importer-rollback.test.ts`, `mysql-integration.test.ts`)
- Because these dependent code/test modules are not on `main`, `V16`/`V17` and `db/fresh-install/` are intentionally **not** copied onto `main` independently.

### SHA-256 Checksums (`db/migrations/*.sql` on `main`)

| Version | File | SHA-256 | Status |
| :---: | :--- | :--- | :--- |
| `V1` | `V1__initial_schema.sql` | `A9DDACF33F19F4A5069155D29F3B7586A374331D27F27116DC5CF7E39D17A1C8` | Tracked; exact match |
| `V2` | `V2__seed_baseline_data.sql` | `E13B76AEDC69226691263F3381807F2A8BDA79AB02EE0C07B10F97AF33C0F8F1` | Tracked on `main` (`f4e5682`) |
| `V3` | `V3__google_reviews_and_media.sql` | `C3E78F0E49C5FFFCF34FB98FD7DDB0F048DE653E5D77460A2BE06FA8831CADEF` | Tracked; exact match |
| `V4` | `V4__demo_test_data_seed.sql` | `E0E55AD28EF356658C4AAA1E9B15C64A5E13BD9C63D1E0777339A72D08972EBC` | Tracked on `main` (`f4e5682`) |
| `V5` | `V5__feature_enhancements.sql` | `FBB2AD3250DA52D02DE97A8F8CC5C3DFE3DA31EC7C3873A84673D12049DA285F` | Untracked; LF match to `migration-prod/V5` |
| `V6` | `V6__performance_indexes_and_optimizations.sql` | `BF3ADE2A50623790B0EAD37FE94E172E9C82658632EE0A9CE4D01C074AEC726C` | Untracked; LF match to `migration/V6` |
| `V7` | `V7__create_refresh_tokens.sql` | `BB5FA614F8E85D226E7B58AE95AC91D8EB084A09D441558D55F3A3E2DDE6A446` | Untracked; LF match to `migration/V7` |
| `V8` | `V8__create_password_reset_tokens.sql` | `FEAE1AE157930BBE73B552738BC68693424FE1CD48A34F8D33ECEA85BA2DFB07` | Untracked; LF match to `migration/V8` |
| `V9` | `V9__add_pet_profile_admin_feedback.sql` | `5374308722A33D201EC4168683BC1FD52611CCAA9A01C1DC38AE0FDB9AA677D3` | Untracked; LF match to `migration/V9` |
| `V10` | `V10__product_gallery_oauth_and_reports.sql` | `B796275A761DDDAA1622DF98EBC2039207077C2B755F915C577C2436D802F5BC` | Untracked; exact match |
| `V11` | `V11__invoice_stability_and_payment_attribution.sql` | `94FD6B0E28EB570551F97507FC7887161401528C56478EB83B684A2FF14C437E` | Untracked; exact match |
| `V12` | `V12__product_archival_and_google_places.sql` | `4EA286611B86B1259C8279741F6DF6D53D73BB600E9FE5123739A7D03D2F86AA` | Untracked; exact match |
| `V13` | `V13__guest_ticket_access_security.sql` | `02B68285E95D0F8BD381CB185C0B5697291B45411685E1E248E4180462E4B30A` | Untracked; exact match |
| `V14` | `V14__production_demo_data_sanitization.sql` | `0D601FAF88CDB1ED7608C64F103B1500A597E78574AB29D9FF94E0EC5F181EAD` | Untracked; exact match |
| `V15` | `V15__refund_recovery_lease_and_idempotency.sql` | `E00E720CD952FC89A6CBD6C72A7DE19718673F0378265B7503160E0C69DCF9AA` | Untracked; exact match |
| `V16` | *(On `security/remediation` only)* | — | Absent from `main` |
| `V17` | *(On `security/remediation` only)* | — | Absent from `main` |

---

## 3. Final Validation Results

| Check | Result | Details |
| :--- | :--- | :--- |
| `npx tsc --noEmit` (`nextjs-backend`) | **Passed** | Exit code `0` |
| `npm run test:unit` (`nextjs-backend`) | **Passed** | `11/11` passed, `0` failed, `0` skipped |
| `node --import tsx --test tests/security.test.ts` | **Passed** | `7/7` passed, `0` failed, `0` skipped |
| `npx ng build --configuration=production` (`admin`) | **Passed** | Exit code `0` (`943.03 kB`, 0 warnings) |
| `npx ng build --configuration=production` (`frontend`) | **Passed** | Exit code `0` (`1.02 MB`, pre-existing `NG8107` & `17.97 kB` budget warnings) |
| `npm run build` (`nextjs-backend`) | **Blocked (Windows Sandbox)** | `TurbopackInternalError` junction `Access is denied (os error 5)` on `bcrypt`. Run outside sandbox: `Set-Location 'd:\Projects_StandAlone\Nova Petzlife\nextjs-backend'; npm run build` |
| Java/Spring Boot scan (tracked files) | **Passed** | `0` unexpected matches (only intentional `SPRING_DATASOURCE_*` fallback in `lib/db.ts`, `db/create_database_and_user.sql` comment, `db/DEMO_DATA_GUIDE.md`, and `.gitignore`) |
| `.env.example` vs `process.env.*` | **Passed** | All functional app env vars documented; only legacy fallbacks (`DB_USER`, `ALLOWED_ORIGINS`, `APP_CORS_ALLOWED_ORIGINS`, `SPRING_DATASOURCE_*`) and `TEST_BASE_URL` omitted |
| Git status & secret/backup safety | **Passed** | `0` secrets, backup files, local DBs, or owner workbooks staged (`backend/.env` is gitignored; `docs/` is staged `D` for removal from `main` while preserved locally) |

---

## 4. Unresolved Items & Final Verdict

- **Unresolved Items:**
  - `npm run build` in `nextjs-backend` must be verified outside the Windows sandbox before deploying.
  - Owner decision on whether to stage/commit `db/migrations/V5`–`V15` to `main` (and keep `NOVA_PETZLIFE_CHANGES_2026-12-14.pdf`, `db/backups/`, `db/product-import/` excluded from commits).

**Verdict: Safe after external Next.js build verification**
