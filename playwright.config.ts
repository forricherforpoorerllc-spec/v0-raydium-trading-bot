import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'fs'

const DEFAULT_TEST_BASE_URL = 'http://127.0.0.1:3100'
const BASE_URL = process.env.TEST_BASE_URL || DEFAULT_TEST_BASE_URL

export default defineConfig({
  testDir: './tests',
  globalSetup: './tests/globalSetup.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 30_000,
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/results.json' }]],

  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    extraHTTPHeaders: {
      'Content-Type': 'application/json',
    },
  },

  projects: [
    {
      name: 'api',
      testMatch: '**/integration/**/*.test.ts',
      use: {
        // API tests: no browser
      },
    },
    {
      name: 'chromium',
      testMatch: '**/e2e/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        headless: true,
        launchOptions: {
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-software-rasterizer',
          ],
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
            || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome'
              : existsSync('/usr/bin/chromium-browser') ? '/usr/bin/chromium-browser'
              : existsSync('/usr/bin/chromium') ? '/usr/bin/chromium'
              : undefined),
        },
      },
    },
  ],

  webServer: process.env.TEST_BASE_URL
    ? undefined
    : {
        command: 'npm run dev -- --hostname 127.0.0.1 --port 3100',
        url: BASE_URL,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          NODE_ENV: 'development',
          SESSION_DIR: '/tmp/raydiumPump-test-sessions',
          DRY_RUN: 'true',
          SIM_INITIAL_SOL: '1',
          BUY_DURATION_MS: '8000',
          SELL_DURATION_MS: '6000',
          LOOP_INTERVAL_MS: '2000',
          TRADE_DURATION_MAKER_MS: '90000',
          OWNER_TOKEN: 'raydiumPump-test-admin-token-12345',
          OWNER_CONSOLE_PATH: 'test-admin-console-path',
          // Signed session cookies are required by every authenticated API.
          // This deterministic key is confined to the disposable local server.
          SESSION_AUTH_SECRET: 'playwright-local-only-session-auth-secret-2026',
          SESSION_ENCRYPTION_KEY: '0000000000000000000000000000000000000000000000000000000000000001',
        },
      },
})
