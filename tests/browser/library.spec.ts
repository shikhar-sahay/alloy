import type { Page } from '@playwright/test';
import type { PlaybackLibrary } from '../../src/core/playback.ts';
import { OTHER_SITE } from '../fixtures/server.ts';
import { expect, test, type Alloy } from './support/alloy.ts';
import { command, film, get, player, send } from './support/film.ts';

const kept = async (alloy: Alloy) => {
  const panel = await alloy.panel();
  const stored = await panel.evaluate(() => chrome.storage.local.get('playback'));
  return (stored.playback ?? { version: 0, sites: [], bookmarks: [] }) as PlaybackLibrary & {
    version: number;
  };
};
const openTabs = (alloy: Alloy) =>
  alloy.context.pages().filter((p) => p.url().startsWith('http://localhost')).length;

async function shelf(alloy: Alloy): Promise<Page> {
  const panel = await alloy.panel('Overview');
  const list = panel.locator('details.kept');
  if (!(await list.evaluate((d) => (d as HTMLDetailsElement).open))) await list.locator('summary').click();
  return panel;
}

test.describe('with site access', () => {
  test.use({ allSites: true });

  test('a bookmark keeps the exact time, comes back in an open and in a new tab, and can be deleted', async ({
    alloy,
  }) => {
    const path = 'frames.html?title=Harbour&token=abc123&utm_source=mail#part';
    const tab = await alloy.open(path);
    const { target } = await player(alloy, tab);
    await command(alloy, target, 'seek', 2.5);
    const panel = await shelf(alloy);
    await panel.getByRole('button', { name: 'Bookmark this moment' }).click();
    await expect(panel.getByRole('dialog')).toContainText('http://localhost:8981/frames.html');
    await panel.getByRole('button', { name: 'Save bookmark' }).click();
    await expect(panel.getByRole('heading', { name: 'Harbour', level: 3 }).last()).toBeVisible();
    const { bookmarks, version } = await kept(alloy);
    expect(version).toBe(2);
    expect(bookmarks).toHaveLength(1);
    expect(bookmarks[0]).toMatchObject({
      address: 'http://localhost:8981/frames.html',
      title: 'Harbour',
      kind: 'video',
      time: 2.5,
    });
    expect(JSON.stringify(bookmarks)).not.toMatch(/abc123|utm|part|tabId|documentId/);

    // The page is still open: no second tab, and the player goes back.
    await command(alloy, target, 'seek', 0);
    await panel.getByRole('button', { name: /^Open Harbour at 0:02/ }).click();
    await expect.poll(() => get(tab, 'currentTime')).toBeCloseTo(2.5, 2);
    expect(openTabs(alloy)).toBe(1);

    // The page is gone: it is opened again, and the new player goes to the time.
    await tab.close();
    const opened = alloy.context.waitForEvent('page');
    await panel.getByRole('button', { name: /^Open Harbour at 0:02/ }).click();
    const again = await opened;
    expect(await get(again, 'currentTime')).toBe(0);
    await panel.getByRole('button', { name: /^Seek player 1/ }).click();
    await expect.poll(() => get(again, 'currentTime'), { timeout: 15_000 }).toBeCloseTo(2.5, 2);
    expect(again.url()).toBe('http://localhost:8981/frames.html');
    expect(await get(again, 'paused')).toBe(true);
    await expect(panel.getByText('At the saved moment.')).toBeAttached();

    await panel.getByRole('button', { name: /^Delete Harbour/ }).click();
    await expect(panel.getByText('No bookmarks yet.')).toBeVisible();
    expect((await kept(alloy)).bookmarks).toEqual([]);
    expect(await send(alloy, 'bookmark.open', { id: bookmarks[0]?.id ?? '' })).toBe('no-bookmark');
  });

  test('a bookmark whose video changed is refused, and says so', async ({ alloy }) => {
    const tab = await alloy.open('frames.html');
    const { target } = await player(alloy, tab);
    await command(alloy, target, 'seek', 3);
    expect(await send(alloy, 'bookmark.add', { target, address: 'http://localhost:8981/frames.html' })).toBe(
      true,
    );
    // The same address now shows another film.
    await film(tab).evaluate((v: HTMLVideoElement) => (v.src = 'media/frames2997.webm'));
    await expect.poll(async () => (await player(alloy, tab)).target.mediaId).not.toBe(target.mediaId);
    const panel = await shelf(alloy);
    await panel.getByRole('button', { name: /^Open Known frames/ }).click();
    await expect(panel.getByText(/Choose the player you want to move/)).toBeVisible();
    expect(await get(tab, 'currentTime')).toBe(0);
    // Candidates from the current document and its child frame still require selection.
    await tab.evaluate(() => {
      const video = document.querySelector('video');
      if (!video) return;
      video.src = 'media/frames24.mp4';
      const frame = document.createElement('iframe');
      frame.src = 'frames.html?src=frames2997.webm';
      video.after(video.cloneNode(), frame);
    });
    await expect
      .poll(
        async () =>
          (await alloy.state()).tabs
            .flatMap((t) => t.frames.flatMap((f) => f.elements))
            .filter((e) => e.ready).length,
      )
      .toBe(3);
    const [bookmark] = (await kept(alloy)).bookmarks;
    expect(await send(alloy, 'bookmark.open', { id: bookmark?.id ?? '' })).toBe(true);
    await expect(panel.getByRole('button', { name: /^Seek player / })).toHaveCount(3);
  });

  test('a remembered speed and picture come back on that site only, and each is forgotten alone', async ({
    alloy,
  }) => {
    const tab = await alloy.open('frames.html');
    const { target } = await player(alloy, tab);
    const panel = await alloy.panel('Overview');
    const card = panel.getByRole('region', { name: 'Now playing' });
    await command(alloy, target, 'rate', 1.75);
    await card.locator('.speed-controls summary').click();
    await card.getByRole('switch', { name: 'Remember this speed for localhost:8981' }).click();
    await expect
      .poll(async () => (await kept(alloy)).sites)
      .toEqual([{ origin: 'http://localhost:8981', rate: 1.75, pitch: true, look: null }]);
    await tab.reload();
    await expect.poll(() => get(tab, 'playbackRate')).toBe(1.75);
    // Only what was remembered changed.
    expect(await film(tab).getAttribute('style')).toBeNull();
    expect(await film(tab).evaluate((v: HTMLVideoElement) => [v.volume, v.muted, v.loop, v.paused])).toEqual([
      1,
      false,
      false,
      true,
    ]);

    // It is a start, not a rule: later changes by the page or the user stand.
    await film(tab).evaluate((v: HTMLVideoElement) => (v.playbackRate = 1));
    await tab.waitForTimeout(500);
    await send(alloy, 'state.refresh', {});
    expect(await get(tab, 'playbackRate')).toBe(1);

    const now = await player(alloy, tab);
    await send(alloy, 'media.look', {
      target: now.target,
      look: { brightness: 1, contrast: 1, saturation: 0, rotation: 0, mirror: false },
    });
    await card.locator('.picture-controls summary').click();
    await card.getByRole('switch', { name: 'Remember this picture for localhost:8981' }).click();
    await expect.poll(async () => (await kept(alloy)).sites[0]?.look?.saturation).toBe(0);
    await tab.reload();
    await expect.poll(() => film(tab).getAttribute('style')).toContain('saturate(0)');
    expect(await get(tab, 'playbackRate')).toBe(1.75);

    const other = await alloy.open('frames.html', OTHER_SITE);
    await player(alloy, other);
    await other.waitForTimeout(500);
    expect(await get(other, 'playbackRate')).toBe(1);
    expect(await film(other).getAttribute('style')).toBeNull();
    await other.close();

    expect(await send(alloy, 'playback.forget', { origin: 'http://localhost:8981', part: 'speed' })).toBe(
      true,
    );
    await tab.reload();
    await expect.poll(() => film(tab).getAttribute('style')).toContain('saturate(0)');
    expect(await get(tab, 'playbackRate')).toBe(1);
    await alloy.panel('Settings');
    await panel.getByRole('button', { name: 'Forget localhost:8981' }).click();
    await expect.poll(async () => (await kept(alloy)).sites).toEqual([]);
  });

  test('the next video in the same player starts with the remembered speed as well', async ({ alloy }) => {
    const tab = await alloy.open('frames.html');
    const { target } = await player(alloy, tab);
    await command(alloy, target, 'rate', 2);
    await send(alloy, 'playback.keep', { target, part: 'speed' });
    // Loading something new sets the speed back, as the standard says.
    await film(tab).evaluate((v: HTMLVideoElement) => (v.src = 'media/clip.webm'));
    await expect.poll(async () => (await player(alloy, tab)).target.mediaId).not.toBe(target.mediaId);
    await expect.poll(() => get(tab, 'playbackRate')).toBe(2);
  });

  test('bookmarks and remembered sites outlive the worker', async ({ alloy }) => {
    const tab = await alloy.open('frames.html');
    const { target } = await player(alloy, tab);
    await command(alloy, target, 'seek', 1.5);
    await send(alloy, 'bookmark.add', { target, address: 'http://localhost:8981/frames.html' });
    await alloy.stopWorker();
    await command(alloy, target, 'seek', 0);
    await alloy.stopWorker();
    const [bookmark] = (await kept(alloy)).bookmarks;
    expect(await send(alloy, 'bookmark.open', { id: bookmark?.id ?? '' })).toBe(true);
    expect(await get(tab, 'currentTime')).toBe(0);
    const panel = await shelf(alloy);
    await panel.getByRole('button', { name: /^Seek player 1/ }).click();
    await expect.poll(() => get(tab, 'currentTime')).toBeCloseTo(1.5, 2);
  });
});

test(
  'without site access a bookmark opens its page and explains what is missing',
  { tag: '@linux-desktop' },
  async ({ alloy }) => {
    // The window that looks into storage has to exist first: opening it would close the popup.
    await alloy.panel();
    const tab = await alloy.open('frames.html');
    const popup = await alloy.popup(tab);
    await popup.click('Forward 10 seconds');
    await popup.click('Bookmark this moment');
    await popup.click('Save bookmark');
    await expect.poll(async () => (await kept(alloy)).bookmarks.length).toBe(1);
    await popup.close();
    await tab.close();
    const [bookmark] = (await kept(alloy)).bookmarks;
    expect(await send(alloy, 'bookmark.open', { id: bookmark?.id ?? '' })).toBe('bookmark-access');
    const panel = await shelf(alloy);
    await expect(panel.getByText(/Click the Alloy icon there/).first()).toBeVisible();
  },
);
