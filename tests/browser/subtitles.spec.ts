import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { OTHER_SITE } from '../fixtures/server.ts';
import { expect, test, type Alloy } from './support/alloy.ts';
import { get, play, player, send } from './support/film.ts';

test.use({ allSites: true });

const SHOTS = 'test-results/screens';
const transcript = (panel: Page) => panel.getByRole('region', { name: 'Transcript' });
const rows = (panel: Page) => transcript(panel).locator('.segment');
const row = (panel: Page, text: string | RegExp) => rows(panel).filter({ hasText: text });
const modes = (page: Page) =>
  page.evaluate(() => [...(document.querySelector('video')?.textTracks ?? [])].map((t) => t.mode));
/** The words of Alloy's captions, read from the pixels' source: a closed tree that only the debugger can enter. */
async function onScreen(alloy: Alloy, page: Page): Promise<string | null> {
  const cdp = await alloy.context.newCDPSession(page);
  const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: DomNode };
  await cdp.detach();
  const host = search(root, (n) => n.localName === 'alloy-captions');
  return host ? words(host.shadowRoots?.[0]) : null;
}
interface DomNode {
  localName: string;
  nodeType: number;
  nodeValue: string;
  children?: DomNode[];
  shadowRoots?: DomNode[];
}
function search(node: DomNode, wanted: (n: DomNode) => boolean): DomNode | null {
  if (wanted(node)) return node;
  for (const child of node.children ?? []) {
    const found = search(child, wanted);
    if (found) return found;
  }
  return null;
}
function words(node: DomNode | undefined): string {
  if (!node || node.localName === 'style') return '';
  return node.nodeType === 3 ? node.nodeValue : (node.children ?? []).map(words).join('');
}
const seekPage = (page: Page, time: number) =>
  page.evaluate((t) => {
    const v = document.querySelector('video');
    if (v) v.currentTime = t;
  }, time);

/** Opens the fixture and the Subtitles view, with one track read if a name is given. */
async function ready(alloy: Alloy, query = '', name?: string): Promise<{ page: Page; panel: Page }> {
  const page = await alloy.open(`captions.html${query}`);
  const panel = await alloy.panel('Subtitles');
  await expect(panel.getByRole('heading', { level: 2, name: await page.title() })).toBeVisible();
  if (name) {
    await panel.getByRole('button', { name: `Open ${name}`, exact: true }).click();
    await expect(transcript(panel)).toBeVisible();
  }
  return { page, panel };
}
/** Saves through the interface, and returns what is in the file on disk. */
async function save(alloy: Alloy, panel: Page, format: string, file: string): Promise<string> {
  const button = panel.getByRole('button', { name: format });
  if (!(await button.isVisible())) await tray(panel, 'Save as a file').click();
  await button.click();
  await expect.poll(() => Object.keys(alloy.files())).toContain(file);
  return readFileSync(join(alloy.folder, file), 'utf8');
}
const tray = (panel: Page, title: string) => panel.locator('summary', { hasText: title });
const input = (panel: Page) => panel.locator('input[type=file]');

async function waitingCaption(alloy: Alloy) {
  const page = await alloy.open('captions.html?tracks=en,hi&src=clip.webm');
  const { target, e } = await player(alloy, page);
  const [track, alternate] = e.textTracks;
  if (!track || !alternate) throw new Error('The fixture tracks were not discovered');
  let resume: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (resume = resolve));
  await page.route('**/captions/en.vtt', async (route) => {
    await gate;
    // Changing source or access can cancel the browser's request while it waits.
    await route.continue().catch(() => undefined);
  });
  const arrived = page.waitForRequest('**/captions/en.vtt');
  const shown = send(alloy, 'text.show', { target, trackId: track.trackId, offset: 0, hidesSite: false });
  const complete = async (change: () => Promise<void>) => {
    try {
      await arrived;
      await change();
    } finally {
      resume();
    }
    return shown;
  };
  return { page, target, alternate, complete };
}

test('hiding captions supersedes a show request waiting for the browser to load its track', async ({
  alloy,
}) => {
  const { page, target, complete } = await waitingCaption(alloy);
  const prior = await complete(async () => {
    expect(await send(alloy, 'text.hide', { target })).toBe(true);
  });
  expect(prior).toBe('cancelled');
  expect(await onScreen(alloy, page)).toBeNull();
  expect(await modes(page)).toEqual(['disabled', 'disabled']);
});

