// What can be saved beyond one MP4: other formats, other versions, only the sound, and long films.
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { FORMATS } from '../../src/core/downloads.ts';
import { bigPiece, OTHER_SITE, SITE } from '../fixtures/server.ts';
import { expect, hash, test, type Alloy } from './support/alloy.ts';
import { show } from './support/downloads.ts';
import { player } from './support/film.ts';

test.use({ allSites: true, mayDownload: true });

const SHOTS = 'test-results/screens';
const MEDIA = join(import.meta.dirname, '../fixtures/media');
const button = (panel: Page, name: string) => panel.getByRole('button', { name, exact: true });
const outcome = (panel: Page) => panel.locator('.resource .meta .state');
const category = (panel: Page, name: string) =>
  panel.locator('.category', { has: panel.getByRole('heading', { name, exact: true, level: 2 }) });

const FILES = {
  mov: 'clip.mov',
  mp3: 'tone.mp3',
  m4a: 'tone.m4a',
  aac: 'tone.aac',
  ogg: 'tone.ogg',
  flac: 'tone.flac',
  weba: 'tone.weba',
} as const;

test('each further format is saved as it is, under its own ending', async ({ alloy }) => {
  test.setTimeout(120_000);
  const panel = await alloy.panel('Downloads');
  const expected: Record<string, string> = {};
  for (const [format, file] of Object.entries(FILES)) {
    const kind = format === 'mov' ? '' : '&audio';
    const page = await alloy.open(`files.html?src=media/${file}&title=Take ${format}.mp4${kind}`);
    await expect(
      category(panel, format === 'mov' ? 'Video' : 'Audio').getByRole('button', {
        name: `Save Take ${format}.mp4`,
      }),
    ).toBeVisible();
    await button(panel, `Save Take ${format}.mp4`).click();
    // The name says what the file is, whatever the page called it.
    expected[`Take ${format}.${format}`] = hash(join(MEDIA, file));
    await expect
      .poll(
        async () => {
          const saved = (await alloy.state()).downloads[0];
          if (saved?.status !== 'failed') return saved?.status;
          const mime =
            saved.chromeId === null
              ? null
              : await panel.evaluate(
                  async (id) => (await chrome.downloads.search({ id }))[0]?.mime,
                  saved.chromeId,
                );
          return `failed ${saved.error ?? ''} (Chrome MIME ${mime ?? 'none'})`;
        },
        { message: format },
      )
      .toBe('completed');
    await expect.poll(() => alloy.files(), { message: format }).toEqual(expected);
    await expect(outcome(panel)).toHaveText('Saved');
    if (format === 'flac') await panel.screenshot({ path: `${SHOTS}/downloads-audio.png`, fullPage: true });
    await page.close();
  }
  // The tone is made by the server, so it stands for WAV.
  await alloy.open('tone.html?hz=440');
  await button(panel, 'Save 440 Hz tone').click();
  const wave = await (await fetch(`${SITE}/tone-440-10.wav`)).arrayBuffer();
  expected['440 Hz tone.wav'] = createHash('sha256').update(new Uint8Array(wave)).digest('hex');
  await expect.poll(() => alloy.files()).toEqual(expected);
  // MP4 and WebM are in downloads.spec.ts. Matroska has its own fixture below.
  expect([...Object.keys(FILES), 'wav', 'mp4', 'webm', 'mkv'].sort()).toEqual([...FORMATS].sort());
});

test('a playable Matroska file is saved byte for byte', async ({ alloy }) => {
  const page = await alloy.open('files.html?src=media/clip.mkv');
  const clip = page.locator('video');
  await clip.evaluate((video: HTMLVideoElement) => video.play());
  await expect
    .poll(() => clip.evaluate((video: HTMLVideoElement) => video.currentTime))
    .toBeGreaterThan(0.15);
  const panel = await alloy.panel('Downloads');
  await button(panel, 'Save Harbour film').click();
  await expect(outcome(panel)).toHaveText('Saved');
  const mkv = await (await fetch(`${SITE}/media/clip.mkv`)).arrayBuffer();
  const expected = createHash('sha256').update(new Uint8Array(mkv)).digest('hex');
  await expect.poll(() => alloy.files()).toEqual({ 'Harbour film.mkv': expected });
});

