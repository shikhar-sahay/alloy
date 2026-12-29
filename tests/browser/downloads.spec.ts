import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { DownloadRecord } from '../../src/core/downloads.ts';
import { expect, hash, test, type Alloy } from './support/alloy.ts';
import { show } from './support/downloads.ts';

test.use({ allSites: true, mayDownload: true });

const SHOTS = 'test-results/screens';
const MEDIA = join(import.meta.dirname, '../fixtures/media');
const MP4 = hash(join(MEDIA, 'clip.mp4'));
const WEBM = hash(join(MEDIA, 'clip.webm'));

const save = (panel: Page) => panel.getByRole('button', { name: /^Save / }).first();
/** Files under Queue or History, whichever is open. */
const list = (panel: Page) =>
  panel.getByRole('region', { name: /^(In progress|Not saved|Saved with Alloy)$/ }).getByRole('listitem');
/** The line under a detected file that says how the last wish for it is doing. */
const outcome = (panel: Page) => panel.locator('.resource .meta .state');
const records = (alloy: Alloy): Promise<DownloadRecord[]> => alloy.state().then((s) => s.downloads);
/** What Chrome itself says, for comparison. */
const inChrome = (panel: Page) =>
  panel.evaluate(() => chrome.downloads.search({}).then((all) => all.map((d) => [d.state, d.error ?? null])));

async function ready(alloy: Alloy, query = ''): Promise<Page> {
  await alloy.open(`files.html${query}`);
  const panel = await alloy.panel('Downloads');
  await expect(save(panel)).toBeVisible();
  // Until the worker has answered, the button says that downloads are not allowed yet.
  await expect(save(panel)).not.toHaveAttribute('aria-disabled', 'true');
  return panel;
}

test('an MP4 and a WebM arrive intact, with the names that were promised', async ({ alloy }) => {
  const page = await alloy.open('files.html?both');
  const panel = await alloy.panel('Downloads');
  await expect(panel.locator('.resource p', { hasText: 'MP4, 320 × 180, 0:06' })).toBeVisible();
  await panel.screenshot({ path: `${SHOTS}/downloads-ready.png`, fullPage: true });
  await save(panel).click();
  await expect(outcome(panel)).toHaveText('Saved');
  expect(alloy.files()).toEqual({ 'Harbour film.mp4': MP4 });
  await page.goto(`${page.url().split('?')[0]}?src=/media/clip.webm`);
  await expect(panel.getByText('WebM, 160 × 90, 0:06')).toBeVisible();
  await panel.getByText('Details', { exact: true }).click();
  await panel.getByLabel('File name', { exact: true }).fill('../My: "take" 2?.mp4');
  await expect(panel.getByText('Saves as My take 2.webm')).toBeVisible();
  await panel.screenshot({ path: `${SHOTS}/downloads-options.png`, fullPage: true });
  await save(panel).click();
  await show(panel, 'History');
  await expect(list(panel).getByText('Saved')).toHaveCount(2);
  expect(alloy.files()).toEqual({ 'Harbour film.mp4': MP4, 'My take 2.webm': WEBM });
  await panel.screenshot({ path: `${SHOTS}/downloads-saved.png`, fullPage: true });
  // Saving did not disturb the player.
  expect(await page.locator('video').evaluate((v: HTMLVideoElement) => v.error)).toBeNull();
});

test('a second copy gets its own name, and nothing is saved just by playing', async ({ alloy }) => {
  const page = await alloy.open('files.html');
  await page.locator('video').evaluate((v: HTMLVideoElement) => v.play());
  await page.waitForTimeout(1000);
  expect(alloy.files()).toEqual({});
  const panel = await alloy.panel('Downloads');
  await save(panel).click();
  await expect(outcome(panel)).toHaveText('Saved');
  await save(panel).click();
  await show(panel, 'History');
  await expect(list(panel).getByText('Saved')).toHaveCount(2);
  expect(alloy.files()).toEqual({ 'Harbour film.mp4': MP4, 'Harbour film (1).mp4': MP4 });
  await expect(list(panel).getByRole('heading', { name: 'Harbour film (1).mp4' })).toBeVisible();
});

