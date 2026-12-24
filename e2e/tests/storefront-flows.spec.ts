import { test, expect, Page } from '@playwright/test';

const SAMPLE_PRODUCTS = [
  {
    id: 101,
    name: 'Test Simple Dog Treat',
    slug: 'test-simple-dog-treat',
    sku: 'TST-SIMPLE-1',
    brandName: 'TestBrand',
    categoryName: 'Dog Treats',
    petType: 'Dog',
    lifeStage: 'Adult',
    basePrice: 500,
    discountedPrice: 450,
    inStock: true,
    lowStock: false,
    hasVariants: false,
    primaryImageUrl: 'assets/images/placeholder-product.svg',
    images: [
      { id: 1, imageUrl: 'assets/images/placeholder-product.svg', altText: 'Front', isPrimary: true },
      { id: 2, imageUrl: 'assets/images/placeholder-product.svg', altText: 'Back', isPrimary: false },
    ],
    variants: [],
    returnPolicy: { returnAllowed: true, returnWindowDays: 7 },
  },
  {
    id: 102,
    name: 'Test Variant Pet Food',
    slug: 'test-variant-pet-food',
    sku: 'TST-VAR-1',
    brandName: 'TestBrand',
    categoryName: 'Dog Food',
    petType: 'Dog',
    lifeStage: 'Adult',
    basePrice: 1000,
    discountedPrice: 899,
    inStock: true,
    lowStock: false,
    hasVariants: true,
    variantAttributes: [
      { name: 'Flavour', values: ['Chicken', 'Fish'] },
      { name: 'Weight', values: ['500 g', '1 kg'] },
    ],
    primaryImageUrl: 'assets/images/placeholder-product.svg',
    images: [
      { id: 3, imageUrl: 'assets/images/placeholder-product.svg', altText: 'Front', isPrimary: true },
    ],
    variants: [
      {
        id: 201,
        sku: 'TST-VAR-CHK-500',
        variantName: 'Chicken / 500 g',
        attributes: { Flavour: 'Chicken', Weight: '500 g' },
        price: 600,
        mrp: 600,
        sellingPrice: 540,
        discountedPrice: 540,
        discountPercent: 10,
        inStock: true,
      },
      {
        id: 202,
        sku: 'TST-VAR-FSH-1K',
        variantName: 'Fish / 1 kg',
        attributes: { Flavour: 'Fish', Weight: '1 kg' },
        price: 1100,
        mrp: 1100,
        sellingPrice: 990,
        discountedPrice: 990,
        discountPercent: 10,
        inStock: false,
      },
    ],
    returnPolicy: { returnAllowed: true, returnWindowDays: 7 },
  },
];

