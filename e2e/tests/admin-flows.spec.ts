import { test, expect, Page } from '@playwright/test';

const ADMIN_BASE = 'http://127.0.0.1:4322';

function makeTestJwt(role = 'ROLE_SUPER_ADMIN', permissions: string[] = []) {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({ sub: 'admin@novapetzlife.com', role, permissions, exp: futureExp })
  ).toString('base64url');
  return `${h}.${p}.sig`;
}

async function mockAdminApi(page: Page, options: { role?: string; permissions?: string[] } = {}) {
  const role = options.role || 'ROLE_SUPER_ADMIN';
  const permissions = options.permissions || [];
  let productName = 'Test Admin Product';

  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();

    if (url.includes('/auth/login') && method === 'POST') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            token: makeTestJwt(role, permissions),
            id: 1,
            firstName: 'Admin',
            lastName: 'User',
            email: 'admin@novapetzlife.com',
            roles: [role],
            permissions,
          },
        },
      });
    }
    if (url.includes('/auth/ping')) {
      return route.fulfill({ json: { success: true, data: { ok: true } } });
    }
    if (url.includes('/admin/dashboard') || url.includes('/admin/analytics')) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            totalOrders: 12,
            totalRevenue: 15400,
            totalCustomers: 8,
            lowStockCount: 1,
            recentOrders: [],
          },
        },
      });
    }
    if (url.includes('/admin/categories')) {
      return route.fulfill({ json: { success: true, data: [{ id: 1, name: 'Dog Food', slug: 'dog-food' }] } });
    }
    if (url.includes('/admin/brands')) {
      return route.fulfill({ json: { success: true, data: [{ id: 1, name: 'TestBrand', slug: 'testbrand' }] } });
    }
    if (url.includes('/admin/tax/configurations')) {
      return route.fulfill({ json: { success: true, data: [] } });
    }
    if (url.includes('/admin/products/101/variants')) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            hasVariants: true,
            attributes: [{ name: 'Flavour', values: ['Chicken'] }],
            variants: [
              { id: 201, sku: 'ADM-V1', variantName: 'Chicken', attributes: { Flavour: 'Chicken' }, mrp: 600, sellingPrice: 540, stock: 10, isActive: true },
            ],
          },
        },
      });
    }
    if (url.includes('/admin/products/101/images')) {
      return route.fulfill({
        json: {
          success: true,
          data: [
            { id: 1, productId: 101, imageUrl: 'assets/logo.jpeg', altText: 'Front', displayOrder: 0, isPrimary: true },
            { id: 2, productId: 101, imageUrl: 'assets/logo.jpeg', altText: 'Back', displayOrder: 1, isPrimary: false },
          ],
        },
      });
    }
    if (url.includes('/admin/products/101') && method === 'PUT') {
      const body = route.request().postDataJSON() || {};
      if (body.name) productName = body.name;
      return route.fulfill({
        json: {
          success: true,
          data: { id: 101, sku: 'ADM-101', name: productName, brandId: 1, brandName: 'TestBrand', categoryId: 1, categoryName: 'Dog Food', basePrice: 600, discountedPrice: 540, isActive: true, hasVariants: true, images: [] },
        },
      });
    }
    if (url.includes('/admin/products/101') && method === 'GET') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: 101,
            sku: 'ADM-101',
            name: productName,
            brandId: 1,
            brandName: 'TestBrand',
            categoryId: 1,
            categoryName: 'Dog Food',
            petType: 'Dog',
            basePrice: 600,
            discountedPrice: 540,
            isActive: true,
            hasVariants: true,
            images: [
              { id: 1, productId: 101, imageUrl: 'assets/logo.jpeg', altText: 'Front', displayOrder: 0, isPrimary: true },
              { id: 2, productId: 101, imageUrl: 'assets/logo.jpeg', altText: 'Back', displayOrder: 1, isPrimary: false },
            ],
            variants: [{ id: 201, sku: 'ADM-V1', variantName: 'Chicken', mrp: 600, sellingPrice: 540, stock: 10, isActive: true }],
          },
        },
      });
    }
    if (url.includes('/admin/products')) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            content: [
              {
                id: 101,
                sku: 'ADM-101',
                name: productName,
                brandId: 1,
                brandName: 'TestBrand',
                categoryId: 1,
                categoryName: 'Dog Food',
                petType: 'Dog',
                basePrice: 600,
                discountedPrice: 540,
                isActive: true,
                isArchived: false,
                hasVariants: true,
                variants: [{ id: 201 }],
              },
            ],
            page: 0,
            size: 10,
            totalElements: 1,
          },
        },
      });
    }
    if (url.includes('/admin/inventory/adjust') && method === 'POST') {
      const body = route.request().postDataJSON() || {};
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: body.inventoryId || 1,
            minThreshold: body.minThreshold,
            criticalThreshold: body.criticalThreshold,
          },
        },
      });
    }
    if (url.includes('/admin/inventory')) {
      return route.fulfill({
        json: {
          success: true,
          data: [
            {
              id: 501,
              productId: 101,
              productName: 'Mock Batch Product',
              sku: 'MOCK-B-501',
              availableStock: 12,
              reservedStock: 2,
              minThreshold: 5,
              criticalThreshold: 2,
              expiryTrackingEnabled: true,
              status: 'IN_STOCK',
              isActive: true,
            },
          ],
        },
      });
    }
    if (url.includes('/admin/orders')) {
      return route.fulfill({ json: { success: true, data: { content: [], totalElements: 0 } } });
    }
    return route.fulfill({ json: { success: true, data: [] } });
  });
}