test('the loaded anonymous cross-origin file is saved without credentials or referrer despite a split header', async ({
  alloy,
}) => {
  const page = await alloy.open(`files.html?anonymous&src=${OTHER_SITE}/cors/split/clip.webm`);
  await page.context().addCookies([{ url: OTHER_SITE, name: 'fixture', value: 'private' }]);
  const panel = await alloy.panel('Downloads');
  await button(panel, 'Save Harbour film').click();
  await expect(outcome(panel)).toHaveText('Saved');
  await expect.poll(() => alloy.files()).toEqual({ 'Harbour film.webm': hash(join(MEDIA, 'clip.webm')) });
});

test('cross-origin saves require a readable response and never request a redirect destination', async ({
  alloy,
}) => {
  const page = await alloy.open(`files.html?anonymous&src=${OTHER_SITE}/cors/deny/clip.webm`);
  const panel = await alloy.panel('Downloads');
  await button(panel, 'Save Harbour film').click();
  await expect.poll(async () => (await alloy.state()).downloads[0]?.error).toBe('file-network');
  const redirects = async () => (await fetch(`${SITE}/cors/redirect-hits`)).text();
  const before = await redirects();
  await page.goto(`${SITE}/files.html?anonymous&src=${OTHER_SITE}/cors/redirect/clip.webm`);
  await button(panel, 'Save Harbour film').click();
  await expect.poll(async () => (await alloy.state()).downloads[0]?.error).toBe('redirected-file');
  expect(await redirects()).toBe(before);
  expect(alloy.files()).toEqual({});
});

test('cross-origin query URLs, site opt-outs and non-anonymous players are not offered for saving', async ({
  alloy,
}) => {
  const panel = await alloy.panel('Downloads');
  for (const [title, pageQuery, fileQuery, reason] of [
    ['No opt-in', '', '', 'anonymous direct source'],
    ['Query URL', 'anonymous&', '%3Fsecret%3Dtest', 'anonymous direct source'],
    ['Saving disabled', 'anonymous&nodownload&', '', 'turned off saving'],
  ] as const) {
    const page = await alloy.open(
      `files.html?${pageQuery}src=${OTHER_SITE}/cors/split/clip.webm${fileQuery}&title=${encodeURIComponent(title)}`,
    );
    await page.locator('video').evaluate((video: HTMLVideoElement) => video.play());
    const item = panel.locator('.resource', {
      has: panel.getByRole('heading', { name: title, exact: true }),
    });
    await expect(item.getByText(reason, { exact: false })).toBeVisible();
    await expect(button(panel, `Save ${title}`)).toHaveCount(0);
    await page.close();
  }
});

test('a player that lists several files offers the ones the rules allow, and says what it does not know', async ({
  alloy,
}) => {
  await alloy.open('files.html?versions');
  const panel = await alloy.panel('Downloads');
  const versions = panel.getByRole('combobox', { name: 'Version of Harbour film' });
  await expect(versions.getByRole('option')).toHaveText([
    'MP4, 320 × 180, playing now',
    'MP4, listed as 720p',
  ]);
  await versions.selectOption('MP4, listed as 720p');
  await panel.getByText('Details', { exact: true }).click();
  const facts = panel.locator('.facts');
  await expect(facts).toContainText('ResolutionNot known');
  await expect(facts).toContainText('The page calls it720p');
  await expect(facts).not.toContainText('Size');
  await button(panel, 'Look up the size of Harbour film').click();
  await expect(facts).toContainText('Size48 KB');
  await expect(facts).toContainText('Frame rateNot known');
  await panel.screenshot({ path: `${SHOTS}/downloads-versions.png`, fullPage: true });
  await button(panel, 'Save Harbour film').click();
  await expect.poll(() => alloy.files()).toEqual({ 'Harbour film.mp4': hash(join(MEDIA, 'frames24.mp4')) });
  expect(JSON.stringify(await alloy.state())).not.toMatch(/token=abc|frames24|8982/);
});

