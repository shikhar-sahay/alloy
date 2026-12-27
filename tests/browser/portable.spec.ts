import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, cp } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { AlloyState } from '../../src/core/model.ts';
import { SITE } from '../fixtures/server.ts';
import { show } from './support/downloads.ts';
import { DIST } from './support/desktop.ts';

interface Surfaces {
  media: Page;
  panel: Page;
  popup: Page;
  context: BrowserContext;
}

const test = base.extend<{ surfaces: Surfaces; mayDownload: boolean }>({
  mayDownload: [false, { option: true }],
  surfaces: async ({ browserName, mayDownload }, provide, testInfo) => {
    expect(browserName).toBe('chromium');
    const dir = testInfo.outputPath('browser');
    await mkdir(dir, { recursive: true });
    const extension = join(dir, 'extension');
    await cp(DIST, extension, { recursive: true });
    const manifestPath = join(extension, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as chrome.runtime.ManifestV3;
    // A test profile starts with one fixture grant. Production permission prompts are tested separately.
    manifest.host_permissions = ['http://localhost/*', 'https://owned.alloy.test/*'];
    if (mayDownload) {
      manifest.permissions = [...(manifest.permissions ?? []), 'downloads'];
      delete manifest.optional_permissions;
    }
    await writeFile(manifestPath, JSON.stringify(manifest));
    const profile = join(dir, 'profile');
    const downloads = join(dir, 'downloads');
    await mkdir(downloads);
    await mkdir(join(profile, 'Default'), { recursive: true });
    await writeFile(
      join(profile, 'Default', 'Preferences'),
      JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }),
    );
    const executablePath = process.env.ALLOY_FIXTURE_CHROME;
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      executablePath,
      headless: !executablePath,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        ...(executablePath
          ? ['--headless=new', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']
          : []),
      ],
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
      if (mayDownload) {
        const cdp = await context.newCDPSession(panel);
        await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' });
        await cdp.detach();
      }
      await provide({ media, panel, popup, context });
    } finally {
      if (testInfo.status !== testInfo.expectedStatus) {
        await panel.screenshot({ path: testInfo.outputPath('failure-panel.png') }).catch(() => undefined);
      }
      await context.close();
    }
  },
});

test.describe('direct files with an isolated downloads grant', () => {
  test.use({ mayDownload: true });

  for (const [format, title, name] of [
    ['mp4', 'CON', 'Video CON.mp4'],
    ['webm', 'Café 東京', 'Café 東京.webm'],
  ] as const) {
    test(`owned ${format === 'mp4' ? 'MP4' : 'WebM'} saves intact with a valid filename`, async ({
      surfaces: { media, panel },
    }, info) => {
      await panel.getByRole('button', { name: 'Downloads', exact: true }).click();
      const list = panel.getByRole('region', { name: 'Saved with Alloy' });
      const save = panel.getByRole('button', { name: 'Save Harbour film', exact: true });
      const hash = async (path: string) =>
        createHash('sha256')
          .update(await readFile(path))
          .digest('hex');
      await media.goto(`${SITE}/files.html?src=/media/clip.${format}`);
      await expect(save).not.toHaveAttribute('aria-disabled', 'true');
      await panel.getByText('Details', { exact: true }).click();
      await panel.getByRole('textbox', { name: 'File name' }).fill(title);
      await save.click();
      await expect(panel.locator('.resource .meta .state')).toHaveText('Saved');
      await show(panel, 'History');
      const row = list.getByRole('listitem').filter({ hasText: name });
      await expect(row.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });
      const expected = await hash(join(import.meta.dirname, '../fixtures/media', `clip.${format}`));
      const actual = await hash(info.outputPath('browser', 'downloads', name));
      expect(actual).toBe(expected);
      info.annotations.push({ type: format, description: `${name} SHA-256 ${actual}` });
      await panel.screenshot({ path: info.outputPath(`download-${format}-verified.png`), fullPage: true });
    });
  }

  test('credentialed fixtures and redirecting responses never reach Chrome downloads', async ({
    surfaces: { media, panel, context },
  }) => {
    await context.addCookies([{ name: 'alloy_fixture', value: 'synthetic', url: SITE, sameSite: 'Strict' }]);
    await panel.getByRole('button', { name: 'Downloads', exact: true }).click();
    const save = panel.getByRole('button', { name: 'Save Harbour film', exact: true });
    const list = panel.getByRole('region', { name: 'Not saved' });
    for (const [path, outcome] of [
      ['/signed-in/clip.webm', 'The site refused to give the file'],
      ['/moved/clip.webm', 'The file link redirects'],
      ['/moved-here/clip.webm', 'The file link redirects'],
      ['/liar/clip.webm', 'The site sent something other than the expected file'],
      ['/masked/clip.webm', 'The site sent something other than the expected file'],
      ['/oversize/clip.webm', 'This file is larger than the 2 GB'],
    ] as const) {
      await media.goto(`${SITE}/files.html?src=${path}`);
      await expect(save).not.toHaveAttribute('aria-disabled', 'true');
      await save.click();
      await show(panel, 'Queue');
      await expect(list.getByRole('listitem').first()).toContainText(outcome);
      await show(panel, 'Detected');
    }
    expect(await panel.evaluate(() => chrome.downloads.search({}))).toEqual([]);
  });
});

