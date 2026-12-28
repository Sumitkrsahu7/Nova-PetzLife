import { test, expect, Page } from '@playwright/test';

const ADMIN_BASE = process.env.ADMIN_BASE_URL || 'http://127.0.0.1:4322';

function makeTestJwt(role = 'ROLE_SUPER_ADMIN', permissions: string[] = []) {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({ sub: 'admin@novapetzlife.com', role, permissions, exp: futureExp })
  ).toString('base64url');
  return `${h}.${p}.sig`;
}

async function loginAdminAndMockPets(page: Page) {
  let petFeedback: string | null = null;
  let petFeedbackUpdatedAt: string | null = null;

  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();

    if (url.includes('/auth/login') && method === 'POST') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            token: makeTestJwt('ROLE_SUPER_ADMIN', []),
            id: 1,
            firstName: 'Admin',
            lastName: 'User',
            email: 'admin@novapetzlife.com',
            roles: ['ROLE_SUPER_ADMIN'],
            permissions: [],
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
          data: { totalOrders: 1, totalRevenue: 500, totalCustomers: 1, lowStockCount: 0, recentOrders: [] },
        },
      });
    }
    if (url.includes('/admin/notifications')) {
      return route.fulfill({ json: { success: true, data: { content: [], unreadCount: 0 } } });
    }
    if (url.includes('/admin/pets/101/feedback')) {
      if (method === 'PUT') {
        const body = route.request().postDataJSON() as { feedback?: string };
        petFeedback = (body?.feedback || '').trim() || null;
        petFeedbackUpdatedAt = petFeedback ? '2026-12-28T12:00:00.000Z' : null;
        return route.fulfill({
          json: {
            success: true,
            data: {
              id: 101,
              petName: 'Milo',
              petType: 'DOG',
              breed: 'Beagle',
              dateOfBirth: '2024-02-10',
              gender: 'MALE',
              weightKg: 11.5,
              lifeStage: 'ADULT',
              dietaryPreferences: 'Grain-free kibble',
              foodSensitivities: 'None',
              createdAt: '2026-12-20T09:00:00.000Z',
              customerId: 55,
              ownerName: 'Priya Sharma',
              ownerEmail: 'priya@example.test',
              ownerPhone: '9876543210',
              hasFeedback: Boolean(petFeedback),
              adminFeedback: petFeedback,
              adminFeedbackUpdatedAt: petFeedbackUpdatedAt,
            },
          },
        });
      }
      if (method === 'DELETE') {
        petFeedback = null;
        petFeedbackUpdatedAt = null;
        return route.fulfill({ json: { success: true, data: null } });
      }
    }
    if (url.includes('/admin/pets/101') && method === 'GET') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: 101,
            petName: 'Milo',
            petType: 'DOG',
            breed: 'Beagle',
            dateOfBirth: '2024-02-10',
            gender: 'MALE',
            weightKg: 11.5,
            lifeStage: 'ADULT',
            dietaryPreferences: 'Grain-free kibble',
            foodSensitivities: 'None',
            createdAt: '2026-12-20T09:00:00.000Z',
            customerId: 55,
            ownerName: 'Priya Sharma',
            ownerEmail: 'priya@example.test',
            ownerPhone: '9876543210',
            hasFeedback: Boolean(petFeedback),
            adminFeedback: petFeedback,
            adminFeedbackUpdatedAt: petFeedbackUpdatedAt,
          },
        },
      });
    }
    if (url.includes('/admin/pets') && method === 'GET') {
      const empty = url.includes('query=NoSuchPet');
      return route.fulfill({
        json: {
          success: true,
          data: {
            content: empty
              ? []
              : [
                  {
                    id: 101,
                    petName: 'Milo',
                    petType: 'DOG',
                    breed: 'Beagle',
                    dateOfBirth: '2024-02-10',
                    lifeStage: 'ADULT',
                    createdAt: '2026-12-20T09:00:00.000Z',
                    customerId: 55,
                    ownerName: 'Priya Sharma',
                    ownerEmail: 'priya@example.test',
                    ownerPhone: '9876543210',
                    hasFeedback: Boolean(petFeedback),
                    adminFeedback: petFeedback,
                    adminFeedbackUpdatedAt: petFeedbackUpdatedAt,
                  },
                ],
            page: 0,
            size: 10,
            totalElements: empty ? 0 : 1,
          },
        },
      });
    }
    return route.fulfill({ json: { success: true, data: [] } });
  });

  await page.goto(`${ADMIN_BASE}/login`);
  await page.locator('#identifier').fill('admin@novapetzlife.com');
  await page.locator('#password').fill('AdminPass123!');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/dashboard');
}

test('Admin can navigate to Registered Pets, submit, edit, and delete feedback', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAdminAndMockPets(page);

  await page.click('a[href="/pets"]');
  await page.waitForURL('**/pets');
  await expect(page.getByRole('heading', { name: 'Registered Pets Management' })).toBeVisible();
  await expect(page.locator('.data-table')).toContainText('Milo');
  await expect(page.locator('.data-table')).toContainText('Priya Sharma');

  // Open pet details & submit feedback
  await page.click('button:has-text("View & Suggest")');
  await expect(page.locator('.modal-header h2')).toContainText('Milo');
  await page.fill('textarea[aria-label="Admin feedback text"]', 'Feed twice daily with warm water.');
  await page.click('button:has-text("Save Suggestion")');
  await expect(page.locator('.alert-success')).toContainText('Suggestion published successfully');

  // Edit existing feedback
  await page.fill('textarea[aria-label="Admin feedback text"]', 'Updated: Feed 120g salmon kibble twice daily.');
  await page.click('button:has-text("Save Suggestion")');
  await expect(page.locator('.alert-success')).toContainText('Suggestion published successfully');

  // Delete feedback
  await page.click('button:has-text("Remove Suggestion")');
  await page.click('button:has-text("Yes, Remove")');
  await expect(page.locator('.alert-success')).toContainText('Suggestion removed successfully');
  await page.click('.editor-actions button:has-text("Close")');

  // Empty state check
  await page.fill('input[aria-label="Search registered pets"]', 'NoSuchPet');
  await page.click('button:has-text("Search")');
  await expect(page.locator('.empty-state')).toContainText('No registered pets found');
});

for (const width of [320, 375, 390, 768, 1024, 1440]) {
  test(`Registered Pets page renders without horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await loginAdminAndMockPets(page);
    await page.goto(`${ADMIN_BASE}/pets`);
    await expect(page.getByRole('heading', { name: 'Registered Pets Management' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
  });
}
