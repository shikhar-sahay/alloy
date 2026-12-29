import { defineConfig } from '@playwright/test';

const suite = process.env.ALLOY_BROWSER_SUITE ?? (process.platform === 'linux' ? 'linux' : 'portable');
const suites = {
  portable: '**/portable.spec.ts',
  windows: [
    '**/portable.spec.ts',
    '**/compatibility.spec.ts',
    '**/library.spec.ts',
    '**/playback.spec.ts',
    '**/floating.spec.ts',
    '**/subtitles.spec.ts',
    '**/speed.spec.ts',
    '**/formats.spec.ts',
    '**/downloads.spec.ts',
    '**/surfaces.spec.ts',
  ],
  minimum: '**/compatibility.spec.ts',
  real: '**/real-site.spec.ts',
  linux: '**/*.spec.ts',
} as const;
if (!Object.hasOwn(suites, suite)) throw new Error(`Unknown browser suite: ${suite}`);
if (suite === 'linux' && process.platform !== 'linux')
  throw new Error('The Linux suite requires X11 and PulseAudio.');
if (suite === 'minimum' && !process.env.ALLOY_FIXTURE_CHROME)
  throw new Error('Set ALLOY_FIXTURE_CHROME to the Chrome 116 executable.');

export default defineConfig({
  testDir: 'tests/browser',
  globalSetup: './tests/browser/support/desktop.ts',
  testMatch: [...[suites[suite as keyof typeof suites]].flat()],
  testIgnore: suite === 'real' ? undefined : '**/real-site.spec.ts',
  grepInvert: suite === 'windows' ? /@linux-desktop/ : suite === 'linux' ? /@windows/ : undefined,
  // One speaker and one keyboard: tests that measure sound or press keys cannot overlap.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 6000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }], ['github']] : [['list']],
});