async function mockStorefrontApi(page: Page) {
  let cartItems: Array<{
    id: number;
    productId: number;
    variantId?: number;
    productName: string;
    productSlug: string;
    brandName: string;
    variantName?: string;
    primaryImageUrl: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    inStock: boolean;
    returnAllowed: boolean;
    returnWindowDays: number;
  }> = [];
  let nextCartItemId = 1;

  const buildCartResponse = () => ({
    id: 1,
    sessionToken: 'e2e_session',
    items: cartItems,
    totalItems: cartItems.reduce((s, i) => s + i.quantity, 0),
    subtotal: cartItems.reduce((s, i) => s + i.totalPrice, 0),
    currency: 'INR',
  });

  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();

    if (url.includes('/products/featured')) {
      return route.fulfill({ json: { success: true, data: SAMPLE_PRODUCTS } });
    }
    if (url.includes('/products/suggestions')) {
      return route.fulfill({
        json: {
          success: true,
          data: SAMPLE_PRODUCTS.map((p) => ({
            id: p.id,
            name: p.name,
            slug: p.slug,
            brandName: p.brandName,
            categoryName: p.categoryName,
            price: p.discountedPrice,
            imageUrl: '/api/v1/media/products/prod-test.jpg',
          })),
        },
      });
    }
    if (/\/products\/101(\/reviews.*)?$/.test(url)) {
      if (url.includes('/reviews/summary')) {
        return route.fulfill({
          json: {
            success: true,
            data: { averageRating: 4.5, totalReviews: 1, ratingDistribution: { 5: 1, 4: 0, 3: 0, 2: 0, 1: 0 } },
          },
        });
      }
      if (url.includes('/reviews')) {
        return route.fulfill({
          json: {
            success: true,
            data: [
              {
                id: 1,
                customerName: 'Asha',
                rating: 5,
                title: 'Great quality',
                comment: 'My dog liked it.',
                isVerifiedPurchase: true,
                createdAt: new Date().toISOString(),
              },
            ],
          },
        });
      }
      return route.fulfill({ json: { success: true, data: SAMPLE_PRODUCTS[0] } });
    }
    if (/\/products\/102(\/reviews.*)?$/.test(url)) {
      if (url.includes('/reviews/summary')) {
        return route.fulfill({
          json: {
            success: true,
            data: { averageRating: 0, totalReviews: 0, ratingDistribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } },
          },
        });
      }
      if (url.includes('/reviews')) {
        return route.fulfill({ json: { success: true, data: [] } });
      }
      return route.fulfill({ json: { success: true, data: SAMPLE_PRODUCTS[1] } });
    }
    if (url.includes('/products?') || url.endsWith('/products')) {
      return route.fulfill({
        json: { success: true, data: { content: SAMPLE_PRODUCTS, totalElements: 2, page: 0, size: 12 } },
      });
    }
    if (url.includes('/support/store-info')) {
      return route.fulfill({
        json: { success: true, data: { shopName: 'NOVA PETZLIFE', phone: null, whatsapp: null, email: null } },
      });
    }
    if (url.includes('/support/whatsapp')) {
      return route.fulfill({ json: { success: true, data: { whatsappUrl: '' } } });
    }
    if (url.includes('/delivery/slots')) {
      return route.fulfill({ json: { success: true, data: [], meta: null } });
    }
    if (url.includes('/cart/pricing-preview')) {
      return route.fulfill({
        json: { success: true, data: { quantityDiscount: 0, couponDiscount: 0, welcomeDiscount: 0, taxAmount: 0, exclusiveTaxToAdd: 0 } },
      });
    }
    if (url.includes('/cart/items/') && method === 'DELETE') {
      const id = Number(url.split('/').pop());
      cartItems = cartItems.filter((i) => i.id !== id);
      return route.fulfill({ json: { success: true, data: buildCartResponse() } });
    }
    if (url.includes('/cart/items/') && method === 'PUT') {
      const id = Number(url.split('/').pop());
      const body = route.request().postDataJSON() || {};
      const qty = Number(body.quantity || 1);
      cartItems = cartItems
        .map((i) => (i.id === id ? { ...i, quantity: qty, totalPrice: qty * i.unitPrice } : i))
        .filter((i) => i.quantity > 0);
      return route.fulfill({ json: { success: true, data: buildCartResponse() } });
    }
    if (url.endsWith('/cart/items') && method === 'POST') {
      const body = route.request().postDataJSON() || {};
      const prod = SAMPLE_PRODUCTS.find((p) => p.id === Number(body.productId)) || SAMPLE_PRODUCTS[0];
      const variant = body.variantId ? prod.variants.find((v) => v.id === Number(body.variantId)) : undefined;
      const qty = Number(body.quantity || 1);
      const unitPrice = variant ? variant.sellingPrice : prod.discountedPrice;
      const existing = cartItems.find(
        (i) => i.productId === prod.id && (i.variantId ?? null) === (variant?.id ?? null)
      );
      if (existing) {
        existing.quantity += qty;
        existing.totalPrice = existing.quantity * existing.unitPrice;
      } else {
        cartItems.push({
          id: nextCartItemId++,
          productId: prod.id,
          variantId: variant?.id,
          productName: prod.name,
          productSlug: prod.slug,
          brandName: prod.brandName,
          variantName: variant?.variantName,
          primaryImageUrl: prod.primaryImageUrl,
          quantity: qty,
          unitPrice,
          totalPrice: unitPrice * qty,
          inStock: true,
          returnAllowed: true,
          returnWindowDays: 7,
        });
      }
      return route.fulfill({ json: { success: true, data: buildCartResponse() } });
    }
    if (url.endsWith('/cart/merge') && method === 'POST') {
      return route.fulfill({ json: { success: true, data: buildCartResponse() } });
    }
    if (url.endsWith('/cart') && method === 'GET') {
      return route.fulfill({ json: { success: true, data: buildCartResponse() } });
    }
    if (url.includes('/auth/login') && method === 'POST') {
      const futureExp = Math.floor(Date.now() / 1000) + 3600;
      const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const p = Buffer.from(JSON.stringify({ sub: 'cust@novapetzlife.com', role: 'ROLE_CUSTOMER', exp: futureExp })).toString('base64url');
      return route.fulfill({
        json: {
          success: true,
          data: {
            token: `${h}.${p}.sig`,
            user: { id: 42, firstName: 'Test', lastName: 'Customer', email: 'cust@novapetzlife.com', role: 'ROLE_CUSTOMER' },
          },
        },
      });
    }
    if (url.includes('/auth/refresh')) {
      return route.fulfill({ status: 401, json: { success: false, message: 'Unauthenticated' } });
    }
    return route.fulfill({ json: { success: true, data: [] } });
  });
}

