import { defineConfig } from '@playwright/test'

const baseURL = process.env.QA_BASE_URL ?? 'https://localhost:8443'

/**
 * Subject-driven acceptance suite for OnBoardme (ft_transcendence v21.2).
 * It runs against the deployed Docker Compose stack (HTTPS via the Nginx proxy).
 */
export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  globalSetup: './global-setup.ts',
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 12_000,
    navigationTimeout: 25_000,
    viewport: { width: 1440, height: 900 },
  },
})
