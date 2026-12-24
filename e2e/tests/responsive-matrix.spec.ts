import { test, expect, Page } from '@playwright/test';

const VIEWPORT_WIDTHS = [320, 360, 375, 390, 430, 768, 1024, 1440, 1920];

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
];

async function setupMatrixMocks(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/products/featured')) {
      return route.fulfill({ json: { success: true, data: SAMPLE_PRODUCTS } });
    }
    if (url.includes('/products/101/reviews/summary')) {
      return route.fulfill({
        json: { success: true, data: { averageRating: 4.5, totalReviews: 1, ratingDistribution: { 5: 1 } } },
      });
    }
    if (url.includes('/products/101/reviews')) {
      return route.fulfill({
        json: {
          success: true,
          data: [{ id: 1, customerName: 'Asha', rating: 5, title: 'Great', comment: 'Loved it', isVerifiedPurchase: true, createdAt: new Date().toISOString() }],
        },
      });
    }
    if (url.includes('/products/101')) {
      return route.fulfill({ json: { success: true, data: SAMPLE_PRODUCTS[0] } });
    }
    if (url.includes('/products')) {
      return route.fulfill({ json: { success: true, data: { content: SAMPLE_PRODUCTS, totalElements: 1, page: 0, size: 12 } } });
    }
    if (url.includes('/support/store-info')) {
      return route.fulfill({ json: { success: true, data: { shopName: 'NOVA PETZLIFE', phone: null, whatsapp: null } } });
    }
    if (url.includes('/support/whatsapp')) {
      return route.fulfill({ json: { success: true, data: { whatsappUrl: '' } } });
    }
    if (url.includes('/cart')) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: 1,
            sessionToken: 'matrix_sess',
            items: [
              {
                id: 1,
                productId: 101,
                productName: 'Test Simple Dog Treat',
                productSlug: 'test-simple-dog-treat',
                brandName: 'TestBrand',
                primaryImageUrl: 'assets/images/placeholder-product.svg',
                quantity: 1,
                unitPrice: 450,
                totalPrice: 450,
                inStock: true,
                returnAllowed: true,
                returnWindowDays: 7,
              },
            ],
            totalItems: 1,
            subtotal: 450,
            currency: 'INR',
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

test.describe('9-Viewport Customer Responsive Matrix', () => {
  for (const width of VIEWPORT_WIDTHS) {
    test(`Viewport ${width}px: Home, Shop, Product Detail, Cart, Login, and Checkout layout`, async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      await setupMatrixMocks(page);
      await page.setViewportSize({ width, height: 820 });

      const pagesToCheck = ['/', '/shop', '/product/101', '/cart', '/login'];
      for (const path of pagesToCheck) {
        await page.goto(path);
        await page.waitForLoadState('domcontentloaded');

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow, `Horizontal overflow on ${path} at ${width}px`).toBeLessThanOrEqual(1);

        // Verify visible images load without broken naturalWidth
        const brokenImgs = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('img'))
            .filter((img) => img.offsetParent !== null && img.complete && img.naturalWidth === 0)
            .map((img) => img.getAttribute('src'));
        });
        expect(brokenImgs, `Broken images on ${path} at ${width}px`).toEqual([]);
      }

      // Verify sticky buy bar + bottom nav non-overlap on product detail at mobile widths
      await page.goto('/product/101');
      if (width <= 768) {
        const buyBar = await page.locator('.mobile-sticky-buy-bar').boundingBox();
        const bottomNav = await page.locator('.mobile-bottom-nav').boundingBox();
        expect(buyBar).not.toBeNull();
        expect(bottomNav).not.toBeNull();
        if (buyBar && bottomNav) {
          expect(buyBar.y + buyBar.height).toBeLessThanOrEqual(bottomNav.y + 1);
        }
      }

      await page.screenshot({
        path: `test-results/screenshots/responsive/product-${width}px.png`,
        fullPage: false,
      });

      // Verify Checkout layout at this width using valid non-expired test JWT shape
      const futureExp = Math.floor(Date.now() / 1000) + 3600;
      const fakeHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const fakePayload = Buffer.from(JSON.stringify({ sub: 'test@novapetzlife.com', exp: futureExp })).toString('base64url');
      const testJwt = `${fakeHeader}.${fakePayload}.sig`;

      await page.evaluate((jwt) => {
        localStorage.setItem('nova_user_token', jwt);
        localStorage.setItem('nova_user_profile', JSON.stringify({ id: 99, firstName: 'Test', email: 'test@novapetzlife.com', role: 'ROLE_CUSTOMER' }));
      }, testJwt);
      await page.goto('/checkout');
      await expect(page).toHaveURL(/\/checkout$/);
      const checkoutOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(checkoutOverflow, `Checkout overflow at ${width}px`).toBeLessThanOrEqual(1);
    });
  }
});
