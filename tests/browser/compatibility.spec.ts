import type { AlloyState } from '../../src/core/model.ts';
import { expect, launch, test } from './support/alloy.ts';
import { command, film, get, player, send, shown } from './support/film.ts';
import { SITE } from '../fixtures/server.ts';

test.use({ allSites: true });

test('WebM supports exact target navigation, frame observation, picture and floating controls', async ({
  alloy,
}) => {
  const tab = await alloy.open('frames.html?src=frames2997.webm');
  const { target } = await player(alloy, tab);
  expect(await command(alloy, target, 'seek-exact', 1)).toBe(true);
  await tab.bringToFront();
  const before = await shown(tab);
  expect(await command(alloy, target, 'frame', 1)).toBe(true);
  expect(await shown(tab)).toBe(before + 1);
  expect(
    await send(alloy, 'media.look', {
      target,
      look: { brightness: 1.25, contrast: 1, saturation: 1, rotation: 0, mirror: false },
    }),
  ).toBe(true);
  expect(await film(tab).evaluate((v) => getComputedStyle(v).filter)).toBe('brightness(1.25)');
  expect(await command(alloy, target, 'pip')).toBe(true);
  await expect.poll(() => tab.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(true);
  expect(await send(alloy, 'floating.open', { tabId: target.tabId })).toBe(true);
  await alloy.stopWorker();
  expect(await send(alloy, 'floating.open', { tabId: target.tabId })).toBe(true);
  const windows = alloy.context.pages().filter((page) => page.url().includes('/floating.html'));
  expect(windows).toHaveLength(1);
  await windows[0]?.close();
  expect(await tab.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(true);
  expect(await command(alloy, target, 'pip')).toBe(true);
  await expect.poll(() => tab.evaluate(() => document.pictureInPictureElement === null)).toBe(true);
  await film(tab).evaluate((v: HTMLVideoElement) => (v.src = 'media/clip.webm'));
  await expect.poll(async () => (await player(alloy, tab)).target.mediaId).not.toBe(target.mediaId);
  expect(await command(alloy, target, 'seek-exact', 1.5)).toBe('stale-target');
  expect(await get(tab, 'currentTime')).toBe(0);
});

test.describe('with download permission', () => {
  test.use({ mayDownload: true });
  test('real Incognito refuses new durable writes in a restarted isolated browser', async ({ alloy }) => {
    const details = await alloy.context.newPage();
    await details.goto(`chrome://extensions/?id=${alloy.id}`);
    await details.locator('#allow-incognito cr-toggle').click();
    await alloy.context.close();
    const context = await launch(alloy.profile, alloy.extension);
    try {
      const panel = await context.newPage();
      await panel.goto(alloy.url('sidepanel'));
      const url = `${SITE}/captions.html?src=frames2997.webm`;
      const outcome = await panel.evaluate(async (url) => {
        const allowed = await new Promise<boolean>((resolve) =>
          chrome.extension.isAllowedIncognitoAccess(resolve),
        );
        if (!allowed) throw new Error('Incognito access was not enabled');
        const window = await chrome.windows.create({ url, incognito: true });
        const tabId = window?.tabs?.[0]?.id;
        if (tabId === undefined) throw new Error('No Incognito tab');
        try {
          const ask = (type: string, params: object) =>
            chrome.runtime.sendMessage({ to: 'worker', type, params });
          let target;
          for (let attempt = 0; attempt < 40 && !target; attempt++) {
            const { state } = await chrome.storage.session.get('state');
            const frame = (state as AlloyState | undefined)?.tabs.find((tab) => tab.tabId === tabId)
              ?.frames[0];
            const media = frame?.elements.find((player) => player.ready);
            if (frame && media) target = { tabId, documentId: frame.documentId, mediaId: media.mediaId };
            else await new Promise((resolve) => setTimeout(resolve, 200));
          }
          if (!target) throw new Error('No ready Incognito target');
          const { mediaId } = target;
          const before = await chrome.storage.local.get(null);
          const bookmark: unknown = await ask('bookmark.add', {
            target,
            address: `${new URL(url).origin}/frames.html`,
          });
          const speed: unknown = await ask('playback.keep', { target, part: 'speed' });
          const picture: unknown = await ask('playback.keep', { target, part: 'look' });
          const audio: unknown = await ask('site.save', { tabId });
          const download: unknown = await ask('download.start', {
            target,
            fileId: 'fixture',
            name: null,
            part: 'whole',
          });
          // Reading along is allowed there. A file of it would be listed in the ordinary profile, so that is not.
          const { state: now } = await chrome.storage.session.get('state');
          const trackId = (now as AlloyState).tabs
            .flatMap((tab) => tab.frames)
            .flatMap((frame) => frame.elements)
            .find((player) => player.mediaId === mediaId)?.textTracks[0]?.trackId;
          const text = (await ask('text.open', { target, trackId })) as {
            ok: boolean;
            value: { revision: string; cues: unknown[] };
          };
          const subtitles: unknown = await ask('text.export', {
            target,
            trackId,
            revision: text.value.revision,
            format: 'vtt',
            offset: 0,
          });
          const after = await chrome.storage.local.get(null);
          return {
            incognito: (await chrome.tabs.get(tabId)).incognito,
            bookmark,
            speed,
            picture,
            audio,
            download,
            read: text.value.cues.length,
            subtitles,
            before,
            after,
          };
        } finally {
          if (window?.id !== undefined) await chrome.windows.remove(window.id);
        }
      }, url);
      expect(outcome).toMatchObject({
        incognito: true,
        bookmark: { code: 'bookmark-incognito' },
        speed: { code: 'incognito-site' },
        picture: { code: 'incognito-site' },
        audio: { code: 'incognito-site' },
        download: { code: 'incognito' },
        read: 5,
        subtitles: { code: 'text-incognito' },
      });
      expect(outcome.after).toEqual(outcome.before);
    } finally {
      await context.close();
    }
  });
});

test('bookmark review reflows at actual 200 percent zoom and restores focus', async ({ alloy }, info) => {
  const media = await alloy.open('frames.html?src=frames2997.webm');
  await player(alloy, media);
  const panel = await alloy.panel('Overview');
  await panel.setViewportSize({ width: 660, height: 800 });
  const initial = await panel.evaluate(() => devicePixelRatio);
  const zoom = await panel.evaluate(async () => {
    const tab = await chrome.tabs.getCurrent();
    await chrome.tabs.setZoom(tab?.id, 2);
    return chrome.tabs.getZoom(tab?.id);
  });
  expect(zoom).toBe(2);
  await expect.poll(() => panel.evaluate(() => devicePixelRatio)).toBeCloseTo(initial * 2, 1);
  const bookmark = panel.getByRole('button', { name: 'Bookmark this moment' });
  await bookmark.click();
  const review = panel.getByRole('dialog', { name: 'Review bookmark' });
  await expect(review).toBeVisible();
  await expect(review).toContainText('http://localhost:8981/frames.html');
  expect(await review.evaluate((dialog) => dialog.scrollWidth)).toBeLessThanOrEqual(
    await panel.evaluate(() => innerWidth),
  );
  await panel.screenshot({ path: info.outputPath('bookmark-review-200-percent.png') });
  await review.getByRole('button', { name: 'Cancel' }).click();
  await expect(review).toHaveCount(0);
  await expect(bookmark).toBeFocused();
});