test('changing the caption language supersedes a show request still reading the old track', async ({
  alloy,
}) => {
  const { page, target, alternate, complete } = await waitingCaption(alloy);
  const prior = await complete(async () => {
    expect(
      await send(alloy, 'text.show', { target, trackId: alternate.trackId, offset: 0, hidesSite: false }),
    ).toBe(true);
  });
  expect(prior).toBe('cancelled');
  await expect.poll(async () => (await player(alloy, page)).e.layer?.trackId).toBe(alternate.trackId);
  expect(await modes(page)).toEqual(['disabled', 'disabled']);
});

test('replacing the source while captions load invalidates the old media target', async ({ alloy }) => {
  const { page, target, complete } = await waitingCaption(alloy);
  const prior = await complete(async () => {
    await page.locator('video').evaluate((video: HTMLVideoElement) => {
      video.src = 'media/frames2997.webm';
      video.load();
    });
    await expect.poll(async () => (await player(alloy, page)).target.mediaId).not.toBe(target.mediaId);
  });
  expect(prior).toBe('stale-target');
  expect(await onScreen(alloy, page)).toBeNull();
});

test('withdrawing site access removes caption ownership while a track loads', async ({ alloy }) => {
  const { page, complete } = await waitingCaption(alloy);
  const prior = await complete(async () => {
    await expect(page.locator('alloy-speed')).toHaveCount(1);
    const chromeSettings = await alloy.context.newPage();
    await chromeSettings.goto('chrome://extensions');
    await chromeSettings.evaluate(async (extensionId) => {
      const api = (
        chrome as unknown as {
          developerPrivate: { updateExtensionConfiguration: (configuration: object) => Promise<void> };
        }
      ).developerPrivate;
      await api.updateExtensionConfiguration({ extensionId, hostAccess: 'ON_CLICK' });
    }, alloy.id);
    await chromeSettings.close();
    await expect(page.locator('alloy-speed')).toHaveCount(0);
  });
  expect(prior).toBe('cancelled');
  expect(await onScreen(alloy, page)).toBeNull();
  expect(await modes(page)).toEqual(['disabled', 'disabled']);
});

test('tracks are listed with what the page says about them, and reading one changes nothing on it', async ({
  alloy,
}) => {
  const { page, panel } = await ready(alloy);
  const list = panel.locator('.tracks').getByRole('listitem');
  await expect(list).toHaveCount(3);
  await expect(list.nth(0)).toContainText('English');
  await expect(list.nth(0)).toContainText('Captions');
  await expect(list.nth(1)).toContainText('हिन्दी');
  await expect(list.nth(1)).toContainText('Hindi');
  await expect(list.nth(2)).toContainText('Deutsch');
  await expect(list.nth(2)).toContainText('German');
  await panel.screenshot({ path: `${SHOTS}/subtitles-tracks.png`, fullPage: true });
  // Listing them did not make the browser fetch any.
  expect(
    await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name)),
  ).not.toContain('http://localhost:8981/captions/en.vtt');
  await panel.getByRole('button', { name: 'Open English' }).click();
  await expect(rows(panel)).toHaveCount(5);
  await expect(row(panel, 'Two boats are leaving')).toContainText('0:01');
  await expect(row(panel, 'Fish & chips <later>')).toHaveCount(1);
  expect(await modes(page)).toEqual(['disabled', 'disabled', 'disabled']);
  // Another language takes its place.
  await panel.getByRole('button', { name: 'Open हिन्दी' }).click();
  await expect(rows(panel)).toHaveCount(3);
  await expect(row(panel, 'दो नावें निकल रही हैं।')).toHaveCount(1);
  await expect(list.nth(1)).toContainText('Open');
  // A track the site shows keeps showing.
  await page.evaluate(() => {
    const [first] = document.querySelector('video')?.textTracks ?? [];
    if (first) first.mode = 'showing';
  });
  await expect(list.nth(0)).toContainText('on screen');
  await panel.getByRole('button', { name: 'Open English' }).click();
  await expect(rows(panel)).toHaveCount(5);
  expect(await modes(page)).toEqual(['showing', 'disabled', 'disabled']);
  // Nothing of it was stored.
  const stored = await panel.evaluate(async () =>
    JSON.stringify([await chrome.storage.session.get(), await chrome.storage.local.get()]),
  );
  expect(stored).not.toMatch(/boats|नावें/);
});

