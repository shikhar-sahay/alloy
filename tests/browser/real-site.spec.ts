import { expect, test } from './support/alloy.ts';
import { command, film, get, send } from './support/film.ts';

test.use({ grantedSites: ['https://developer.mozilla.org/*'] });

test('MDN direct flower video supports ordinary playback and picture controls', async ({ alloy }) => {
  const page = await alloy.context.newPage();
  const url = 'https://developer.mozilla.org/shared-assets/videos/flower.webm';
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  expect(response?.ok()).toBe(true);
  await film(page).evaluate((v: HTMLVideoElement) => {
    v.muted = true;
    v.pause();
  });
  const panel = await alloy.panel();
  const tabId = await panel.evaluate(
    async (address) => (await chrome.tabs.query({ url: address }))[0]?.id,
    url,
  );
  if (tabId === undefined) throw new Error('Chrome did not expose the granted MDN tab');
  const lookup = async () => {
    const tab = (await alloy.state()).tabs.find((entry) => entry.tabId === tabId);
    const frame = tab?.frames.find((entry) => entry.frameId === 0);
    const media = frame?.elements.find((entry) => entry.seekable.length > 0);
    return frame && media ? { tabId, documentId: frame.documentId, mediaId: media.mediaId } : null;
  };
  await expect.poll(lookup).not.toBeNull();
  const target = await lookup();
  if (!target) throw new Error('MDN player became unavailable');

  expect(await command(alloy, target, 'seek-exact', 1)).toBe(true);
  expect(await command(alloy, target, 'rate', 1.5)).toBe(true);
  expect(await get(page, 'playbackRate')).toBe(1.5);
  expect(await command(alloy, target, 'play')).toBe(true);
  await expect.poll(() => get(page, 'currentTime')).toBeGreaterThan(1.1);
  expect(await command(alloy, target, 'pause')).toBe(true);
  expect(
    await send(alloy, 'media.look', {
      target,
      look: { brightness: 1.25, contrast: 1, saturation: 1, rotation: 0, mirror: false },
    }),
  ).toBe(true);
  expect(await film(page).evaluate((v) => getComputedStyle(v).filter)).toBe('brightness(1.25)');
  expect(await send(alloy, 'bookmark.add', { target, address: url })).toBe(true);
  expect(await command(alloy, target, 'pip')).toBe(true);
  await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(true);
  expect(await command(alloy, target, 'pip')).toBe(true);
});
