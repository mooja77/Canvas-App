import { defineConfig, devices } from '@playwright/test';
import fullstack from './playwright.fullstack.config';

const database = process.env.QC_FS_DATABASE_URL ? new URL(process.env.QC_FS_DATABASE_URL) : null;
if (
  process.env.QC_PARAGRAPH_EASE_PROOF !== 'true' ||
  !database ||
  database.hostname !== '127.0.0.1' ||
  !database.pathname.startsWith('/qualcanvas_fullstack_')
) {
  throw new Error('Set QC_PARAGRAPH_EASE_PROOF=true and use a dedicated loopback QualCanvas test database.');
}

// Use a dedicated loopback PostgreSQL instance and the same network guard as the estate tests.
export default defineConfig({
  ...fullstack,
  testDir: './e2e',
  testMatch: '**/onboarding-paragraph-ease.spec.ts',
  outputDir: process.env.JMS_TEST_OUTPUT,
  reporter: 'list',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  use: {
    ...fullstack.use,
    ...(process.env.E2E_CHROMIUM ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM } } : {}),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: 'phone',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
  ],
  webServer: (Array.isArray(fullstack.webServer) ? fullstack.webServer : []).map((server) =>
    server.command === 'npm run dev:frontend'
      ? {
          ...server,
          env: {
            ...server.env,
            VITE_EASE_QUALCANVAS_01: 'true',
            VITE_EASE_QUALCANVAS_02: 'true',
            VITE_EASE_QUALCANVAS_07: 'true',
          },
        }
      : server,
  ),
});