test('a track without a name, a broken one and one that never loads are each told apart', async ({
  alloy,
}) => {
  const { page, panel } = await ready(alloy, '?tracks=-de,broken,wrong,empty,missing');
  const list = panel.locator('.tracks').getByRole('listitem');
  await expect(list.nth(0)).toContainText('Subtitles 1');
  await expect(list.nth(0)).toContainText('language not given');
  await panel.getByRole('button', { name: 'Open broken' }).click();
  await expect(rows(panel)).toHaveCount(1);
  await expect(row(panel, 'The only good one')).toHaveCount(1);
  for (const [name, reason] of [
    ['wrong', /Chrome could not load this track/],
    ['missing', /Chrome could not load this track/],
    ['empty', /no text yet|track is empty/],
  ] as const) {
    await panel.getByRole('button', { name: `Open ${name}`, exact: true }).click();
    await expect(panel.getByText(reason).first()).toBeVisible();
  }
  await panel.screenshot({ path: `${SHOTS}/subtitles-problems.png`, fullPage: true });
  // A file on another site that does not allow it. The browser refuses, and Alloy does not go around that.
  await page.evaluate((other) => {
    (globalThis as unknown as { add: (n: string, c: object) => void }).add('en', {
      src: `${other}/captions/en.vtt`,
      label: 'Elsewhere',
    });
  }, OTHER_SITE);
  await panel.getByRole('button', { name: 'Open Elsewhere' }).click();
  await expect(list.nth(5)).toContainText(/Chrome could not load this track/);
  await expect(panel.getByRole('button', { name: 'Open Elsewhere' })).toHaveCount(0);
  await expect(panel.getByText('Save as a file')).toBeVisible(); // Of the broken track, which is still open.
});

test('text inside the media file is out of reach in this browser, and Alloy says so', async ({ alloy }) => {
  const { panel } = await ready(alloy, '?tracks=&src=inband.mp4');
  await expect(panel.getByText(/browser has no text track for this player/)).toBeVisible();
  await expect(panel.getByText('Save as a file')).toHaveCount(0);
});

test('a track made by a script is read as well, and grows while it is open', async ({ alloy }) => {
  const page = await alloy.open('captions.html?tracks=');
  await page.evaluate(() => {
    const v = document.querySelector('video');
    const track = v?.addTextTrack('captions', 'Live', 'en');
    track?.addCue(new VTTCue(0.5, 1.5, 'Said <b>first</b>'));
    (globalThis as unknown as { more: () => void }).more = () =>
      track?.addCue(new VTTCue(1.5, 2.5, 'Said next'));
  });
  const panel = await alloy.panel('Subtitles');
  await panel.getByRole('button', { name: 'Open Live' }).click();
  await expect(rows(panel)).toHaveCount(1);
  await panel.getByRole('searchbox').fill('said');
  await page.evaluate(() => (globalThis as unknown as { more: () => void }).more());
  // Chrome announces no new cues. The next news from the player brings them.
  await play(page);
  await expect(rows(panel)).toHaveCount(2);
  await expect(panel.getByRole('search').getByRole('status')).toHaveText('1 of 2');
  expect(await modes(page)).toEqual(['hidden']);
});

test('two views can read the same track at once', async ({ alloy }) => {
  const page = await alloy.open('captions.html');
  const { target, e } = await player(alloy, page);
  const panel = await alloy.panel();
  const counts = await panel.evaluate(
    (params) =>
      Promise.all(
        [1, 2, 3].map(() =>
          chrome.runtime
            .sendMessage<unknown, { value?: { cues: unknown[] } }>({
              to: 'worker',
              type: 'text.open',
              params,
            })
            .then((r) => r.value?.cues.length),
        ),
      ),
    { target, trackId: e.textTracks[0]?.trackId },
  );
  expect(counts).toEqual([5, 5, 5]);
  expect(await modes(page)).toEqual(['disabled', 'disabled', 'disabled']);
});