const player = (page: Page) => page.getByRole('region', { name: 'Now playing' });
const paused = (page: Page, selector = '#current') =>
  page.locator(selector).evaluate((video: HTMLMediaElement) => video.paused);
const time = (page: Page) =>
  page.locator('#current').evaluate((video: HTMLMediaElement) => video.currentTime);
const rate = (page: Page) =>
  page.locator('#current').evaluate((video: HTMLMediaElement) => video.playbackRate);

test('group pause and resume use live media state, and track buttons follow the opt-in', async ({
  surfaces: { media, panel, context },
}) => {
  const queue = await context.newPage();
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.getByRole('switch', { name: 'Previous and next' }).click();
  await expect
    .poll(() => panel.evaluate(() => chrome.scripting.getRegisteredContentScripts().then((s) => s.length)))
    .toBe(2);
  await queue.goto(`${SITE}/tracks.html`);
  await panel.getByRole('button', { name: 'Overview', exact: true }).click();
  for (const [page, selector] of [
    [media, '#current'],
    [queue, '#player'],
  ] as const) {
    await page.locator(selector).evaluate(async (video: HTMLVideoElement) => {
      video.muted = true;
      await video.play();
    });
  }
  const group = panel.getByRole('region', { name: 'All media' });
  await group.getByRole('button', { name: 'Pause all 2', exact: true }).click();
  await expect(group.getByRole('status')).toHaveText('Paused 2 players.');
  expect(await Promise.all([paused(media), paused(queue, '#player')])).toEqual([true, true]);
  await group.getByRole('button', { name: 'Resume 2', exact: true }).click();
  await expect(group.getByRole('status')).toHaveText('Started 2 players.');
  expect(await Promise.all([paused(media), paused(queue, '#player')])).toEqual([false, false]);

  await media.close();
  await panel.getByRole('button', { name: 'Next track', exact: true }).click();
  await expect.poll(() => queue.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Item 2');
  await panel.getByRole('button', { name: 'Previous track', exact: true }).click();
  await expect.poll(() => queue.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Item 1');
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.getByRole('switch', { name: 'Previous and next' }).click();
  await panel.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Next track', exact: true })).toHaveCount(0);
});

test('the lead player survives a pause and both surfaces follow site changes and a feed replacement', async ({
  surfaces: { media, panel, popup, context },
}, info) => {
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
  await expect(popup.getByRole('region', { name: 'Other media sources' })).toBeVisible();
  await popup.locator('#root').screenshot({ path: info.outputPath('popup-multiple.png') });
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
  await expect(card.locator('.speed-controls').getByRole('status')).toContainText(
    'Requested 8×. Player reports 2×.',
  );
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
  for (const width of [320, 360, 380]) {
    await popup.setViewportSize({ width, height: 570 });
    expect(await popup.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await player(popup).locator('.speed-controls summary').click();
  await popup.locator('#root').screenshot({ path: info.outputPath('popup-speed.png') });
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
  await expect(panel.getByRole('heading', { name: 'Tab audio' })).toBeVisible();
});

test('eligible artwork loads by default and saved opt-out suppresses images', async ({
  surfaces: { media, panel, popup, context },
}, info) => {
  const cover = 'https://owned.alloy.test/cover.png';
  const requested: string[] = [];
  context.on('request', (request) => {
    if (request.resourceType() === 'image') requested.push(request.url());
  });
  await context.route('https://owned.alloy.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/cover.png') return route.fulfill({ path: join(DIST, 'icons', '128.png') });
    if (path === '/video.webm') {
      const response = await route.fetch({ url: `${SITE}/media/clip.webm` });
      return route.fulfill({ response });
    }
    if (path !== '/') return route.fulfill({ status: 404, body: '' });
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Harbour recording</title><video src="/video.webm" muted controls width="240"></video><meta property="og:image" content="/cover.png">',
    });
  });
  await media.goto('https://owned.alloy.test/');
  const picture = player(panel).locator('.artwork img');
  await expect(picture).toHaveAttribute('src', cover);
  await expect(picture).toHaveAttribute('data-loaded', 'true');
  await expect(picture).toHaveAttribute('referrerpolicy', 'no-referrer');
  await expect(player(popup).locator('.artwork img')).toHaveAttribute('data-loaded', 'true');
  await expect(player(popup).getByRole('slider', { name: 'Position in Harbour recording' })).toBeEnabled();
  await player(popup)
    .getByRole('button', { name: /^Play / })
    .click();
  await expect(player(panel).getByRole('button', { name: /^Pause / })).toBeVisible();
  await player(popup).locator('.speed-controls summary').press('Enter');
  await popup.locator('#root').screenshot({ path: info.outputPath('popup-artwork.png') });
  await panel.locator('#root').screenshot({ path: info.outputPath('overview-artwork.png') });
  await media
    .locator('meta[property="og:image"]')
    .evaluate((el) => el.setAttribute('content', '/missing.png'));
  await expect(picture).toHaveCount(0);
  expect(requested).toContain('https://owned.alloy.test/missing.png');
  await expect(player(panel).locator('.artwork svg')).toBeVisible();
  await media
    .locator('meta[property="og:image"]')
    .evaluate((el) => el.setAttribute('content', 'https://unrelated.invalid/no.png'));
  await expect(picture).toHaveCount(0);
  expect(requested).not.toContain('https://unrelated.invalid/no.png');
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.getByRole('switch', { name: 'Show artwork' }).click();
  await media.locator('meta[property="og:image"]').evaluate((el) => el.setAttribute('content', '/cover.png'));
  await panel.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(player(panel).locator('.artwork img')).toHaveCount(0);
  await expect(player(popup).locator('.artwork img')).toHaveCount(0);
});

