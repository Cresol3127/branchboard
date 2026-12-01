import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Existing specs start past the first-run tour; tour.spec.ts clears this.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: 'http://localhost:3000',
          localStorage: [{ name: 'branchboard.tour', value: 'done' }],
        },
      ],
    },
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: '**/hosted/**',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 960 } },
    },
    {
      // Hosted mode (Vercel + Supabase) against a fake Supabase routed inside the browser.
      name: 'hosted',
      testMatch: '**/hosted/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 960 },
        baseURL: 'http://localhost:3100',
        storageState: {
          cookies: [],
          origins: [
            {
              origin: 'http://localhost:3100',
              localStorage: [{ name: 'branchboard.tour', value: 'done' }],
            },
          ],
        },
      },
    },
  ],
  webServer: [
    {
      command: 'npm run dev',
      url: 'http://localhost:3000',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      // New workspaces start with the older three-card canvas most specs were written
      // against; open /?empty-start to see the real, empty start page. Never set in builds.
      env: { VITE_E2E_LEGACY_WELCOME: '1' },
    },
    {
      // Public test values only: the fake project never receives a request.
      command: 'npx vite --host 127.0.0.1 --port 3100 --strictPort',
      url: 'http://localhost:3100',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      env: {
        VITE_BRANCHBOARD_MODE: 'hosted',
        VITE_SUPABASE_URL: 'https://bbtest.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_playwright_test',
        // Lets tests prove the crash page; never set for real builds.
        VITE_E2E_CRASH_HOOK: '1',
      },
    },
  ],
});