test('search finds words across segments, and goes round with buttons and keys', async ({ alloy }) => {
  const { panel } = await ready(alloy, '', 'English');
  const box = panel.getByRole('searchbox', { name: 'Search this transcript' });
  const status = panel.getByRole('search').getByRole('status');
  await box.fill('HARBOUR');
  await expect(status).toHaveText('1 of 2');
  await expect(panel.locator('mark')).toHaveCount(2);
  await panel.getByRole('button', { name: 'Next match' }).click();
  await expect(status).toHaveText('2 of 2');
  await expect(panel.locator('mark.current')).toHaveText('harbour');
  await expect(row(panel, 'quiet again').locator('mark.current')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Next match' }).click();
  await expect(status).toHaveText('1 of 2');
  await box.press('Shift+Enter');
  await expect(status).toHaveText('2 of 2');
  await box.fill('early. [a bell');
  await expect(status).toHaveText('1 of 1');
  await expect(panel.locator('mark')).toHaveCount(2);
  await box.fill('<img src=x onerror=alert(1)>');
  await expect(status).toHaveText('No matches');
  await expect(panel.getByRole('button', { name: 'Next match' })).toHaveAttribute('aria-disabled', 'true');
  await box.press('Escape');
  await expect(status).toHaveText('');
  await expect(panel.locator('mark')).toHaveCount(0);
});

test('a segment takes the video to its time, by pointer and by keyboard', async ({ alloy }) => {
  const { page, panel } = await ready(alloy, '', 'English');
  await row(panel, 'Fish & chips').click();
  await expect.poll(() => get(page, 'currentTime')).toBeCloseTo(3.2, 1);
  await expect(transcript(panel).getByText('At 0:03')).toBeVisible();
  await expect(row(panel, 'Fish & chips')).toHaveAttribute('aria-current', 'true');
  expect(await get(page, 'paused')).toBe(true);
  await panel.getByRole('button', { name: 'Next segment' }).click();
  await expect.poll(() => get(page, 'currentTime')).toBeCloseTo(4.25, 1);
  await panel.getByRole('button', { name: 'Next segment' }).click();
  await expect(transcript(panel).getByText('This is the last segment.')).toBeVisible();
  await panel.getByRole('button', { name: 'Previous segment' }).click();
  await expect.poll(() => get(page, 'currentTime')).toBeCloseTo(3.2, 1);
  // One stop for the Tab key, then arrows. Focus stays where it is while the video moves.
  await expect(transcript(panel).locator('.segment[tabindex="0"]')).toHaveCount(1);
  await row(panel, 'Fish & chips').focus();
  await panel.keyboard.press('Home');
  await expect(rows(panel).nth(0)).toBeFocused();
  await panel.keyboard.press('ArrowDown');
  await panel.keyboard.press('Enter');
  await expect.poll(() => get(page, 'currentTime')).toBeCloseTo(1.5, 1);
  await expect(rows(panel).nth(1)).toBeFocused();
  // Where two segments overlap, both are current.
  await seekPage(page, 2.2);
  await expect(transcript(panel).locator('[aria-current]')).toHaveCount(2);
  await play(page);
  await expect(row(panel, 'quiet again')).toHaveAttribute('aria-current', 'true');
  await panel.screenshot({ path: `${SHOTS}/subtitles-transcript.png`, fullPage: true });
});

test('a transcript ends with its media, and its old addresses are refused', async ({ alloy }) => {
  const { page, panel } = await ready(alloy, '', 'English');
  const { target, e } = await player(alloy, page);
  const trackId = e.textTracks[0]?.trackId ?? '';
  // Only the track goes.
  await page.evaluate(() => document.querySelector('track')?.remove());
  await expect(panel.getByText('The site removed this track, so its transcript was closed.')).toBeVisible();
  await expect(transcript(panel)).toHaveCount(0);
  expect(await send(alloy, 'text.open', { target, trackId })).toBe('track-gone');
  await panel.getByRole('button', { name: 'Open Deutsch' }).click();
  await expect(transcript(panel)).toBeVisible();
  // The next film in the same player, with the same address, length and tracks.
  await page.evaluate(() => {
    const v = document.querySelector('video');
    if (v) v.src = 'media/frames24.mp4?next';
  });
  await expect(panel.getByText(/player moved on to something else/)).toBeVisible();
  await expect(transcript(panel)).toHaveCount(0);
  expect(await send(alloy, 'media.command', { target, action: 'seek-exact', value: 1 })).toBe('stale-target');
  expect(await send(alloy, 'text.open', { target, trackId: 't2' })).toBe('stale-target');
  expect(await get(page, 'currentTime')).toBe(0);
  await panel.getByRole('button', { name: 'Open Deutsch' }).click();
  await expect(transcript(panel)).toBeVisible();
  await page.goto('http://localhost:8981/video.html');
  await expect(transcript(panel)).toHaveCount(0);
});

test('saved files hold the cues that were read, in each format', async ({ alloy }) => {
  const { page, panel } = await ready(alloy, '', 'English');
  const vtt = await save(alloy, panel, 'Save as WebVTT', 'Harbour film.en.vtt');
  expect(vtt).toMatch(/^WEBVTT\n/);
  expect(vtt).toContain('00:00:00.500 --> 00:00:01.500 ');
  // The browser is the independent reader of what Alloy wrote.
  const reread = await page.evaluate(async (text) => {
    const v = document.createElement('video');
    const t = document.createElement('track');
    t.src = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
    v.append(t);
    t.track.mode = 'hidden';
    await new Promise((done, fail) => {
      t.onload = done;
      t.onerror = fail;
    });
    return [...(t.track.cues ?? [])].map((c) => {
      const cue = c as VTTCue;
      return [cue.startTime, cue.endTime, cue.text, cue.line, cue.align];
    });
  }, vtt);
  expect(reread).toEqual([
    [0.5, 1.5, 'The <b>harbour</b> wakes up.', 10, 'start'],
    [1.5, 2.5, '<v Mara>Two boats are leaving,\none of them early.', 'auto', 'center'],
    [2, 3.2, '[A bell rings]', 'auto', 'center'],
    [3.2, 4, 'Fish &amp; chips &lt;later&gt;', 'auto', 'center'],
    [4.25, 5.75, '<i>The harbour</i> is quiet again.', 'auto', 'center'],
  ]);
  await expect(panel.getByText(/SubRip cannot hold/)).toBeVisible();
  await panel.screenshot({ path: `${SHOTS}/subtitles-save.png`, fullPage: true });
  const srt = await save(alloy, panel, 'Save as SubRip', 'Harbour film.en.srt');
  expect(srt.split('\r\n\r\n')[1]).toBe(
    '2\r\n00:00:01,500 --> 00:00:02,500\r\nMara: Two boats are leaving,\r\none of them early.',
  );
  expect(srt).toContain('Fish & chips ‹later>');
  const text = await save(alloy, panel, 'Save the transcript as text', 'Harbour film.en.txt');
  expect(text).toContain('Harbour film');
  expect(text).toMatch(/00:00:03\] Fish & chips <later>/);
  // A name in another script, whole.
  await panel.getByRole('button', { name: 'Open हिन्दी' }).click();
  await expect(rows(panel)).toHaveCount(3);
  expect(await save(alloy, panel, 'Save as SubRip', 'Harbour film.hi.srt')).toContain('बंदरगाह जाग रहा है।');
});

