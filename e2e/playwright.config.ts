import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

export default defineConfig({
  testDir: './tests',
  testIgnore: process.env.REAL_API_E2E === '1' ? undefined : /real-api\.spec\.ts/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 45_000,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4321',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: [
    {
      command: 'npx ng serve --host 127.0.0.1 --port 4321',
      cwd: path.resolve(__dirname, '../frontend'),
      url: 'http://127.0.0.1:4321',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'npx ng serve --host 127.0.0.1 --port 4322',
      cwd: path.resolve(__dirname, '../admin'),
      url: 'http://127.0.0.1:4322',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile-iphone-13',
      testIgnore:
        process.env.REAL_API_E2E === '1'
          ? /responsive-matrix\.spec\.ts/
          : /responsive-matrix\.spec\.ts|real-api\.spec\.ts/,
      use: {
        ...devices['iPhone 13'],
        defaultBrowserType: 'chromium',
      },
    },
  ],
});