test('replaced player targets are refused and a live player exposes no seek controls', async ({
  surfaces: { media, panel },
}, info) => {
  const card = player(panel);
  await expect(card.getByRole('slider')).toBeEnabled();
  const oldTarget = await panel.evaluate(async () => {
    const snapshot = (await chrome.storage.session.get('state')).state as AlloyState | undefined;
    const source = snapshot?.tabs.find((tab) => tab.frames.length > 0);
    const frame = source?.frames[0];
    const player = frame?.elements.find((element) => element.visible && element.hasSource);
    if (!source || !frame || !player) throw new Error('Missing fixture target');
    return { tabId: source.tabId, documentId: frame.documentId, mediaId: player.mediaId };
  });
  await media.locator('#current').evaluate((video: HTMLVideoElement) => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Missing fixture canvas');
    context.fillRect(0, 0, 20, 20);
    video.srcObject = canvas.captureStream(1);
    context.fillRect(2, 2, 10, 10);
  });
  await expect(card.getByRole('slider')).toHaveCount(0);
  await expect(card.getByRole('button', { name: /Forward/ })).toHaveAttribute('aria-disabled', 'true');
  await panel.evaluate(() => {
    document.defaultView?.addEventListener(
      'keydown',
      (event) => {
        document.body.dataset.arrowClaimed = String(event.defaultPrevented);
      },
      { once: true },
    );
  });
  await panel.locator('body').press('ArrowRight');
  await expect(panel.locator('body')).toHaveAttribute('data-arrow-claimed', 'false');

  const rejected: unknown = await panel.evaluate(
    (target) =>
      chrome.runtime.sendMessage({
        to: 'worker',
        type: 'media.command',
        params: { target, action: 'play', value: null },
      }),
    oldTarget,
  );
  expect(rejected).toMatchObject({ ok: false, code: 'stale-target' });
  await expect.poll(() => paused(media)).toBe(true);
  await panel.screenshot({ path: info.outputPath('live-source.png') });
  await media.goto('about:blank');
  await expect(panel.getByRole('heading', { name: 'No media found' })).toBeVisible();
  await panel.screenshot({ path: info.outputPath('empty.png') });
});

test('synthetic audio exposes peak overload even when each channel is within unity gain', async ({
  surfaces: { panel },
}) => {
  const result = await panel.evaluate(async () => {
    const render = async (master: number) => {
      const context = new OfflineAudioContext(1, 480, 48000);
      const sum = context.createGain();
      sum.gain.value = master;
      sum.connect(context.destination);
      const buffer = context.createBuffer(1, 480, 48000);
      buffer.copyToChannel(
        Float32Array.from({ length: 480 }, (_, i) => 0.75 * Math.sin((2 * Math.PI * i) / 48)),
        0,
      );
      for (let i = 0; i < 2; i++) {
        const source = context.createBufferSource();
        source.buffer = buffer;
        const channel = context.createGain();
        source.connect(channel).connect(sum);
        source.start();
      }
      const samples = (await context.startRendering()).getChannelData(0);
      return {
        peak: Math.max(...samples.map(Math.abs)),
        over: samples.filter((sample) => Math.abs(sample) > 1).length,
      };
    };
    return { unity: await render(1), half: await render(0.5) };
  });
  expect(result.unity.peak).toBeCloseTo(1.5, 4);
  expect(result.unity.over).toBeGreaterThan(0);
  expect(result.half.peak).toBeCloseTo(0.75, 4);
  expect(result.half.over).toBe(0);
});