test('a file of the user’s own is read, converted both ways, and never sent anywhere', async ({ alloy }) => {
  const panel = await alloy.panel('Subtitles');
  await expect(panel.getByText('No player found')).toBeVisible();
  const source =
    '1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>First</i> & last\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nनमस्ते\r\n';
  const path = join(alloy.folder, '../mine.srt');
  writeFileSync(path, source);
  await input(panel).setInputFiles(path);
  await expect(rows(panel)).toHaveCount(2);
  await expect(row(panel, 'First & last')).toHaveAttribute('aria-disabled', 'true');
  const vtt = await save(alloy, panel, 'Save as WebVTT', 'mine.vtt');
  expect(vtt).toContain('00:00:01.000 --> 00:00:02.500\n<i>First</i> &amp; last');
  // And back, from the file that was just written.
  await input(panel).setInputFiles(join(alloy.folder, 'mine.vtt'));
  await expect(rows(panel)).toHaveCount(2);
  expect(await save(alloy, panel, 'Save as SubRip', 'mine.srt')).toBe(source);
  expect(readFileSync(path, 'utf8')).toBe(source);
  for (const [name, bytes, reason] of [
    ['photo.srt', Buffer.from([0x89, 0x50, 0xff, 0x00, 0xc3]), /UTF-8/],
    ['page.vtt', Buffer.from('<html><script>alert(1)</script>'), /not.*(WebVTT|SubRip)/i],
  ] as const) {
    const bad = join(alloy.folder, `../${name}`);
    writeFileSync(bad, bytes);
    await input(panel).setInputFiles(bad);
    await expect(panel.getByRole('status').filter({ hasText: reason })).toBeVisible();
  }
});