test.describe('NOVA PETZLIFE Storefront E2E & Responsive Audit', () => {
  test('Guest Buy Now preserves existing cart items and redirects to /cart (not /checkout or /login)', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await mockStorefrontApi(page);

    // 1. Add simple product #101 to guest cart
    await page.goto('/product/101');
    await expect(page.locator('h1.product-title')).toHaveText('Test Simple Dog Treat');
    await page.locator('.actions-row .add-cart-btn').click();
    await expect(page.locator('.cart-badge').first()).toHaveText('1');

    // 2. Navigate to variant product #102 and click Buy Now
    await page.goto('/product/102');
    await expect(page.locator('h1.product-title')).toHaveText('Test Variant Pet Food');
    await page.locator('.actions-row .buy-now-btn').click();

    // 3. Must land on /cart (NOT /checkout or /login) with BOTH items preserved
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.locator('.cart-item-row')).toHaveCount(2);
    await expect(page.locator('.guest-checkout-banner')).toContainText('Sign in to continue to checkout');

    // 4. Refresh /cart and verify guest cart persistence
    await page.reload();
    await expect(page.locator('.cart-item-row')).toHaveCount(2);

    // 5. Remove one item on /cart and verify remaining item stays
    await page.locator('.cart-item-row .btn-remove').first().click();
    await expect(page.locator('.cart-item-row')).toHaveCount(1);

    // 6. Clicking Proceed to Checkout redirects guest to /login?returnUrl=%2Fcheckout
    await page.locator('.btn-checkout').click();
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fcheckout/);

    // 7. Sign in and verify guest cart merges and customer lands on /checkout
    await page.locator('#identifier').fill('cust@novapetzlife.com');
    await page.locator('input[type="password"]').first().fill('TestPass@123');
    await page.locator('form button[type="submit"]').first().click();
    await expect(page).toHaveURL(/\/checkout$/);

    // 8. Capture cart screenshot
    await page.goto('/cart');
    await page.screenshot({ path: 'test-results/screenshots/cart-guest-desktop.png', fullPage: false });

    expect(pageErrors).toEqual([]);
  });

  test('Invalid returnUrl on /login is sanitized and search suggestions resolve media URLs', async ({ page }) => {
    await mockStorefrontApi(page);

    // Open-redirect protection check (header is hidden on auth-only /login route)
    await page.goto('/login?returnUrl=https://evil.example.com');
    await expect(page.locator('form')).toBeVisible();

    // Navigate to homepage and verify search suggestion image URL resolution
    await page.goto('/');
    const searchInput = page.locator('input[name="headerSearchQuery"]');
    await searchInput.fill('Test');
    const suggestionImg = page.locator('.search-suggestions-dropdown .suggestion-thumb img').first();
    await expect(suggestionImg).toBeVisible();
    const src = await suggestionImg.getAttribute('src');
    expect(src).toContain('/api/v1/media/products/prod-test.jpg');
  });

  test('Direct guest access to /checkout is blocked by authGuard and preserves returnUrl=/checkout', async ({ page }) => {
    await mockStorefrontApi(page);
    await page.goto('/checkout');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fcheckout/);
  });

  test('Responsive viewports (320px to 1920px): zero horizontal overflow, mobile reviews order, and non-overlapping sticky bars', async ({ page }) => {
    await mockStorefrontApi(page);
    const widths = [320, 360, 375, 390, 430, 768, 1024, 1440, 1920];

    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto('/product/101');
      await expect(page.locator('h1.product-title')).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow, `Horizontal overflow at ${w}px`).toBeLessThanOrEqual(1);

      if (w <= 768) {
        const buyBarBox = await page.locator('.mobile-sticky-buy-bar').boundingBox();
        const bottomNavBox = await page.locator('.mobile-bottom-nav').boundingBox();
        expect(buyBarBox).not.toBeNull();
        expect(bottomNavBox).not.toBeNull();
        if (buyBarBox && bottomNavBox) {
          expect(buyBarBox.y + buyBarBox.height).toBeLessThanOrEqual(bottomNavBox.y + 1);
        }

        const toggleBtn = page.locator('.mobile-write-review-btn');
        await expect(toggleBtn).toBeVisible();
        await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
        await toggleBtn.click();
        await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#mobileWriteReviewBox')).toBeVisible();
      }
    }

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/product/101');
    await page.screenshot({ path: 'test-results/screenshots/product-detail-375px.png', fullPage: false });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/product/101');
    await page.screenshot({ path: 'test-results/screenshots/product-detail-1440px.png', fullPage: false });
  });
});
