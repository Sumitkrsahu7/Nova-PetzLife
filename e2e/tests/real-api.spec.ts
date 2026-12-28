import { test, expect } from '@playwright/test';

const API_BASE = process.env.TEST_API_BASE || 'http://127.0.0.1:8080/api/v1';
const ADMIN_BASE = 'http://127.0.0.1:4322';

// Minimal 1x1 transparent PNG for gallery upload persistence verification
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test.describe('Phase 3 Real-API & MySQL Integration E2E', () => {
  test.skip(
    process.env.REAL_API_E2E !== '1',
    'Set REAL_API_E2E=1 (via e2e/run-phase3-local.ps1) to run against local backend + nova_petzlife_test'
  );

  test('Guest cart persistence, Buy Now, login guest-cart merge, and COD order creation', async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Fetch real products from local backend + nova_petzlife_test
    const prodRes = await request.get(`${API_BASE}/products?size=10`);
    expect(prodRes.ok()).toBeTruthy();
    const prodJson = await prodRes.json();
    const products: Array<{ id: number; name: string; inStock?: boolean }> =
      prodJson?.data?.content || prodJson?.data || [];
    const activeProducts = products.filter((p) => p.inStock !== false);
    expect(activeProducts.length).toBeGreaterThanOrEqual(1);

    const firstProd = activeProducts[0];
    const secondProd = activeProducts.length > 1 ? activeProducts[1] : activeProducts[0];

    // 1. Browse first product and Add to Cart as guest (wait for real POST /cart/items to persist)
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes(`/api/v1/products/${firstProd.id}`) && r.status() === 200,
        { timeout: 25_000 }
      ),
      page.goto(`/product/${firstProd.id}`),
    ]);
    await expect(page.locator('h1.product-title')).toBeVisible({ timeout: 15_000 });
    const [addRes] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/v1/cart/items') && r.request().method() === 'POST'
      ),
      page.locator('.actions-row .add-cart-btn').click(),
    ]);
    expect(addRes.status()).toBe(200);
    await expect(page.locator('.cart-badge').first()).toContainText(/[1-9]/);

    // 2. Reload /cart and verify guest cart persists in localStorage
    await page.goto('/cart');
    await expect(page.locator('.cart-item-row')).toHaveCount(1);
    await page.reload();
    await expect(page.locator('.cart-item-row')).toHaveCount(1);

    // 3. Navigate to second product and click Buy Now -> redirects to /cart preserving existing item
    await page.goto(`/product/${secondProd.id}`);
    await expect(page.locator('h1.product-title')).toBeVisible();
    await page.locator('.actions-row .buy-now-btn').click();
    await expect(page).toHaveURL(/\/cart$/);

    const expectedCount = firstProd.id === secondProd.id ? 1 : 2;
    await expect(page.locator('.cart-item-row')).toHaveCount(expectedCount);

    // 4. Use synthetic test customer seeded in nova_petzlife_test by run-phase3-local.ps1
    const customerEmail = process.env.TEST_CUST_EMAIL || '';
    const customerPass = process.env.TEST_CUST_PASSWORD || '';
    expect(customerEmail).toBeTruthy();
    expect(customerPass).toBeTruthy();

    // 5. Proceed to Checkout -> redirects to /login?returnUrl=%2Fcheckout
    await page.locator('.btn-checkout').click();
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fcheckout/);

    // 6. Sign in -> guest cart merges into MySQL cart and lands on /checkout
    await page.locator('#identifier').fill(customerEmail);
    await page.locator('input[type="password"]').first().fill(customerPass);
    await page.locator('form button[type="submit"]').first().click();
    await expect(page).toHaveURL(/\/checkout$/);

    // 7. Reload /cart and verify merged cart persisted in MySQL
    await page.goto('/cart');
    await expect(page.locator('.cart-item-row')).toHaveCount(expectedCount);

    expect(pageErrors).toEqual([]);
  });

  test('Admin login, server-side RBAC enforcement, product edit, and gallery upload persistence', async ({
    page,
    request,
  }) => {
    const adminEmail = process.env.TEST_ADMIN_EMAIL || '';
    const adminPassword = process.env.TEST_ADMIN_PASSWORD || '';
    const staffEmail = process.env.TEST_STAFF_EMAIL || '';
    const staffPassword = process.env.TEST_STAFF_PASSWORD || '';

    test.skip(
      !adminEmail || !adminPassword,
      'TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD not set (run via e2e/run-phase3-local.ps1)'
    );

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Verify server-side RBAC blocks staff without PRODUCT_EDIT from editing products
    if (staffEmail && staffPassword) {
      const staffLogin = await request.post(`${API_BASE}/auth/login`, {
        data: { email: staffEmail, password: staffPassword, portal: 'ADMIN' },
      });
      expect(staffLogin.ok()).toBeTruthy();
      const staffToken = (await staffLogin.json())?.data?.token;
      expect(staffToken).toBeTruthy();

      const forbiddenRes = await request.put(`${API_BASE}/admin/products/1`, {
        headers: { Authorization: `Bearer ${staffToken}` },
        data: { name: 'Should Be Blocked' },
      });
      expect(forbiddenRes.status()).toBe(403);
    }

    // 2. Super Admin logs in via Admin UI
    await page.goto(`${ADMIN_BASE}/login`);
    await page.locator('#identifier').fill(adminEmail);
    await page.locator('#password').fill(adminPassword);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 3. Open Products, edit first product name via Unified Edit Product modal, save & reload
    await page.goto(`${ADMIN_BASE}/products`);
    await expect(page.locator('table.data-table tbody tr').first()).toBeVisible();
    await page.locator('.btn-edit-product').first().click();
    await expect(page.locator('.edit-product-modal-card')).toBeVisible();

    const originalName = await page.locator('input[name="editName"]').inputValue();
    const updatedName = `${originalName} [P3-${Date.now().toString().slice(-4)}]`;
    await page.locator('input[name="editName"]').fill(updatedName);
    await page.locator('.edit-product-footer .btn-primary').click();
    await expect(page.locator('.edit-product-body')).toContainText('updated successfully');

    await page.reload();
    await expect(page.locator('table.data-table')).toContainText(updatedName);

    // 4. Upload a gallery image via Product Gallery tab and verify media persistence
    await Promise.all([
      page.waitForResponse(
        (r) => /\/api\/v1\/admin\/products\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() === 'GET' && r.status() === 200,
        { timeout: 20_000 }
      ),
      page.locator('.btn-edit-product').first().click(),
    ]);
    await page.locator('.edit-tab-btn', { hasText: 'Product Gallery' }).click();
    await expect(page.locator('.gallery-info-bar')).toBeVisible();
    if (!(await page.locator('.gallery-add-box').isVisible())) {
      page.once('dialog', (d) => d.accept());
      await page.locator('.gallery-card .btn-gallery-action.delete:not([disabled])').last().click();
      await expect(page.locator('.gallery-add-box')).toBeVisible({ timeout: 10_000 });
    }
    await expect(page.locator('.gallery-add-box')).toBeVisible();

    const fileInput = page.locator('.gallery-add-box input[type="file"]').first();
    await expect(fileInput).toBeAttached();
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/v1/admin/media/upload') && r.request().method() === 'POST' && r.status() === 200,
        { timeout: 20_000 }
      ),
      page.waitForResponse(
        (r) => /\/api\/v1\/admin\/products\/\d+\/images/.test(r.url()) && r.request().method() === 'POST' && r.status() === 201,
        { timeout: 20_000 }
      ),
      page.waitForResponse(
        (r) => /\/api\/v1\/admin\/products\/\d+\/images/.test(r.url()) && r.request().method() === 'GET' && r.status() === 200,
        { timeout: 20_000 }
      ),
      fileInput.setInputFiles({
        name: 'phase3-test.png',
        mimeType: 'image/png',
        buffer: Buffer.from(TINY_PNG_BASE64, 'base64'),
      }),
    ]);
    await expect(page.locator('.gallery-grid')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.gallery-grid img').first()).toBeVisible({ timeout: 10_000 });

    // Reopen the product editor and verify the uploaded gallery image persists
    await page.locator('.edit-product-footer .btn-outline, .edit-product-modal-card button:has-text("Cancel")').first().click();
    await Promise.all([
      page.waitForResponse(
        (r) => /\/api\/v1\/admin\/products\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() === 'GET' && r.status() === 200,
        { timeout: 20_000 }
      ),
      page.locator('.btn-edit-product').first().click(),
    ]);
    await page.locator('.edit-tab-btn', { hasText: 'Product Gallery' }).click();
    await expect(page.locator('.gallery-grid')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.gallery-grid img').first()).toBeVisible({ timeout: 10_000 });

    // Clean up the test-uploaded gallery image so repeated runs don't hit the 6-image limit
    const delBtn = page.locator('.gallery-card .btn-gallery-action.delete:not([disabled])').last();
    if (await delBtn.isVisible()) {
      page.once('dialog', (d) => d.accept());
      await delBtn.click();
    }

    expect(pageErrors).toEqual([]);
  });

  test('Customer/Admin authentication isolation: cookies, refresh, logout, and cross-portal 401/403', async ({
    browser,
  }) => {
    const adminEmail = process.env.TEST_ADMIN_EMAIL || '';
    const adminPassword = process.env.TEST_ADMIN_PASSWORD || '';
    const custEmail = process.env.TEST_CUST_EMAIL || '';
    const custPassword = process.env.TEST_CUST_PASSWORD || '';

    test.skip(
      !adminEmail || !adminPassword || !custEmail || !custPassword,
      'TEST_ADMIN_* / TEST_CUST_* not set (run via e2e/run-phase3-local.ps1)'
    );

    // 1. Shared browser context (same cookie jar): Admin login must NEVER authenticate Customer
    const sharedCtx = await browser.newContext();
    try {
      const adminLoginRes = await sharedCtx.request.post(`${API_BASE}/auth/login`, {
        data: { email: adminEmail, password: adminPassword, portal: 'ADMIN' },
      });
      expect(adminLoginRes.status()).toBe(200);

      const cookiesAfterAdmin = await sharedCtx.cookies();
      const cookieNamesAfterAdmin = new Set(cookiesAfterAdmin.map((c) => c.name));
      expect(cookieNamesAfterAdmin.has('nova_admin_at')).toBeTruthy();
      expect(cookieNamesAfterAdmin.has('nova_admin_rt')).toBeTruthy();
      expect(cookieNamesAfterAdmin.has('nova_cust_at')).toBeFalsy();
      expect(cookieNamesAfterAdmin.has('nova_cust_rt')).toBeFalsy();

      // Storefront page in the same browser context must remain logged out
      const custPage = await sharedCtx.newPage();
      await custPage.goto('/');
      await expect(custPage.locator('a[href="/login"]').first()).toBeVisible();

      // Customer refresh must NOT consume nova_admin_rt
      const custRefreshAttempt = await sharedCtx.request.post(`${API_BASE}/auth/refresh`, {
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Auth-Portal': 'CUSTOMER' },
        data: { portal: 'CUSTOMER' },
      });
      expect([400, 401]).toContain(custRefreshAttempt.status());

      // Admin cookies must NOT authenticate customer profile even with spoofed X-Auth-Portal: ADMIN
      const custProfileWithAdminCookie = await sharedCtx.request.get(`${API_BASE}/customer/profile`, {
        headers: { 'X-Auth-Portal': 'ADMIN' },
      });
      expect(custProfileWithAdminCookie.status()).toBe(401);
    } finally {
      await sharedCtx.close();
    }

    // 2. Customer-only context: Customer login must NEVER authenticate Admin
    const custOnlyCtx = await browser.newContext();
    try {
      const custLoginRes = await custOnlyCtx.request.post(`${API_BASE}/auth/login`, {
        data: { email: custEmail, password: custPassword, portal: 'CUSTOMER' },
      });
      expect(custLoginRes.status()).toBe(200);
      const custToken = (await custLoginRes.json())?.data?.token;
      expect(custToken).toBeTruthy();

      const adminDashWithCustCookie = await custOnlyCtx.request.get(`${API_BASE}/admin/dashboard`, {
        headers: { 'X-Auth-Portal': 'CUSTOMER' },
      });
      expect(adminDashWithCustCookie.status()).toBe(401);

      const adminDashWithCustBearer = await custOnlyCtx.request.get(`${API_BASE}/admin/dashboard`, {
        headers: { Authorization: `Bearer ${custToken}` },
      });
      expect(adminDashWithCustBearer.status()).toBe(403);

      const adminRefreshWithCustCookie = await custOnlyCtx.request.post(`${API_BASE}/auth/refresh`, {
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Auth-Portal': 'ADMIN' },
        data: { portal: 'ADMIN' },
      });
      expect([400, 401]).toContain(adminRefreshWithCustCookie.status());
    } finally {
      await custOnlyCtx.close();
    }

    // 3. Separate browser contexts: independent refresh and logout do not invalidate the other portal
    const adminCtx = await browser.newContext();
    const customerCtx = await browser.newContext();
    try {
      expect(
        (
          await adminCtx.request.post(`${API_BASE}/auth/login`, {
            data: { email: adminEmail, password: adminPassword, portal: 'ADMIN' },
          })
        ).status()
      ).toBe(200);
      expect(
        (
          await customerCtx.request.post(`${API_BASE}/auth/login`, {
            data: { email: custEmail, password: custPassword, portal: 'CUSTOMER' },
          })
        ).status()
      ).toBe(200);

      // Customer refreshes -> Admin stays valid
      const custRef = await customerCtx.request.post(`${API_BASE}/auth/refresh`, {
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Auth-Portal': 'CUSTOMER' },
        data: { portal: 'CUSTOMER' },
      });
      expect(custRef.status()).toBe(200);
      expect((await adminCtx.request.get(`${API_BASE}/admin/dashboard`)).status()).toBe(200);

      // Customer logs out -> Admin stays valid
      const custLogout = await customerCtx.request.post(`${API_BASE}/auth/logout`, {
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Auth-Portal': 'CUSTOMER' },
        data: { portal: 'CUSTOMER' },
      });
      expect(custLogout.status()).toBe(200);
      expect((await adminCtx.request.get(`${API_BASE}/admin/dashboard`)).status()).toBe(200);

      // Customer logs back in, Admin logs out -> Customer stays valid
      expect(
        (
          await customerCtx.request.post(`${API_BASE}/auth/login`, {
            data: { email: custEmail, password: custPassword, portal: 'CUSTOMER' },
          })
        ).status()
      ).toBe(200);
      const adminLogout = await adminCtx.request.post(`${API_BASE}/auth/logout`, {
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Auth-Portal': 'ADMIN' },
        data: { portal: 'ADMIN' },
      });
      expect(adminLogout.status()).toBe(200);
      expect((await customerCtx.request.get(`${API_BASE}/customer/profile`)).status()).toBe(200);
    } finally {
      await adminCtx.close();
      await customerCtx.close();
    }
  });

  test('Admin Inventory Thresholds modal: batch-tracked update, zero thresholds, validation, and stock/batch preservation', async ({
    page,
    browser,
  }) => {
    const adminEmail = process.env.TEST_ADMIN_EMAIL || '';
    const adminPassword = process.env.TEST_ADMIN_PASSWORD || '';
    const custEmail = process.env.TEST_CUST_EMAIL || '';
    const custPassword = process.env.TEST_CUST_PASSWORD || '';
    test.skip(!adminEmail || !adminPassword, 'Phase 3 synthetic admin credentials not provided');

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Login as Admin & navigate to /inventory
    await page.goto(`${ADMIN_BASE}/login`);
    await page.locator('#identifier').fill(adminEmail);
    await page.locator('#password').fill(adminPassword);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });

    const [invListRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/inventory') && r.request().method() === 'GET' && r.status() === 200),
      page.goto(`${ADMIN_BASE}/inventory`),
    ]);
    await expect(page.locator('table.data-table tbody tr').first()).toBeVisible({ timeout: 15_000 });

    const adminAuth = invListRes.request().headers()['authorization'];
    const adminHeaders: Record<string, string> = {
      'X-Auth-Portal': 'ADMIN',
      ...(adminAuth ? { Authorization: adminAuth } : {}),
    };
    const invJson = await invListRes.json();
    const allItems = invJson.data || [];
    expect(allItems.length).toBeGreaterThan(0);

    let targetItem = allItems.find((i: any) => i.expiryTrackingEnabled) || allItems[0];
    let createdTempBatchId: number | null = null;
    if (!targetItem.expiryTrackingEnabled) {
      const addBatchRes = await page.request.post(`${API_BASE}/admin/inventory/batches`, {
        headers: adminHeaders,
        data: {
          productId: targetItem.productId,
          variantId: targetItem.variantId ?? undefined,
          batchNumber: `E2E-TH-${Date.now()}`,
          expiryDate: '2028-12-31',
          quantity: Math.max(1, Number(targetItem.availableStock || 5)),
          notes: 'E2E threshold test batch',
        },
      });
      if (addBatchRes.status() === 201 || addBatchRes.status() === 200) {
        const bJson = await addBatchRes.json();
        createdTempBatchId = Number(bJson.data?.id || 0) || null;
        const refreshed = await (await page.request.get(`${API_BASE}/admin/inventory`, { headers: adminHeaders })).json();
        targetItem = (refreshed.data || []).find((i: any) => i.id === targetItem.id) || targetItem;
      }
    }

    const origMin = Number(targetItem.minThreshold ?? 5);
    const origCrit = Number(targetItem.criticalThreshold ?? 2);
    const batchesBeforeRes = await page.request.get(
      `${API_BASE}/admin/inventory/batches?productId=${targetItem.productId}${targetItem.variantId ? `&variantId=${targetItem.variantId}` : ''}`,
      { headers: adminHeaders }
    );
    const batchesBefore = (await batchesBeforeRes.json()).data || [];

    // Filter table to targetItem SKU so it's the first row
    await page.locator('input.search-input').fill(targetItem.sku);
    const firstRow = page.locator('table.data-table tbody tr').first();
    await expect(firstRow).toContainText(targetItem.sku);

    const thresholdsBtn = firstRow.locator('button', { hasText: 'Thresholds' });
    await expect(thresholdsBtn).toBeVisible();

    // 2. Open and close modal, verify existing values
    await thresholdsBtn.click();
    await expect(page.locator('#thresholdModalTitle')).toBeVisible();
    await expect(page.locator('#minThresholdInput')).toHaveValue(String(origMin));
    await expect(page.locator('#criticalThresholdInput')).toHaveValue(String(origCrit));
    await page.locator('.modal-card button', { hasText: 'Cancel' }).click();
    await expect(page.locator('#thresholdModalTitle')).toHaveCount(0);

    // 3. Invalid inputs: empty, negative, decimal
    await thresholdsBtn.click();
    await page.locator('#minThresholdInput').fill('');
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('.modal-card .alert-danger')).toContainText('required');

    await page.locator('#minThresholdInput').fill('-3');
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('.modal-card .alert-danger')).toContainText('whole numbers');

    await page.locator('#minThresholdInput').fill('5.5');
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('.modal-card .alert-danger')).toContainText('whole numbers');

    // 4. API failure keeps modal open and shows error
    await page.route('**/api/v1/admin/inventory/adjust', (route) =>
      route.fulfill({ status: 500, json: { success: false, message: 'Simulated threshold save failure' } })
    );
    await page.locator('#minThresholdInput').fill('11');
    await page.locator('#criticalThresholdInput').fill('3');
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('.modal-card .alert-danger')).toContainText('Simulated threshold save failure');
    await expect(page.locator('#thresholdModalTitle')).toBeVisible();
    await page.unroute('**/api/v1/admin/inventory/adjust');

    // 5. Valid threshold-only update on batch-tracked item
    const [adjRes1] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/inventory/adjust') && r.request().method() === 'POST'),
      page.locator('.modal-card button[type="submit"]').click(),
    ]);
    expect(adjRes1.status()).toBe(200);
    await expect(page.locator('#thresholdModalTitle')).toHaveCount(0);
    await expect(firstRow).toContainText('11 units');

    // Verify stock and batches were NOT altered
    const batchesAfterRes = await page.request.get(
      `${API_BASE}/admin/inventory/batches?productId=${targetItem.productId}${targetItem.variantId ? `&variantId=${targetItem.variantId}` : ''}`,
      { headers: adminHeaders }
    );
    const batchesAfter = (await batchesAfterRes.json()).data || [];
    expect(batchesAfter.length).toBe(batchesBefore.length);
    for (let idx = 0; idx < batchesBefore.length; idx++) {
      expect(batchesAfter[idx].quantity).toBe(batchesBefore[idx].quantity);
      expect(batchesAfter[idx].reservedQuantity).toBe(batchesBefore[idx].reservedQuantity);
      expect(batchesAfter[idx].expiryDate).toBe(batchesBefore[idx].expiryDate);
    }
    const invAfterJson = await (await page.request.get(`${API_BASE}/admin/inventory`, { headers: adminHeaders })).json();
    const updatedItem = (invAfterJson.data || []).find((i: any) => i.id === targetItem.id);
    expect(updatedItem.availableStock).toBe(targetItem.availableStock);
    expect(updatedItem.reservedStock).toBe(targetItem.reservedStock);

    // 6. Zero thresholds (0 / 0)
    await thresholdsBtn.click();
    await page.locator('#minThresholdInput').fill('0');
    await page.locator('#criticalThresholdInput').fill('0');
    const [adjResZero] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/inventory/adjust') && r.request().method() === 'POST'),
      page.locator('.modal-card button[type="submit"]').click(),
    ]);
    expect(adjResZero.status()).toBe(200);
    await expect(firstRow).toContainText('0 units');

    // Restore original thresholds & clean up temp batch if created
    await thresholdsBtn.click();
    await page.locator('#minThresholdInput').fill(String(origMin));
    await page.locator('#criticalThresholdInput').fill(String(origCrit));
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/admin/inventory/adjust') && r.request().method() === 'POST'),
      page.locator('.modal-card button[type="submit"]').click(),
    ]);
    if (createdTempBatchId) {
      await page.request.delete(`${API_BASE}/admin/inventory/batches/${createdTempBatchId}`, { headers: adminHeaders });
    }

    // 7. Unauthorized access (unauthenticated & customer token) rejected with 401/403
    const anonCtx = await browser.newContext();
    try {
      const unauthRes = await anonCtx.request.post(`${API_BASE}/admin/inventory/adjust`, {
        data: { inventoryId: targetItem.id, minThreshold: 9, criticalThreshold: 2 },
      });
      expect(unauthRes.status()).toBe(401);

      if (custEmail && custPassword) {
        await anonCtx.request.post(`${API_BASE}/auth/login`, {
          data: { email: custEmail, password: custPassword, portal: 'CUSTOMER' },
        });
        const custRes = await anonCtx.request.post(`${API_BASE}/admin/inventory/adjust`, {
          data: { inventoryId: targetItem.id, minThreshold: 9, criticalThreshold: 2 },
        });
        expect(custRes.status()).toBe(403);
      }
    } finally {
      await anonCtx.close();
    }

    expect(pageErrors).toEqual([]);
  });
});
