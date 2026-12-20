import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  use: {
    baseURL: 'http://localhost:3000',
    headless: true,
    // The docs server ships a strict CSP (style-src 'self', mesh t25). Tests
    // inject their own <style> (snapshot font pin, caret/clear-button masks,
    // wide-mono letter-spacing) and the browser blocked every one of them, so
    // 56 E2E cases failed on the test harness, not the product. Bypass CSP in
    // the test browser only; production headers are unchanged.
    bypassCSP: true,
  },
  webServer: [
    {
      command: 'node examples/express/server.js',
      port: 3000,
      reuseExistingServer: true,
    },
    {
      command: 'node examples/enterprise/server.js',
      port: 3001,
      reuseExistingServer: true,
    },
  ],
});