test('a shift moves what is shown, sought and saved by the same amount, once', async ({ alloy }) => {
  const { page, panel } = await ready(alloy, '?show=0', 'English');
  await panel.getByRole('switch', { name: 'Show on the video' }).click();
  await seekPage(page, 1);
  await expect.poll(() => onScreen(alloy, page)).toBe('The harbour wakes up.');
  // The site's own captions step aside, and only while Alloy's are there.
  expect((await modes(page))[0]).toBe('hidden');
  await page.screenshot({ path: `${SHOTS}/captions-on-video.png` });
  await tray(panel, 'Timing').click();
  await panel.getByRole('button', { name: 'Half a second later' }).click();
  await panel.getByRole('button', { name: 'Half a second later' }).click();
  await panel.getByRole('button', { name: 'A tenth of a second later' }).click();
  await expect(panel.getByRole('textbox', { name: 'Shift in seconds' })).toHaveValue('1.1');
  await expect.poll(() => onScreen(alloy, page)).toBe('');
  await seekPage(page, 2);
  await expect.poll(() => onScreen(alloy, page)).toBe('The harbour wakes up.');
  await row(panel, 'Fish & chips').click();
  await expect.poll(() => get(page, 'currentTime')).toBeCloseTo(4.3, 1);
  const vtt = await save(alloy, panel, 'Save as WebVTT', 'Harbour film.en.vtt');
  expect(vtt).toContain('00:00:01.600 --> 00:00:02.600');
  // The page's own cues were never touched.
  expect(
    await page.evaluate(() => document.querySelector('video')?.textTracks[0]?.cues?.[0]?.startTime),
  ).toBe(0.5);
  await panel.getByRole('button', { name: 'Reset timing' }).click();
  await seekPage(page, 1);
  await expect.poll(() => onScreen(alloy, page)).toBe('The harbour wakes up.');
  await panel.getByRole('textbox', { name: 'Shift in seconds' }).fill('-0.4');
  await panel.keyboard.press('Enter');
  await expect(row(panel, 'Two boats')).toContainText('0:01');
  await seekPage(page, 0.2);
  await expect.poll(() => onScreen(alloy, page)).toBe('The harbour wakes up.');
  await panel.getByRole('switch', { name: 'Show on the video' }).click();
  await expect.poll(() => onScreen(alloy, page)).toBeNull();
  expect((await modes(page))[0]).toBe('showing');
});

test('Alloy’s captions follow the video, fullscreen included, with the user’s look', async ({ alloy }) => {
  const { page, panel } = await ready(alloy, '', 'English');
  await panel.getByRole('switch', { name: 'Show on the video' }).click();
  await seekPage(page, 1.8);
  await expect.poll(() => onScreen(alloy, page)).toContain('Two boats are leaving,');
  await tray(panel, 'Look').click();
  await panel.getByText('Largest', { exact: true }).click();
  await panel.getByText('Yellow', { exact: true }).click();
  await panel.getByText('Top', { exact: true }).click();
  await panel.screenshot({ path: `${SHOTS}/subtitles-look.png`, fullPage: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/captions-styled.png` });
  await page.evaluate(() => {
    const h1 = document.querySelector('h1');
    if (h1) h1.onclick = () => void document.querySelector('#player')?.requestFullscreen();
  });
  await page.bringToFront();
  await page.locator('h1').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/captions-fullscreen.png` });
  const inFront = await page.evaluate(
    () => document.querySelector('alloy-captions')?.matches(':popover-open') ?? false,
  );
  expect(inFront).toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await panel.getByRole('button', { name: 'Reset look' }).click();
  await expect(panel.getByRole('radio', { name: 'Normal' })).toBeChecked();
  // Clicks go through to the player.
  expect(
    await page.evaluate(() => {
      const box = document.querySelector('video')?.getBoundingClientRect();
      return box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height * 0.9)?.tagName;
    }),
  ).toBe('VIDEO');
  // The next film does not inherit them.
  await page.evaluate(() => {
    const v = document.querySelector('video');
    if (v) v.src = 'media/clip.webm';
  });
  await expect.poll(() => onScreen(alloy, page)).toBeNull();
});

