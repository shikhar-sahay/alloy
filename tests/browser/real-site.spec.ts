import { expect, test } from './support/alloy.ts';
import { command, film, get, player, send } from './support/film.ts';

test.use({ allSites: true });

test('MDN direct flower video supports ordinary playback and picture controls', async ({ alloy }) => {
  const page = await alloy.context.newPage();
  const url = 'https://developer.mozilla.org/shared-assets/videos/flower.webm';
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  expect(response?.ok()).toBe(true);
  await film(page).evaluate((v: HTMLVideoElement) => {
    v.muted = true;
    v.pause();
  });
  const { target } = await player(alloy, page);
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