test('three concurrent Save requests for one player start one download', async ({ alloy }) => {
  const panel = await ready(alloy, '?src=/slow/clip.mp4');
  const tab = (await alloy.state()).tabs.find((entry) => entry.title === 'Harbour film');
  const frame = tab?.frames[0];
  const player = frame?.elements[0];
  const file = player?.saving.files[0];
  if (!tab || !frame || !player || !file) throw new Error('The loaded fixture has no eligible file');
  const results = await panel.evaluate(
    (params) =>
      Promise.all(
        Array.from({ length: 3 }, () =>
          chrome.runtime.sendMessage({ to: 'worker', type: 'download.start', params }),
        ),
      ) as Promise<{ ok: boolean; code?: string }[]>,
    {
      target: { tabId: tab.tabId, documentId: frame.documentId, mediaId: player.mediaId },
      fileId: file.fileId,
      name: 'Harbour film',
      part: 'whole',
    },
  );
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect(results.filter((result) => result.code === 'already-saving')).toHaveLength(2);
  await expect(outcome(panel)).toHaveText('Saved');
  await show(panel, 'History');
  await expect(list(panel)).toHaveCount(1);
  expect(await inChrome(panel)).toEqual([['complete', null]]);
  expect(Object.keys(alloy.files())).toEqual(['Harbour film.mp4']);
});

test('the file read shows measured bytes and does not assume an unknown total', async ({ alloy }) => {
  const panel = await ready(alloy, '?src=/slow/clip.mp4');
  await save(panel).click();
  await show(panel, 'Queue');
  const bar = panel.getByRole('progressbar', { name: 'Progress of Harbour film.mp4' });
  await expect(list(panel).getByText(/ KB of 64 KB/)).toBeVisible();
  await expect.poll(() => bar.getAttribute('value').then(Number)).toBeGreaterThan(10_000);
  const seen = Number(await bar.getAttribute('value'));
  expect(seen).toBeLessThan(65_470);
  expect(await bar.getAttribute('max')).toBe('65470');
  expect(await inChrome(panel)).toEqual([]);
  await panel.screenshot({ path: `${SHOTS}/downloads-progress.png`, fullPage: true });
  await expect.poll(() => alloy.files()).toEqual({ 'Harbour film.mp4': MP4 });

  await alloy.open('files.html?src=/endless/clip.webm&title=Endless');
  await show(panel, 'Detected');
  await panel.getByRole('button', { name: 'Save Endless', exact: true }).click();
  await show(panel, 'Queue');
  const unknown = panel.getByRole('progressbar', { name: 'Progress of Endless.webm' });
  await expect(list(panel).getByText('total size not known')).toBeVisible();
  expect(await unknown.getAttribute('value')).toBeNull();
  await panel.screenshot({ path: `${SHOTS}/downloads-unknown-size.png`, fullPage: true });
  await expect.poll(() => alloy.files()['Endless.webm']).toBe(WEBM);
});

test('cancelling during the read stops before Chrome and leaves no file', async ({ alloy }) => {
  const panel = await ready(alloy, '?src=/slow/clip.mp4');
  await save(panel).click();
  await show(panel, 'Queue');
  await panel.getByRole('button', { name: /^Cancel / }).click();
  await show(panel, 'History');
  await expect(list(panel).getByText('Cancelled')).toBeVisible();
  expect(await inChrome(panel)).toEqual([]);
  await panel.waitForTimeout(1500);
  expect(alloy.files()).toEqual({});
});