test('size and frame rate are measured, and only when someone asks', async ({ alloy }) => {
  const page = await alloy.open('files.html?src=media/frames24.mp4');
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'HEAD') asked.push(r.url());
  });
  await page.locator('video').evaluate((v: HTMLVideoElement) => v.play());
  const panel = await alloy.panel('Downloads');
  await panel.getByText('Details', { exact: true }).click();
  await expect(panel.locator('.facts')).toContainText('Resolution');
  expect(asked).toEqual([]);
  await button(panel, 'Look up the size of Harbour film').click();
  await expect(panel.locator('.facts')).toContainText('Size48 KB');
  await expect(panel.locator('.facts')).toContainText(/Frame rate2[34](\.\d+)? a second/);
  expect(asked).toHaveLength(1);
});

test('only the sound, unchanged, from a player and from a file of the user’s own', async ({ alloy }) => {
  const page = await alloy.open('files.html');
  const panel = await alloy.panel('Downloads');
  await panel.getByText('Details', { exact: true }).click();
  await button(panel, 'Save only the sound of Harbour film').click();
  await expect.poll(() => Object.keys(alloy.files())).toEqual(['Harbour film.m4a']);
  await expect.poll(() => held(panel)).toBe(0);
  await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
  await panel.getByLabel('Video file').setInputFiles(join(MEDIA, 'clip.mp4'));
  await expect(panel.getByText('Saved clip.m4a')).toBeVisible();
  // Chrome decodes both to the same samples, and finds no picture in the new one.
  const decode = (bytes: Buffer) =>
    page.evaluate(async (base64) => {
      const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const sound = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(data.slice().buffer);
      const samples = sound.getChannelData(0);
      const digest = await crypto.subtle.digest('SHA-256', samples.slice());
      const video = document.createElement('video');
      video.src = URL.createObjectURL(new Blob([data]));
      await new Promise((resolve) => video.addEventListener('loadedmetadata', resolve, { once: true }));
      return {
        hash: Array.from(new Uint8Array(digest)).join(),
        seconds: video.duration,
        width: video.videoWidth,
        loud: samples.some((s) => Math.abs(s) > 0.01),
      };
    }, bytes.toString('base64'));
  const original = await decode(readFileSync(join(MEDIA, 'clip.mp4')));
  const taken = await decode(readFileSync(join(alloy.folder, 'Harbour film.m4a')));
  expect(original.width).toBe(320);
  expect(taken).toEqual({ ...original, width: 0 });
  expect(taken.loud).toBe(true);
  // No sound to take, and no index that can be read.
  await panel.getByLabel('Video file').setInputFiles(join(MEDIA, 'inband.mp4'));
  await expect(panel.getByText('This file has no sound.')).toBeVisible();
  await panel.getByLabel('Video file').setInputFiles(join(MEDIA, 'clip.webm'));
  await expect(panel.getByText('cannot be taken out without converting it')).toBeVisible();
});

test('search, filter and look again find what is really there', async ({ alloy }) => {
  await alloy.open('files.html?src=media/clip.mp4&title=Quiet bay');
  await alloy.open('files.html?src=media/tone.mp3&title=Evening song&audio');
  await alloy.open('files.html?nodownload&title=Locked film');
  const captions = await alloy.open('captions.html');
  const panel = await alloy.panel('Downloads');
  const names = () => panel.locator('.resource h3').allTextContents();
  await expect.poll(async () => (await names()).length).toBeGreaterThan(4);
  await expect(category(panel, 'Subtitles')).toBeVisible();
  await panel.screenshot({ path: `${SHOTS}/downloads-detected.png`, fullPage: true });
  await panel.getByRole('searchbox', { name: 'Search detected media' }).fill('bay qui');
  await expect.poll(names).toEqual(['Quiet bay']);
  await panel.getByRole('searchbox').fill('mp3');
  await expect.poll(names).toEqual(['Evening song']);
  await panel.getByRole('searchbox').fill('nothing like it');
  await expect.poll(names).toEqual([]);
  await expect(panel.getByText(/^0 of \d+ items$/)).toBeVisible();
  await panel.getByRole('searchbox').fill('');
  await panel.getByRole('combobox', { name: 'Show', exact: true }).selectOption('Can be saved');
  await expect.poll(async () => (await names()).includes('Locked film')).toBe(false);
  expect(await names()).toContain('Quiet bay');
  // A category can be closed, and says how much is in it.
  await category(panel, 'Video').locator('summary').first().click();
  await expect(panel.getByRole('heading', { name: 'Quiet bay' })).toBeHidden();
  await captions.close();
  await button(panel, 'Look again').click();
  await expect(category(panel, 'Subtitles')).toHaveCount(0);
});

