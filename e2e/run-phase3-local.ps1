# Phase 3 — Secure Local MySQL 8 Integration & Real-API Playwright Runner
# Usage: .\e2e\run-phase3-local.ps1
# Never touches .env or any remote database.

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "nextjs-backend"
$E2EDir = Join-Path $RepoRoot "e2e"

$ExpectedHost = "127.0.0.1"
$ExpectedPort = "3306"
$ExpectedDb = "nova_petzlife_test"
$ExpectedUser = "novapetz_test"

Write-Host "=== NOVA PETZLIFE Phase 3 Local MySQL Verification ===" -ForegroundColor Cyan
Write-Host "Target: ${ExpectedUser}@${ExpectedHost}:${ExpectedPort}/${ExpectedDb}"

$SecurePwd = Read-Host -Prompt "Enter MySQL password for ${ExpectedUser}@${ExpectedHost}:${ExpectedPort}" -AsSecureString
$Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePwd)
$PlainPwd = ""
$BackendProc = $null

try {
    $PlainPwd = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr)
    if ([string]::IsNullOrEmpty($PlainPwd)) {
        throw "Empty password provided. Aborting."
    }

    $EncodedPwd = [System.Uri]::EscapeDataString($PlainPwd)
    $TestDatabaseUrl = "mysql://${ExpectedUser}:${EncodedPwd}@${ExpectedHost}:${ExpectedPort}/${ExpectedDb}?ssl=false&allowPublicKeyRetrieval=true"

    # Strict safety guard before touching any DB
    $Parsed = [System.Uri]$TestDatabaseUrl
    $ResolvedDb = $Parsed.AbsolutePath.TrimStart('/')
    if ($Parsed.Host -ne $ExpectedHost -or $ResolvedDb -ne $ExpectedDb) {
        throw "SAFETY ABORT: Resolved host '$($Parsed.Host)' or DB '$ResolvedDb' does not match '${ExpectedHost}' / '${ExpectedDb}'."
    }

    # Export temporary test-only environment variables (never written to disk or .env)
    $env:DATABASE_URL = $TestDatabaseUrl
    $env:DB_HOST = $ExpectedHost
    $env:DB_PORT = $ExpectedPort
    $env:DB_NAME = $ExpectedDb
    $env:DB_USERNAME = $ExpectedUser
    $env:DB_USER = $ExpectedUser
    $env:DB_PASSWORD = $PlainPwd
    $env:DB_SSL = "false"
    $env:DB_ALLOW_PUBLIC_KEY_RETRIEVAL = "true"
    $env:NODE_ENV = "test"
    $env:PORT = "8080"
    $env:PUBLIC_API_URL = "http://127.0.0.1:8080"
    $env:APP_CORS_ALLOWED_ORIGINS = "http://127.0.0.1:4321,http://127.0.0.1:4322"
    $env:TEST_BASE_URL = "http://127.0.0.1:8080"
    $env:TEST_API_BASE = "http://127.0.0.1:8080/api/v1"
    $env:REAL_API_E2E = "1"

    # Ephemeral 64-char JWT secret for this test run only
    $RngBytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($RngBytes)
    $env:JWT_SECRET = ($RngBytes | ForEach-Object { $_.ToString("x2") }) -join ""

    Push-Location $BackendDir
    $CheckMigScript = @'
const mysql = require("mysql2/promise");
(async () => {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  const [dbRow] = await conn.query("SELECT DATABASE() AS db");
  if (dbRow[0].db !== "nova_petzlife_test") throw new Error("Safety abort: wrong DB " + dbRow[0].db);
  const [tables] = await conn.query("SHOW TABLES LIKE 'nextjs_schema_migrations'");
  if (tables.length === 0) { console.log("NEEDS_INIT"); await conn.end(); return; }
  const [rows] = await conn.query("SELECT filename, status FROM nextjs_schema_migrations WHERE status = 'APPLIED'");
  const applied = new Set(rows.map(r => r.filename));
  const ok = ["V18__production_schema_sync.sql", "V19__product_variant_system.sql", "V20__media_assets.sql", "V21__inventory_expiry_and_notifications.sql"].every(f => applied.has(f));
  console.log(ok ? "ALREADY_MIGRATED" : "NEEDS_MIGRATE");
  await conn.end();
})().catch(e => { console.error(e); process.exit(1); });
'@
    $MigState = ($CheckMigScript | node)
    if ($LASTEXITCODE -ne 0) { throw "Migration state check failed" }

    if ($MigState -eq "NEEDS_INIT") {
        Write-Host "[1/5] Running MySQL integration & V1..V17 upgrade path (mysql-integration.test.ts)..." -ForegroundColor Yellow
        node --import tsx --test tests/mysql-integration.test.ts
        if ($LASTEXITCODE -ne 0) { throw "mysql-integration.test.ts failed with exit code $LASTEXITCODE" }
    } else {
        Write-Host "[1/5] Skipping destructive mysql-integration.test.ts (V1..V20 already present; state=$MigState)." -ForegroundColor Green
    }

    if ($MigState -ne "ALREADY_MIGRATED") {
        Write-Host "[2/5] Applying Next.js migrations (V18..V20)..." -ForegroundColor Yellow
        Remove-Item Env:\MIGRATIONS_DIR -ErrorAction SilentlyContinue
        npm run migrate
        $MigExit = $LASTEXITCODE
        if ($MigExit -ne 0) {
            throw "Next.js migrations failed with exit code $MigExit"
        }
    } else {
        Write-Host "[2/5] Skipping migrations (V18..V20 already APPLIED in nextjs_schema_migrations)." -ForegroundColor Green
    }

    Write-Host "[2.5/5] Seeding synthetic Phase 3 test accounts & catalog items in nova_petzlife_test..." -ForegroundColor Yellow
    $RunTag = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $env:TEST_CUST_EMAIL = "p3.cust.${RunTag}@example.test"
    $env:TEST_CUST_PASSWORD = "P3Cust!${RunTag}"
    $env:TEST_ADMIN_EMAIL = "p3.admin.${RunTag}@example.test"
    $env:TEST_ADMIN_PASSWORD = "P3Admin!${RunTag}"
    $env:TEST_STAFF_EMAIL = "p3.staff.${RunTag}@example.test"
    $env:TEST_STAFF_PASSWORD = "P3Staff!${RunTag}"

    $SeedScript = @'