test.describe('files that go wrong are never called saved', () => {
  for (const [path, words] of [
    ['/moved/clip.mp4', 'The file link redirects. Alloy stopped before following it.'],
    ['/moved-here/clip.webm', 'The file link redirects. Alloy stopped before following it.'],
    ['/liar/clip.mp4', 'The site sent something other than the expected file'],
    ['/gone/clip.mp4', 'The site did not provide this file.'],
    ['/refused/clip.mp4', 'The site refused to give the file.'],
  ] as const) {
    test(path, async ({ alloy }) => {
      const panel = await ready(alloy, `?src=${path}`);
      await save(panel).click();
      await show(panel, 'Queue');
      await expect(list(panel).getByText('Not saved')).toBeVisible();
      await expect(list(panel).getByText(words)).toBeVisible();
      await expect.poll(() => alloy.files()).toEqual({});
      expect(await inChrome(panel)).toEqual([]);
      if (path.startsWith('/moved'))
        await panel.screenshot({ path: `${SHOTS}/downloads-failed.png`, fullPage: true });
    });
  }

  test('a connection that keeps breaking', async ({ alloy }) => {
    const panel = await ready(alloy, '?src=/cut/clip.mp4');
    await save(panel).click();
    await show(panel, 'Queue');
    await expect(list(panel).getByText('The connection was lost.')).toBeVisible();
    await expect(list(panel).getByText('Saved', { exact: true })).toHaveCount(0);
    expect(alloy.files()).toEqual({});
  });

  test('a connection with no response headers times out and the next file is saved', async ({ alloy }) => {
    test.setTimeout(100_000);
    const panel = await ready(alloy, '?src=/hanging/clip.mp4&title=Harbour film');
    await alloy.open('files.html?title=Next');
    await panel.getByRole('button', { name: 'Save Harbour film', exact: true }).click();
    await panel.getByRole('button', { name: 'Save Next' }).click();
    await show(panel, 'Queue');
    await expect(list(panel).getByText('The connection was lost.')).toBeVisible({ timeout: 75_000 });
    await expect.poll(() => Object.keys(alloy.files())).toEqual(['Next.mp4']);
  });
});

test('streams, protected players and personal links explain themselves and offer nothing', async ({
  alloy,
}) => {
  const streams = await alloy.open('streams.html');
  await expect(streams.locator('body[data-ready]')).toBeVisible();
  await alloy.open('files.html?src=media/clip.mp4%3Ftoken%3Dabc&title=Personal');
  await alloy.open('files.html?nodownload&title=Turned off');
  await alloy.open('files.html?src=/media/clip.webm&type=video/mp4&title=Mislabelled');
  const panel = await alloy.panel('Downloads');
  const under = (name: string) => panel.locator('.category', { has: panel.getByRole('heading', { name }) });
  await expect(under('Streaming media').getByText('The site sends this in pieces')).toHaveCount(2);
  await expect(under('Streaming media').getByText('This comes from a call, a camera')).toHaveCount(1);
  await expect(under('Video').getByText('This media is protected against copying.')).toHaveCount(1);
  await expect(under('Video').getByText('The link is personal or expires')).toHaveCount(1);
  await expect(under('Video').getByText('The site turned off saving')).toHaveCount(1);
  await expect(under('Video').getByText('Alloy does not know this kind of file.')).toHaveCount(1);
  await expect(save(panel)).toHaveCount(0);
  await panel.screenshot({ path: `${SHOTS}/downloads-blocked.png`, fullPage: true });
  await alloy.panel('Overview');
  await expect(panel.getByRole('button', { name: 'Save this video' })).toHaveCount(0);
  // A page that is asked for its token must not have leaked it either.
  expect(JSON.stringify(await alloy.state())).not.toContain('token=abc');
});

test('a player that changed since it was shown is refused', async ({ alloy }) => {
  const page = await alloy.open('files.html');
  const panel = await alloy.panel('Downloads');
  await expect(save(panel)).toBeVisible();
  const { tabs } = await alloy.state();
  const frame = tabs[0]?.frames[0];
  const element = frame?.elements[0];
  await page.locator('video').evaluate((v: HTMLVideoElement) => {
    v.src = 'media/clip.webm';
  });
  const reply: unknown = await panel.evaluate(
    (params) => chrome.runtime.sendMessage({ to: 'worker', type: 'download.start', params }),
    {
      target: { tabId: tabs[0]?.tabId, documentId: frame?.documentId, mediaId: element?.mediaId },
      fileId: element?.saving.files[0]?.fileId,
      name: null,
      part: 'whole',
    },
  );
  expect(reply).toMatchObject({ ok: false, code: 'stale-target' });
  expect(alloy.files()).toEqual({});
});

