import { defineConfig, devices } from '@playwright/test';

// Each project gets its own server and database, so desktop and mobile run side by side.
const PORTS = { desktop: 3100, mobile: 3101 };
const base = (name) => `http://127.0.0.1:${PORTS[name]}`;

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '*.spec.js',
  fullyParallel: false,
  workers: 2,
  timeout: 45000,
  expect: { timeout: 10000 },
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: Object.keys(PORTS).map((name) => ({
    command: 'node tests/browser/server.js',
    env: { PORT: String(PORTS[name]) },
    url: `${base(name)}/api/health`,
    reuseExistingServer: false,
    timeout: 30000,
  })),
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], baseURL: base('desktop') } },
    { name: 'mobile', use: { ...devices['Pixel 7'], baseURL: base('mobile') } },
  ],
});