test('a text track is saved from the list, in the format that was picked', async ({ alloy }) => {
  await alloy.open('captions.html?tracks=en,hi');
  const panel = await alloy.panel('Downloads');
  const text = category(panel, 'Subtitles');
  await expect(text.getByRole('listitem')).toHaveCount(2);
  await text.getByRole('combobox').first().selectOption('SRT');
  await text
    .getByRole('button', { name: /as SubRip$/ })
    .first()
    .click();
  await expect.poll(() => Object.keys(alloy.files()).filter((f) => f.endsWith('.srt'))).toHaveLength(1);
  const [name = ''] = Object.keys(alloy.files());
  expect(readFileSync(join(alloy.folder, name), 'utf8')).toMatch(/^1\r?\n00:00:\d\d,\d{3} --> /);
});

/** The hash of the film the server makes, without holding it. */
function wanted(megabytes: number): string {
  const film = readFileSync(join(MEDIA, 'clip.mp4'));
  const digest = createHash('sha256').update(film);
  for (let i = 0; i < megabytes; i++) digest.update(bigPiece(film, megabytes, film.length + i * 1024 * 1024));
  return digest.digest('hex');
}
const hashFile = (path: string) =>
  new Promise<string>((resolve, reject) => {
    const digest = createHash('sha256');
    createReadStream(path)
      .on('data', (d) => digest.update(d))
      .on('end', () => resolve(digest.digest('hex')))
      .on('error', reject);
  });
/** What the extension keeps on disk for files on their way. */
const held = (panel: Page) =>
  panel.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    try {
      const folder = await root.getDirectoryHandle('saving');
      for await (const name of (folder as unknown as { keys: () => AsyncIterable<string> }).keys())
        names.push(name);
    } catch {
      // There is no folder yet.
    }
    return names.length;
  });

for (const size of [70, 300]) {
  test(`a ${size} MiB transfer arrives intact and releases its local staging file @windows`, async ({
    alloy,
  }) => {
    test.setTimeout(120_000);
    await alloy.open(`files.html?src=/big/${size}/clip.mp4&title=Long`);
    const panel = await alloy.panel('Downloads');
    await button(panel, 'Save Long').click();
    await expect(outcome(panel)).toHaveText('Saved', { timeout: 90_000 });
    expect(await hashFile(join(alloy.folder, 'Long.mp4'))).toBe(wanted(size));
    await expect.poll(() => held(panel)).toBe(0);
    await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
  });
}