test('a file read survives leaving Downloads while the media tab and worker remain', async ({ alloy }) => {
  const panel = await ready(alloy, '?src=/slow/clip.mp4');
  await save(panel).click();
  await expect(panel.locator('.resource .meta').getByText(/ KB of 64 KB/)).toBeVisible();
  await alloy.panel('Overview');
  await expect.poll(() => alloy.files()['Harbour film.mp4']).toBe(MP4);
  await alloy.panel('Downloads');
  await expect(outcome(panel)).toHaveText('Saved');
  expect(await records(alloy)).toHaveLength(1);
});

test('a worker stopped before handoff does not attach the pending read to another Chrome transfer', async ({
  alloy,
}) => {
  const panel = await ready(alloy, '?src=/slow/clip.mp4');
  await save(panel).click();
  await expect(panel.locator('.resource .meta').getByText(/ KB of 64 KB/)).toBeVisible();
  await alloy.stopWorker();
  await panel.evaluate(() =>
    chrome.runtime.sendMessage({ to: 'worker', type: 'download.refresh', params: {} }),
  );
  await show(panel, 'Queue');
  await expect(list(panel).getByText('Chrome has no record of how this ended')).toBeVisible();
  expect(await inChrome(panel)).toEqual([]);
});

/** One tab per file, because a queue is about files from different places. */
async function line(alloy: Alloy, files: Record<string, string>): Promise<Page> {
  for (const [title, path] of Object.entries(files))
    await alloy.open(`files.html?src=${path}&title=${title}`);
  const panel = await alloy.panel('Downloads');
  await expect(panel.getByRole('button', { name: /^Save / })).toHaveCount(Object.keys(files).length + 1); // And Save all.
  for (const title of Object.keys(files))
    await panel.getByRole('button', { name: `Save ${title}`, exact: true }).click();
  await show(panel, 'Queue');
  return panel;
}
const entry = (panel: Page, name: string) => list(panel).filter({ hasText: name });

test('files wait their turn, and one that fails does not hold up the next', async ({ alloy }) => {
  const panel = await line(alloy, {
    First: '/slow/clip.mp4',
    Second: '/gone/clip.mp4',
    Third: '/slow/clip.webm',
    Fourth: '/media/clip.mp4',
  });
  await expect(entry(panel, 'Second.mp4')).toContainText('Next');
  await expect(entry(panel, 'Fourth.mp4')).toContainText('Number 3 in line');
  // One bar, for the one file that is being read. The others claim no progress.
  await expect(panel.getByRole('progressbar')).toHaveCount(1);
  await panel.screenshot({ path: `${SHOTS}/downloads-queue.png`, fullPage: true });
  await expect.poll(() => alloy.files()['First.mp4'], { timeout: 25_000 }).toBe(MP4);
  await expect(entry(panel, 'Second.mp4')).toContainText('The site did not provide this file.');
  await expect
    .poll(() => Object.keys(alloy.files()).sort(), { timeout: 15_000 })
    .toEqual(['First.mp4', 'Fourth.mp4', 'Third.webm']);
  expect(alloy.files()).toEqual({ 'First.mp4': MP4, 'Third.webm': WEBM, 'Fourth.mp4': MP4 });
  // Chrome got them in the order they were asked for.
  const order = (await records(alloy)).filter((d) => d.chromeId !== null).map((d) => d.name);
  expect(order.reverse()).toEqual(['First.mp4', 'Third.webm', 'Fourth.mp4']);
});

test('a waiting and an active file can be cancelled, and the rest goes on', async ({ alloy }) => {
  const panel = await line(alloy, {
    First: '/slow/clip.mp4',
    Second: '/slow/clip.webm',
    Third: '/media/clip.mp4',
  });
  await panel.getByRole('button', { name: 'Cancel Second.webm' }).click();
  await panel.getByRole('button', { name: 'Cancel First.mp4' }).click();
  await expect.poll(() => alloy.files()).toEqual({ 'Third.mp4': MP4 });
  await show(panel, 'History');
  await expect(entry(panel, 'Second.webm')).toContainText('Cancelled');
  await expect(entry(panel, 'First.mp4')).toContainText('Cancelled');
  // Asking again is a new wish, and takes the old entry's place.
  await panel.getByRole('button', { name: 'Try Second.webm again' }).click();
  await expect.poll(() => alloy.files()['Second.webm']).toBe(WEBM);
  await expect(entry(panel, 'Second.webm')).toHaveCount(1);
});

