import { defineConfig } from '@playwright/test';

/** E2E en mode simulé (`?sim=1`) contre le build de production (CSP incluse), sans réseau. */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:4173/crypto-bias-dashboard/', viewport: { width: 1280, height: 900 } },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/crypto-bias-dashboard/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