test.describe('Admin Portal Browser E2E & Responsive Audit', () => {
  test('Admin login, Products listing, Unified Edit Product modal (Basic, Pricing/Variants, Gallery) & save', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await mockAdminApi(page);

    await page.goto(`${ADMIN_BASE}/login`);
    await page.locator('#identifier').fill('admin@novapetzlife.com');
    await page.locator('#password').fill('TestAdmin@123');
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(`${ADMIN_BASE}/products`);
    await expect(page.locator('table.data-table')).toContainText('Test Admin Product');
    await page.screenshot({ path: 'test-results/screenshots/admin-products-1440px.png', fullPage: false });

    // Open Unified Edit Product modal
    await page.locator('.btn-edit-product').first().click();
    await expect(page.locator('.edit-product-modal-card')).toBeVisible();

    // Edit Product Name in Basic Information
    await page.locator('input[name="editName"]').fill('Updated Admin Product Name');
    await expect(page.locator('.unsaved-pill')).toBeVisible();

    // Switch across Pricing & Variants and Product Gallery tabs
    await page.locator('.edit-tab-btn', { hasText: 'Pricing & Variants' }).click();
    await expect(page.locator('.edit-variants-section')).toBeVisible();
    await page.locator('.edit-tab-btn', { hasText: 'Product Gallery' }).click();
    await expect(page.locator('.gallery-grid')).toBeVisible();

    // Save unified changes
    await page.locator('.edit-product-footer .btn-primary').click();
    await expect(page.locator('.edit-product-body')).toContainText('updated successfully');

    // Navigate to Inventory & Orders
    await page.goto(`${ADMIN_BASE}/inventory`);
    await expect(page).toHaveURL(/\/inventory/);
    await page.goto(`${ADMIN_BASE}/orders`);
    await expect(page).toHaveURL(/\/orders/);

    expect(pageErrors).toEqual([]);
  });

  test('Staff without PRODUCT_EDIT permission sees View Only in Products table', async ({ page }) => {
    await mockAdminApi(page, { role: 'ROLE_STAFF_ADMIN', permissions: ['PRODUCT_VIEW'] });

    await page.goto(`${ADMIN_BASE}/login`);
    await page.locator('#identifier').fill('staff@novapetzlife.com');
    await page.locator('#password').fill('TestStaff@123');
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(`${ADMIN_BASE}/products`);
    await expect(page.locator('.btn-edit-product')).toHaveCount(0);
    await expect(page.locator('table.data-table')).toContainText('View Only');
  });

  test('Admin mobile responsive layout (375px): Unified Edit Product modal fits viewport cleanly', async ({ page }) => {
    await mockAdminApi(page);
    await page.setViewportSize({ width: 375, height: 812 });

    await page.goto(`${ADMIN_BASE}/login`);
    await page.locator('#identifier').fill('admin@novapetzlife.com');
    await page.locator('#password').fill('TestAdmin@123');
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(`${ADMIN_BASE}/products`);
    await page.locator('.btn-edit-product').first().click();
    await expect(page.locator('.edit-product-modal-card')).toBeVisible();

    const modalBox = await page.locator('.edit-product-modal-card').boundingBox();
    expect(modalBox).not.toBeNull();
    if (modalBox) {
      expect(modalBox.width).toBeLessThanOrEqual(375);
    }
    await page.screenshot({ path: 'test-results/screenshots/admin-edit-modal-375px.png', fullPage: false });
  });

  test('Inventory Thresholds modal enforces critical <= min clamping and hides button for view-only staff', async ({ page, browser }) => {
    let lastPayload: any = null;
    await mockAdminApi(page);
    await page.route('**/api/v1/admin/inventory/adjust', async (route) => {
      lastPayload = route.request().postDataJSON();
      await route.fulfill({
        json: {
          success: true,
          data: { id: 501, minThreshold: lastPayload.minThreshold, criticalThreshold: lastPayload.criticalThreshold },
        },
      });
    });

    await page.goto(`${ADMIN_BASE}/login`);
    await page.locator('#identifier').fill('admin@novapetzlife.com');
    await page.locator('#password').fill('TestAdmin@123');
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(`${ADMIN_BASE}/inventory`);
    const threshBtn = page.locator('table.data-table tbody tr').first().locator('button', { hasText: 'Thresholds' });
    await expect(threshBtn).toBeVisible();
    await threshBtn.click();

    await page.locator('#minThresholdInput').fill('8');
    await page.locator('#criticalThresholdInput').fill('15');
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('#thresholdModalTitle')).toHaveCount(0);

    expect(lastPayload).not.toBeNull();
    expect(lastPayload.minThreshold).toBe(8);
    expect(lastPayload.criticalThreshold).toBe(8); // clamped to minThreshold
    expect(lastPayload.direction).toBeUndefined();
    expect(lastPayload.newStock).toBeUndefined();

    // View-only staff without INVENTORY_EDIT cannot see Thresholds button
    const staffCtx = await browser.newContext();
    const staffPage = await staffCtx.newPage();
    try {
      await mockAdminApi(staffPage, { role: 'ROLE_STAFF_ADMIN', permissions: ['INVENTORY_VIEW'] });
      await staffPage.goto(`${ADMIN_BASE}/login`);
      await staffPage.locator('#identifier').fill('staff@novapetzlife.com');
      await staffPage.locator('#password').fill('TestStaff@123');
      await staffPage.locator('button[type="submit"]').click();
      await expect(staffPage).toHaveURL(/\/dashboard/);

      await staffPage.goto(`${ADMIN_BASE}/inventory`);
      await expect(staffPage.locator('table.data-table tbody tr').first().locator('button', { hasText: 'Thresholds' })).toHaveCount(0);
      await expect(staffPage.locator('table.data-table')).toContainText('View Only');
    } finally {
      await staffCtx.close();
    }
  });
});
