import { mkdir, readFile, writeFile, cp } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { SITE } from '../fixtures/server.ts';
import { DIST } from './support/desktop.ts';

interface Surfaces {
  media: Page;
  panel: Page;
  popup: Page;
  context: BrowserContext;
}

const test = base.extend<{ surfaces: Surfaces }>({
  surfaces: async ({ browserName }, provide, testInfo) => {
    expect(browserName).toBe('chromium');
    const dir = testInfo.outputPath('browser');
    await mkdir(dir, { recursive: true });
    const extension = join(dir, 'extension');
    await cp(DIST, extension, { recursive: true });
    const manifestPath = join(extension, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as chrome.runtime.ManifestV3;
    // A test profile starts with one fixture grant. Production permission prompts are tested separately.
    manifest.host_permissions = ['http://localhost/*'];
    await writeFile(manifestPath, JSON.stringify(manifest));
    const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
      viewport: { width: 400, height: 780 },
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const origin = new URL(worker.url()).origin;
    // URL.origin is null for chrome-extension URLs in Node.
    const extensionUrl = origin === 'null' ? worker.url().split('/').slice(0, 3).join('/') : origin;
    const media = await context.newPage();
    const panel = await context.newPage();
    const popup = await context.newPage();
    try {
      await media.goto(`${SITE}/feed.html`);
      await panel.goto(`${extensionUrl}/sidepanel.html`);
      await popup.goto(`${extensionUrl}/popup.html`);
      await provide({ media, panel, popup, context });
    } finally {
      if (testInfo.status !== testInfo.expectedStatus) {
        await panel.screenshot({ path: testInfo.outputPath('failure-panel.png') }).catch(() => undefined);
      }
      await context.close();
    }
  },
});

const player = (page: Page) => page.getByRole('region', { name: 'Now playing' });
const paused = (page: Page, selector = '#current') =>
  page.locator(selector).evaluate((video: HTMLMediaElement) => video.paused);
const time = (page: Page) =>
  page.locator('#current').evaluate((video: HTMLMediaElement) => video.currentTime);
const rate = (page: Page) =>
  page.locator('#current').evaluate((video: HTMLMediaElement) => video.playbackRate);

test('the lead player survives a pause and both surfaces follow site changes and a feed replacement', async ({
  surfaces: { media, panel, popup, context },
}) => {
  const card = player(panel);
  const quick = player(popup);
  for (let i = 0; i < 2; i++) {
    await card.getByRole('button', { name: /^Play / }).click();
    await expect.poll(() => paused(media)).toBe(false);
    await expect(quick.getByRole('button', { name: /^Pause / })).toBeVisible();
    await quick.getByRole('button', { name: /^Pause / }).click();
    await expect.poll(() => paused(media)).toBe(true);
  }
  await expect.poll(() => paused(media, '#previous')).toBe(true);
  const other = await context.newPage();
  await other.goto(`${SITE}/video.html`);
  await media.bringToFront();
  await media.locator('#current').evaluate((video: HTMLVideoElement) => video.play());
  await expect(card.getByRole('button', { name: /^Pause / })).toBeVisible();
  await media.evaluate(() => {
    const old = document.querySelector<HTMLVideoElement>('#current');
    if (!old) throw new Error('Missing current fixture');
    const replacement = old.cloneNode(true) as HTMLVideoElement;
    old.pause();
    old.replaceWith(replacement);
    history.pushState({}, '', '#next');
    document.title = 'Next clip';
  });
  await expect(card.getByRole('heading', { name: 'Next clip' })).toBeVisible();
  await card.getByRole('button', { name: /^Play / }).click();
  await expect.poll(() => paused(media)).toBe(false);
  await expect.poll(() => paused(other, 'video')).toBe(true);
  await media.locator('#current').evaluate((video: HTMLVideoElement) => video.pause());
  await expect(quick.getByRole('button', { name: /^Play / })).toBeVisible();
});

test('a held pointer draft survives progress changes and commits on release', async ({
  surfaces: { media, panel, popup },
}) => {
  const card = player(panel);
  const slider = card.getByRole('slider');
  await expect(slider).toBeEnabled();
  await panel.bringToFront();
  const box = await slider.boundingBox();
  if (!box) throw new Error('Timeline not visible');
  const y = box.y + box.height / 2;
  await panel.mouse.move(box.x + box.width * 0.75, y);
  await panel.mouse.down();
  const held = await slider.inputValue();
  expect(Number(held)).toBeGreaterThan(3);
  await media.locator('#current').evaluate((video: HTMLVideoElement) => (video.currentTime = 1));
  await expect.poll(() => time(media)).toBeCloseTo(1, 0);
  await expect(player(popup).getByRole('slider')).toHaveValue('1');
  await expect(slider).toHaveValue(held);
  await panel.mouse.move(box.x + box.width * 0.6, y, { steps: 4 });
  const wanted = Number(await slider.inputValue());
  await panel.mouse.up();
  await expect.poll(async () => Math.abs((await time(media)) - wanted)).toBeLessThan(0.35);
  await slider.press('Home');
  await expect.poll(() => time(media)).toBeCloseTo(0, 0);
  await slider.press('ArrowRight');
  await expect.poll(() => time(media)).toBeGreaterThan(0);
  await card.getByRole('button', { name: /^Play / }).click();
  await expect.poll(() => paused(media)).toBe(false);
  await slider.click({ position: { x: Math.round(box.width * 0.7), y: Math.round(box.height / 2) } });
  await expect.poll(() => time(media)).toBeGreaterThan(2);
});

test('preset, custom, rejected and external speed changes report actual rates', async ({
  surfaces: { media, panel },
}) => {
  const card = player(panel);
  await card.locator('.speed-controls summary').click();
  const input = card.getByRole('spinbutton', { name: 'Speed multiplier' });
  const preset = card.getByLabel('Speed preset');
  for (const value of [0.1, 0.25, 1.5, 4, 16]) {
    await preset.selectOption(String(value));
    await expect.poll(() => rate(media)).toBe(value);
    await expect(input).toHaveValue(String(value));
  }
  await input.fill('1.37');
  await card.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(() => rate(media)).toBe(1.37);
  await card.getByRole('button', { name: 'Reset to 1×' }).click();
  await expect.poll(() => rate(media)).toBe(1);
  await media.locator('#current').evaluate((video: HTMLVideoElement) => {
    video.addEventListener('ratechange', () => {
      if (video.playbackRate > 2) video.playbackRate = 2;
    });
    video.playbackRate = 0.75;
  });
  await expect(input).toHaveValue('0.75');
  await preset.selectOption('8');
  await expect.poll(() => rate(media)).toBe(2);
  await expect(card.getByRole('status')).toContainText('Requested 8×. Player reports 2×.');
});

test('responsive surfaces show actual controls and pass automated accessibility checks', async ({
  surfaces: { panel, popup },
}, info) => {
  await expect(player(panel)).toBeVisible();
  await expect(player(popup)).toBeVisible();
  for (const width of [320, 360, 400, 480, 600]) {
    await panel.setViewportSize({ width, height: 620 });
    expect(await panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await panel.screenshot({ path: info.outputPath(`overview-${width}.png`) });
  }
  await popup.setViewportSize({ width: 360, height: 570 });
  await player(popup).locator('.speed-controls summary').click();
  await popup.screenshot({ path: info.outputPath('popup-speed.png') });
  for (const page of [popup, panel]) {
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(audit.violations.map((item) => item.id)).toEqual([]);
  }
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.evaluate(() =>
    chrome.runtime.sendMessage({ to: 'worker', type: 'settings.update', params: { theme: 'light' } }),
  );
  await expect(panel.locator('html')).toHaveAttribute('data-theme', 'light');
  await panel.screenshot({ path: info.outputPath('settings-light.png') });
  await panel.getByRole('button', { name: 'Mixer', exact: true }).click();
  await panel.screenshot({ path: info.outputPath('mixer-light.png') });
});