const mysql = require("mysql2/promise");
const bcrypt = require("bcrypt");
(async () => {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  const [dbRow] = await conn.query("SELECT DATABASE() AS db");
  if (dbRow[0].db !== "nova_petzlife_test") throw new Error("Safety abort: wrong DB " + dbRow[0].db);

  async function upsertUser(email, pass, first, last, phone, roleName, perms, createCustomerRow) {
    const hash = await bcrypt.hash(pass, 10);
    await conn.execute(
      `INSERT INTO users (email, password_hash, first_name, last_name, phone, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, NOW(), NOW())
       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), is_active = 1, updated_at = NOW()`,
      [email, hash, first, last, phone]
    );
    const [[u]] = await conn.query("SELECT id FROM users WHERE email = ?", [email]);
    const [[r]] = await conn.query("SELECT id FROM roles WHERE name = ?", [roleName]);
    await conn.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [u.id, r.id]);
    for (const p of perms) {
      const [[pr]] = await conn.query("SELECT id FROM permissions WHERE name = ?", [p]);
      if (pr) await conn.execute("INSERT IGNORE INTO user_permissions (user_id, permission_id) VALUES (?, ?)", [u.id, pr.id]);
    }
    if (createCustomerRow) {
      await conn.execute(
        `INSERT INTO customers (user_id, email, phone, first_name, last_name, is_guest, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, NOW(), NOW())
         ON DUPLICATE KEY UPDATE email = VALUES(email), phone = VALUES(phone), updated_at = NOW()`,
        [u.id, email, phone, first, last]
      );
    }
  }

  const suf = String(Date.now()).slice(-7);
  await upsertUser(process.env.TEST_CUST_EMAIL, process.env.TEST_CUST_PASSWORD, "Phase3", "Customer", "981" + suf, "ROLE_CUSTOMER", [], true);
  await upsertUser(process.env.TEST_ADMIN_EMAIL, process.env.TEST_ADMIN_PASSWORD, "Phase3", "Admin", "982" + suf, "ROLE_SUPER_ADMIN", [], false);
  await upsertUser(process.env.TEST_STAFF_EMAIL, process.env.TEST_STAFF_PASSWORD, "Phase3", "Staff", "983" + suf, "ROLE_STAFF_ADMIN", ["PRODUCT_VIEW"], false);

  // Ensure at least 2 active non-archived in-stock products exist for real-API tests
  const [[prodCnt]] = await conn.query(
    "SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1 AND (is_archived = 0 OR is_archived IS NULL)"
  );
  if (Number(prodCnt.cnt) < 2) {
    await conn.execute(
      `INSERT IGNORE INTO brands (name, slug, is_active) VALUES ('Phase3 TestBrand', 'phase3-testbrand', 1)`
    );
    await conn.execute(
      `INSERT IGNORE INTO categories (name, slug, is_active) VALUES ('Phase3 Dog Food', 'phase3-dog-food', 1)`
    );
    const [[brand]] = await conn.query("SELECT id FROM brands WHERE is_active = 1 LIMIT 1");
    const [[cat]] = await conn.query("SELECT id FROM categories WHERE is_active = 1 LIMIT 1");

    for (const idx of [1, 2]) {
      const sku = `P3-SYNTH-${idx}`;
      const slug = `phase3-synthetic-product-${idx}`;
      await conn.execute(
        `INSERT IGNORE INTO products (brand_id, category_id, name, slug, description, sku, base_price, discounted_price, pet_type, life_stage, product_type, is_active, is_featured)
         VALUES (?, ?, ?, ?, 'Synthetic Phase 3 test product', ?, 500.00, 450.00, 'Dog', 'Adult', 'Food', 1, 1)`,
        [brand.id, cat.id, `Phase 3 Synthetic Product ${idx}`, slug, sku]
      );
      const [[prod]] = await conn.query("SELECT id FROM products WHERE sku = ?", [sku]);
      const [[inv]] = await conn.query("SELECT id FROM inventory WHERE product_id = ? AND variant_id IS NULL LIMIT 1", [prod.id]);
      if (!inv) {
        await conn.execute(
          "INSERT INTO inventory (product_id, variant_id, current_stock, reserved_stock, low_stock_threshold) VALUES (?, NULL, 25, 0, 5)",
          [prod.id]
        );
      }
    }
  }

  await conn.end();
  console.log("Synthetic Phase 3 users & catalog verified.");
})().catch(e => { console.error(e); process.exit(1); });
'@
    $SeedScript | node
    if ($LASTEXITCODE -ne 0) { throw "Synthetic user seeding failed" }

    Write-Host "[3/5] Starting local nextjs-backend on port 8080..." -ForegroundColor Yellow
    Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
        Write-Host "Stopping existing process on port 8080 (PID $($_.OwningProcess))..." -ForegroundColor Yellow
        Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 1
    $BackendProc = Start-Process -FilePath "npx.cmd" -ArgumentList "next", "dev", "-p", "8080" -WorkingDirectory $BackendDir -PassThru -NoNewWindow

    $Ready = $false
    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Seconds 2
        try {
            $Resp = Invoke-WebRequest -Uri "http://127.0.0.1:8080/api/v1/products?size=1" -UseBasicParsing -TimeoutSec 3
            if ($Resp.StatusCode -eq 200) {
                $Ready = $true
                break
            }
        } catch {
            # keep waiting
        }
    }
    if (-not $Ready) {
        throw "Backend failed to become ready on http://127.0.0.1:8080 within 90s."
    }

    Write-Host "[4/6] Running backend unit, security, MySQL integration & E2E tests..." -ForegroundColor Yellow
    npm run test:unit; if ($LASTEXITCODE -ne 0) { throw "test:unit failed" }
    node --import tsx --test tests/inventory-expiry-mysql.test.ts; if ($LASTEXITCODE -ne 0) { throw "inventory-expiry-mysql failed" }
    node --import tsx --test tests/security.test.ts tests/security-hardening.test.ts tests/security.audit.test.ts; if ($LASTEXITCODE -ne 0) { throw "security tests failed" }
    npm run test:integration; if ($LASTEXITCODE -ne 0) { throw "test:integration failed" }
    npm run test:integration:p3; if ($LASTEXITCODE -ne 0) { throw "test:integration:p3 failed" }
    npm run test:integration:p4; if ($LASTEXITCODE -ne 0) { throw "test:integration:p4 failed" }
    npm run test:e2e; if ($LASTEXITCODE -ne 0) { throw "test:e2e failed" }
    Pop-Location

    Write-Host "[5/6] Running real-API Playwright tests..." -ForegroundColor Yellow
    Push-Location $E2EDir
    npx playwright test tests/real-api.spec.ts --project=chromium-desktop
    if ($LASTEXITCODE -ne 0) { throw "real-api.spec.ts failed with exit code $LASTEXITCODE" }

    Write-Host "[6/6] Running mocked Playwright suite (23 tests)..." -ForegroundColor Yellow
    Remove-Item Env:\REAL_API_E2E -ErrorAction SilentlyContinue
    npx playwright test
    if ($LASTEXITCODE -ne 0) { throw "mocked playwright suite failed with exit code $LASTEXITCODE" }
    Pop-Location
}
finally {
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Write-Host "Stopping local nextjs-backend tree (PID $($BackendProc.Id))..." -ForegroundColor Gray
        cmd /c "taskkill /PID $($BackendProc.Id) /T /F >nul 2>&1"
    }
    if ($Bstr -ne [IntPtr]::Zero) {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)
    }
    $PlainPwd = ""
    foreach ($VarName in @("DATABASE_URL", "DB_PASSWORD", "JWT_SECRET", "REAL_API_E2E", "MIGRATIONS_DIR", "APP_CORS_ALLOWED_ORIGINS", "TEST_CUST_EMAIL", "TEST_CUST_PASSWORD", "TEST_ADMIN_EMAIL", "TEST_ADMIN_PASSWORD", "TEST_STAFF_EMAIL", "TEST_STAFF_PASSWORD")) {
        Remove-Item "Env:\$VarName" -ErrorAction SilentlyContinue
    }
}