test('a page that moved on before its turn is refused, and the next one is not', async ({ alloy }) => {
  const first = await alloy.open('files.html?src=/slow/clip.mp4&title=First');
  const second = await alloy.open('files.html?title=Second');
  await alloy.open('files.html?title=Third');
  const panel = await alloy.panel('Downloads');
  for (const title of ['First', 'Second', 'Third'])
    await panel.getByRole('button', { name: `Save ${title}`, exact: true }).click();
  await show(panel, 'Queue');
  // Same address, new document. It is not the page the user chose from.
  await second.reload();
  await expect(entry(panel, 'Second.mp4').filter({ hasText: 'Not saved' })).toHaveCount(1, {
    timeout: 12_000,
  });
  await expect.poll(() => alloy.files()).toEqual({ 'First.mp4': MP4, 'Third.mp4': MP4 });
  await expect(first.locator('video')).toHaveCount(1);
});

test('a new worker neither starts the files that waited nor forgets them', async ({ alloy }) => {
  const panel = await line(alloy, { First: '/slow/clip.mp4', Second: '/media/clip.webm' });
  await expect(entry(panel, 'Second.webm')).toContainText('Next');
  await alloy.stopWorker();
  await panel.evaluate(() =>
    chrome.runtime.sendMessage({ to: 'worker', type: 'download.refresh', params: {} }),
  );
  await expect(entry(panel, 'Second.webm')).toContainText('Interrupted');
  await panel.screenshot({ path: `${SHOTS}/downloads-queue-lost.png`, fullPage: true });
  await panel.waitForTimeout(2000);
  expect(alloy.files()).toEqual({});
  await panel.getByRole('button', { name: 'Try Second.webm again' }).click();
  await expect.poll(() => alloy.files()).toEqual({ 'Second.webm': WEBM });
});

test('the list goes only when asked, and takes neither the file nor Chrome’s record with it', async ({
  alloy,
}) => {
  const panel = await ready(alloy);
  await save(panel).click();
  await expect(outcome(panel)).toHaveText('Saved');
  await show(panel, 'History');
  const stored = () => panel.evaluate(() => chrome.storage.local.get('downloads'));
  expect(await stored()).toEqual({});
  await panel.getByRole('switch', { name: 'Keep this list after Chrome closes' }).click();
  await expect.poll(async () => JSON.stringify(await stored())).toContain('Harbour film.mp4');
  expect(JSON.stringify(await stored())).not.toMatch(/localhost|http/);

  // Reloading the extension clears session storage, as closing Chrome does.
  await panel.evaluate(() => chrome.storage.session.clear());
  await alloy.stopWorker();
  await panel.reload();
  await alloy.panel('Downloads');
  await show(panel, 'History');
  await expect(list(panel).getByRole('heading', { name: 'Harbour film.mp4' })).toBeVisible();

  await panel.getByRole('button', { name: 'Clear list' }).click();
  await expect(panel.getByText('No downloads yet')).toBeVisible();
  expect(await stored()).toMatchObject({ downloads: { items: [] } });
  expect(alloy.files()).toEqual({ 'Harbour film.mp4': MP4 });
  expect(await inChrome(panel)).toEqual([['complete', null]]);
  await panel.getByRole('switch', { name: 'Keep this list after Chrome closes' }).click();
  await expect.poll(stored).toEqual({});
});

test('Overview leads to Downloads instead of saving at once', async ({ alloy }) => {
  await alloy.open('files.html');
  const panel = await alloy.panel('Overview');
  await panel.getByRole('button', { name: 'Save this video' }).click();
  await expect(save(panel)).toBeVisible();
  expect(await records(alloy)).toEqual([]);
});
