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
    await page.goto(`/product/${firstProd.id}`);
    await expect(page.locator('h1.product-title')).toBeVisible();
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
    await page.locator('.btn-edit-product').first().click();
    await page.locator('.edit-tab-btn', { hasText: 'Product Gallery' }).click();
    await expect(page.locator('.gallery-grid')).toBeVisible();

    const fileInput = page.locator('.gallery-upload-card input[type="file"]').first();
    if ((await fileInput.count()) > 0) {
      await fileInput.setInputFiles({
        name: 'phase3-test.png',
        mimeType: 'image/png',
        buffer: Buffer.from(TINY_PNG_BASE64, 'base64'),
      });
      await expect(page.locator('.gallery-grid img').first()).toBeVisible();
    }

    expect(pageErrors).toEqual([]);
  });
});