test('captions on the video follow a track that the page changes, and a video that the page moves', async ({
  alloy,
}) => {
  const page = await alloy.open('captions.html?tracks=');
  await page.evaluate(() => {
    const track = document.querySelector('video')?.addTextTrack('captions', 'Live', 'en');
    track?.addCue(new VTTCue(0, 1, 'Said first'));
    Object.assign(globalThis, {
      more: () => track?.addCue(new VTTCue(1, 3, 'Said later')),
      other: () => {
        for (const cue of [...(track?.cues ?? [])]) track?.removeCue(cue);
        track?.addCue(new VTTCue(1, 3, 'Said instead'));
      },
    });
  });
  const panel = await alloy.panel('Subtitles');
  await panel.getByRole('button', { name: 'Open Live' }).click();
  await panel.getByRole('switch', { name: 'Show on the video' }).click();
  await expect.poll(() => onScreen(alloy, page)).toBe('Said first');
  await page.evaluate(() => (globalThis as unknown as { more: () => void }).more());
  await seekPage(page, 1.5);
  await expect.poll(() => onScreen(alloy, page)).toBe('Said later');
  await page.evaluate(() => (globalThis as unknown as { other: () => void }).other());
  await seekPage(page, 1.6);
  await expect.poll(() => onScreen(alloy, page)).toBe('Said instead');
  // Moved without a scroll, a new size or anything else that is announced.
  const top = () =>
    page.evaluate(() => document.querySelector('alloy-captions')?.getBoundingClientRect().top ?? -1);
  expect(await top()).toBeLessThan(5);
  await page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('#player');
    if (box) box.style.transform = 'translateY(90px)';
  });
  await seekPage(page, 1.7);
  await expect.poll(top).toBeCloseTo(90, 0);
});

