# NOVA PETZLIFE — Database Schema & Migrations (`db`)

MySQL `8.x` database initialization scripts, historical Flyway migrations (`V1`–`V18`), baseline seeds, and schema documentation for **NOVA PETZLIFE**. Incremental migrations `V18`–`V21` are stored in `nextjs-backend/migrations/` and applied via `npm run migrate`.

---

## Directory Structure

```text
db/
├── create_database_and_user.sql   # Creates nova_petzlife DB & novapetz user
├── migrations/                    # Historical MySQL migration scripts (V1–V18)
├── seeds/
│   └── 01_initial_seed.sql        # Baseline roles, permissions, store location & delivery settings
├── docs/
│   └── DATABASE_SCHEMA.md         # Entity & column reference
├── DEMO_DATA_GUIDE.md             # Guide for demo seed data (V4)
└── README.md                      # This file
```

---

## Architecture & Migration Notes

1. **Unified MySQL Database:** Both `frontend/` and `admin/` connect through `nextjs-backend/` (`mysql2/promise` pool in [db.ts](../nextjs-backend/lib/db.ts)) to a single MySQL `8.x` database.
2. **Migration Execution:**
   - Historical `V1`–`V18` SQL scripts are applied manually via `mysql` CLI or Flyway CLI.
   - Incremental `V18`–`V21` migrations (`V18__production_schema_sync.sql`, `V19__product_variant_system.sql`, `V20__media_assets.sql`, `V21__inventory_expiry_and_notifications.sql`) are applied via `cd nextjs-backend && npm run migrate` (`scripts/run-migrations.mjs`, tracked in `nextjs_schema_migrations`).
3. **Financial Precision:** Monetary columns use `DECIMAL(12,2)`. Order item pricing and return/refund policies are stored as snapshots on `order_items`.
4. **Known `V5` Migration Issue (MySQL 8.0.x):** `V5__feature_enhancements.sql` uses MariaDB-specific `ADD COLUMN IF NOT EXISTS` syntax, which fails on MySQL `8.0.x`. Historical `V1`–`V18` files are preserved unmodified to protect Flyway checksums.
5. **Non-Production Demo Data (`V4`):** `V4__demo_test_data_seed.sql` contains demo products, users, and orders for testing only—do not seed it into live production databases.
