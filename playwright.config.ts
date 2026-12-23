import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/browser',
  globalSetup: './tests/browser/support/desktop.ts',
  // The native popup, keyboard and recorded output still require the Linux desktop harness.
  testMatch: process.platform === 'linux' ? '**/*.spec.ts' : '**/portable.spec.ts',
  // One speaker and one keyboard: tests that measure sound or press keys cannot overlap.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 6000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }], ['github']] : [['list']],
});