test('going to another segment before the first was reached is one jump, not an error', async ({ alloy }) => {
  const { page, panel } = await ready(alloy, '', 'English');
  await panel.evaluate(() => {
    const seen: string[] = [];
    Object.assign(globalThis, { seen });
    new MutationObserver(() => {
      if (document.body.innerText.includes('replaced or interrupted')) seen.push('error');
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
    const all = [...document.querySelectorAll<HTMLElement>('.segment')];
    for (const i of [3, 1, 2, 0, 3]) all[i]?.click();
  });
  await expect(transcript(panel).getByText('At 0:03')).toBeVisible();
  await expect.poll(() => get(page, 'currentTime')).toBeCloseTo(3.2, 1);
  await panel.waitForTimeout(500);
  // Not even for a moment.
  expect(await panel.evaluate(() => (globalThis as unknown as { seen: string[] }).seen)).toEqual([]);
  await expect(transcript(panel).getByText('At 0:03')).toBeVisible();
});

test('captions come back in the panel after it was closed, and outlive the worker', async ({ alloy }) => {
  const { page, panel } = await ready(alloy, '', 'English');
  await panel.getByRole('switch', { name: 'Show on the video' }).click();
  await tray(panel, 'Timing').click();
  await panel.getByRole('button', { name: 'Half a second later' }).click();
  await alloy.stopWorker();
  await panel.close();
  await seekPage(page, 1.2);
  await expect.poll(() => onScreen(alloy, page)).toBe('The harbour wakes up.');
  const again = await alloy.panel('Subtitles');
  await expect(rows(again)).toHaveCount(5);
  await expect(again.getByRole('switch', { name: 'Show on the video' })).toBeChecked();
  await expect(again.getByText('+0.5 s').first()).toBeVisible();
});

test('a protected player lists its tracks without a way to save them', async ({ alloy }) => {
  const { page, panel } = await ready(alloy, '', 'English');
  await page.evaluate(() => document.querySelector('video')?.setAttribute('controlslist', 'nodownload'));
  await tray(panel, 'Save as a file').click();
  await expect(panel.getByText(/site turned off saving/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Save as WebVTT' })).toHaveCount(0);
  const { target, e } = await player(alloy, page);
  const [track] = e.textTracks;
  expect(
    await send(alloy, 'text.export', {
      target,
      trackId: track?.trackId,
      revision: 'x',
      format: 'vtt',
      offset: 0,
    }),
  ).toBe('text-disabled');
});

const LONG =
  'An exceptionally long recording title that keeps going well past the width of any panel, part 14';
/** Text as it comes: long words, other scripts, many lines, and times over an hour. */
const lecture = (count: number) =>
  `WEBVTT\n\n${Array.from({ length: count }, (_, i) => {
    const at = (s: number) =>
      `${[Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':')}.000`;
    const words = [
      'Low water leaves the pools behind, and what lives in them has to wait.',
      'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft',
      'ज्वार उतरने पर तालाब पीछे रह जाते हैं।',
      'عندما ينخفض المد تبقى البرك',
    ];
    return `${at(3500 + i * 4)} --> ${at(3503 + i * 4)}\n${words[i % 4]} ${i}`;
  }).join('\n\n')}\n`;
/** Puts a long track on the page, as a site with an hour of captions would. */
const addLecture = (page: Page, count: number) =>
  page.evaluate(
    ([text, label]) =>
      (globalThis as unknown as { add: (n: string, c: object) => void }).add('en', {
        src: URL.createObjectURL(new Blob([text], { type: 'text/vtt' })),
        label,
      }),
    [lecture(count), LONG] as const,
  );
const spill = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll('body *')]
      .filter(
        (e) => !e.closest('.tip, .visually-hidden, svg') && e.getBoundingClientRect().right > width + 0.5,
      )
      .map((e) => `${e.tagName}.${e.className} ${e.textContent.slice(0, 40)}`);
  });

test('a long transcript fits, reads well and passes the audit at every width, in both themes', async ({
  alloy,
}) => {
  // Eight accessibility scans and full-page screenshots share this case.
  test.setTimeout(120_000);
  const page = await alloy.open(`captions.html?tracks=hi,missing&title=${encodeURIComponent(LONG)}`);
  await addLecture(page, 400);
  await alloy.open('captions.html?title=Second film');
  const panel = await alloy.panel('Subtitles');
  await panel.getByRole('combobox', { name: 'Player' }).selectOption({ label: LONG });
  await panel.getByRole('button', { name: 'Open missing' }).click();
  await expect(panel.getByText(/Chrome could not load this track/).first()).toBeVisible();
  await panel.getByRole('button', { name: `Open ${LONG}` }).click();
  await expect(rows(panel)).toHaveCount(400);
  await panel.getByRole('switch', { name: 'Show on the video' }).click();
  await panel.getByRole('searchbox').fill('pools');
  await expect(panel.getByRole('search').getByRole('status')).toHaveText('1 of 100');
  await panel.evaluate(() => {
    for (const d of document.querySelectorAll('details')) d.open = true;
  });
  for (const theme of ['dark', 'light'] as const)
    for (const width of [290, 320, 400, 600]) {
      await panel.setViewportSize({ width, height: 900 });
      await panel.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      await panel.waitForTimeout(150);
      expect(await spill(panel)).toEqual([]);
      await panel.screenshot({ path: `${SHOTS}/subtitles-${theme}-${width}.png`, fullPage: true });
      const { violations } = await new AxeBuilder({ page: panel })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual(
        [],
      );
    }
  await panel.setViewportSize({ width: 320, height: 900 });
  await panel.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('* { letter-spacing: 0.06em !important; }');
    document.adoptedStyleSheets = [sheet];
  });
  expect(await spill(panel)).toEqual([]);
});

test('the transcript reflows and keeps its focus at actual 200 percent zoom', async ({ alloy }) => {
  const { panel } = await ready(alloy, '', 'English');
  await panel.setViewportSize({ width: 660, height: 800 });
  const zoom = await panel.evaluate(async () => {
    const tab = await chrome.tabs.getCurrent();
    await chrome.tabs.setZoom(tab?.id, 2);
    return chrome.tabs.getZoom(tab?.id);
  });
  expect(zoom).toBe(2);
  await expect.poll(() => panel.evaluate(() => document.documentElement.clientWidth)).toBeLessThan(340);
  expect(await spill(panel)).toEqual([]);
  await rows(panel).first().focus();
  await panel.keyboard.press('End');
  await expect(rows(panel).last()).toBeFocused();
  await expect(rows(panel).last()).toBeInViewport();
  await panel.screenshot({ path: `${SHOTS}/subtitles-zoom-200.png` });
});