/** Memory of its own of every process of this browser, by kind, in MB. */
function memory(alloy: Alloy): number {
  let total = 0;
  for (const pid of readdirSync('/proc').filter((n) => /^\d+$/.test(n)))
    try {
      if (!readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(alloy.profile)) continue;
      total +=
        Number(/^RssAnon:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024;
    } catch {
      // It ended meanwhile.
    }
  return total;
}

test('a film far over the old limit arrives whole, in bounded memory, and leaves nothing behind @linux-desktop', async ({
  alloy,
}, info) => {
  test.setTimeout(240_000);
  const SIZE = Number(process.env.ALLOY_BIG_MB ?? 300);
  await alloy.open(`files.html?src=/big/${SIZE}/clip.mp4&title=Long`);
  const panel = await alloy.panel('Downloads');
  await expect(button(panel, 'Save Long')).not.toHaveAttribute('aria-disabled', 'true');
  await panel.waitForTimeout(1500);
  const before = memory(alloy);
  let peak = 0;
  const began = Date.now();
  await button(panel, 'Save Long').click();
  await expect
    .poll(
      async () => {
        peak = Math.max(peak, memory(alloy) - before);
        const [last] = (await alloy.state()).downloads;
        return `${last?.status} ${last?.error} ${last?.received}`;
      },
      { timeout: 200_000, intervals: [150] },
    )
    .toBe(`completed null ${65_470 + SIZE * 1024 * 1024}`);
  const seconds = (Date.now() - began) / 1000;
  expect(await hashFile(join(alloy.folder, 'Long.mp4'))).toBe(wanted(SIZE));
  info.annotations.push({
    type: 'cost',
    description: JSON.stringify({ SIZE, peak: Math.round(peak), seconds }),
  });
  // Far less than the file, whatever its size.
  expect(peak).toBeLessThan(200);
  await expect.poll(() => held(panel)).toBe(0);
  await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
  // The sound of the same film needs its index and its sound, not the rest.
  await panel.getByText('Details', { exact: true }).click();
  await button(panel, 'Save only the sound of Long').click();
  await expect.poll(() => Object.keys(alloy.files()), { timeout: 100_000 }).toContain('Long.m4a');
  expect(statSync(join(alloy.folder, 'Long.m4a')).size).toBeLessThan(30_000);
});

test('giving up, a closed tab and a stopped worker each end a long read and clean up', async ({ alloy }) => {
  test.setTimeout(120_000);
  const panel = await alloy.panel('Downloads');
  const begin = async () => {
    const page = await alloy.open('files.html?src=/big/400/clip.mp4%3Frate=20&title=Long');
    await show(panel, 'Detected');
    await button(panel, 'Save Long').click();
    await expect(panel.locator('.resource .meta')).toContainText(/ MB of 400(\.\d)? MB/);
    expect(await held(panel)).toBeGreaterThan(0);
    return page;
  };
  const clean = async () => {
    await expect.poll(() => held(panel)).toBe(0);
    await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
    expect(alloy.files()).toEqual({});
  };
  let page = await begin();
  await show(panel, 'Queue');
  await button(panel, 'Cancel Long.mp4').click();
  await clean();
  await page.close();

  page = await begin();
  await page.close();
  await show(panel, 'Queue');
  await expect(panel.getByText('The connection was lost.')).toBeVisible();
  await clean();

  page = await begin();
  await alloy.stopWorker();
  await panel.evaluate(() =>
    chrome.runtime.sendMessage({ to: 'worker', type: 'download.refresh', params: {} }),
  );
  await show(panel, 'Queue');
  await expect(panel.getByText('Chrome has no record of how this ended')).toBeVisible();
  await clean();
  // And the next one works.
  await page.goto('http://localhost:8981/files.html?title=Next');
  await show(panel, 'Detected');
  await button(panel, 'Save Next').click();
  await expect.poll(() => Object.keys(alloy.files())).toEqual(['Next.mp4']);
});

test('saving a file and controlling sound do not end each other @linux-desktop', async ({ alloy }) => {
  const tone = await alloy.tone(440);
  await alloy.capture(tone);
  const film = await alloy.open('files.html?src=/slow/clip.mp4&title=Film');
  await player(alloy, film);
  const panel = await alloy.panel('Downloads');
  await button(panel, 'Save Film').click();
  await expect(panel.locator('.resource .meta')).toContainText(/ KB of 64 KB/);
  await alloy.hear({ 440: -20 });
  await panel.evaluate(async () => {
    const { state } = await chrome.storage.session.get('state');
    const { tabId } = (state as { sessions: { tabId: number }[] }).sessions[0] ?? { tabId: -1 };
    await chrome.runtime.sendMessage({ to: 'worker', type: 'capture.stop', params: { tabId } });
  });
  await expect.poll(() => Object.keys(alloy.files())).toEqual(['Film.mp4']);
  await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
});
