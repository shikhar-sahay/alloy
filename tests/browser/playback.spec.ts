import type { Page } from '@playwright/test';
import type { Look } from '../../src/core/playback.ts';
import { expect, test } from './support/alloy.ts';
import { command, film, get, play, player, seen, send, shown, watch } from './support/film.ts';

test.use({ allSites: true });

const look = (page: Page) =>
  film(page).evaluate((v) => ({ ...pick(getComputedStyle(v)), inline: v.getAttribute('style') }));
declare function pick(style: CSSStyleDeclaration): { filter: string; transform: string };

test('a range repeats at every speed, and only while it is on', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  const range = { start: 1, end: 2, on: true };
  expect(await send(alloy, 'media.range', { target, range })).toBe(true);
  // Turning it on goes to the part it repeats.
  await expect.poll(() => get(tab, 'currentTime')).toBeCloseTo(1, 1);
  for (const rate of [1, 0.5, 2, 4, 8, 16]) {
    await play(tab);
    expect(await command(alloy, target, 'rate', rate)).toBe(true);
    await watch(tab);
    await expect.poll(async () => (await seen(tab)).jumps, { timeout: 15_000 }).toBeGreaterThan(1);
    const { max, min } = await seen(tab);
    expect(min).toBeGreaterThan(0.95);
    // The overshoot is a moment of real time, so at higher speeds it is more of the media.
    expect(max).toBeLessThan(2 + 0.12 * Math.max(1, rate));
  }
  await command(alloy, target, 'rate', 1);
  expect(await send(alloy, 'media.range', { target, range: { ...range, on: false } })).toBe(true);
  await expect.poll(() => get(tab, 'currentTime'), { timeout: 6000 }).toBeGreaterThan(2.5);
});

test('seeking, pausing and changing marks inside a repeated part does what a person would expect', async ({
  alloy,
}) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await send(alloy, 'media.range', { target, range: { start: 1, end: 2, on: true } });
  await play(tab);
  // Past the end: the person wants to be there. Playback goes on.
  await command(alloy, target, 'seek', 3);
  await tab.waitForTimeout(700);
  expect(await get(tab, 'currentTime')).toBeGreaterThan(3);
  // Back before the end: the range holds again.
  await command(alloy, target, 'seek', 1.6);
  await watch(tab);
  await expect.poll(async () => (await seen(tab)).jumps).toBeGreaterThan(0);
  expect((await seen(tab)).max).toBeLessThan(2.15);
  // Paused near the end, nothing moves.
  await command(alloy, target, 'pause');
  const at = await get(tab, 'currentTime');
  await tab.waitForTimeout(1200);
  expect(await get(tab, 'currentTime')).toBe(at);
  // A new end applies at once, while it plays.
  await send(alloy, 'media.range', { target, range: { start: 3, end: 3.8, on: true } });
  await play(tab);
  await watch(tab);
  await expect.poll(async () => (await seen(tab)).jumps).toBeGreaterThan(1);
  expect((await seen(tab)).min).toBeGreaterThan(2.95);
  // Up to the very end of the media, where a player would otherwise stop.
  const duration = await get(tab, 'duration');
  await send(alloy, 'media.range', { target, range: { start: duration - 1, end: duration, on: true } });
  await watch(tab);
  await expect.poll(async () => (await seen(tab)).jumps, { timeout: 8000 }).toBeGreaterThan(1);
  expect(await get(tab, 'ended')).toBe(false);
});

test('a range never reaches the next media in the same player', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await send(alloy, 'media.range', { target, range: { start: 1, end: 2, on: true } });
  await send(alloy, 'media.look', {
    target,
    look: { brightness: 1.5, contrast: 1, saturation: 1, rotation: 90, mirror: false } satisfies Look,
  });
  await film(tab).evaluate((v: HTMLVideoElement) => (v.src = 'media/clip.webm'));
  await expect.poll(async () => (await player(alloy, tab)).target.mediaId).not.toBe(target.mediaId);
  const next = await player(alloy, tab);
  expect(next.e).toMatchObject({ range: null, look: null });
  expect(await film(tab).getAttribute('style')).toBeNull();
  await play(tab);
  await expect.poll(() => get(tab, 'currentTime'), { timeout: 6000 }).toBeGreaterThan(2.3);
  expect(await command(alloy, target, 'mark-start')).toBe('stale-target');
  expect(await send(alloy, 'media.range', { target, range: null })).toBe('stale-target');
});

test('marks that cannot work are refused and leave the old ones alone', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await send(alloy, 'media.range', { target, range: { start: 1, end: 2, on: true } });
  for (const [start, end] of [
    [2, 1],
    [1, 1.2],
    [5, 60],
  ])
    expect(await send(alloy, 'media.range', { target, range: { start, end, on: true } })).toBe(
      'range-invalid',
    );
  expect(await send(alloy, 'media.range', { target, range: { start: 1, end: null, on: true } })).toBe(
    'range-invalid',
  );
  expect((await player(alloy, tab)).e.range).toEqual({ start: 1, end: 2, on: true });
});

test('repeat all starts again at the end, and stops doing so when turned off', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await command(alloy, target, 'loop', 1);
  await command(alloy, target, 'rate', 4);
  await watch(tab);
  await play(tab);
  await expect.poll(async () => (await seen(tab)).jumps).toBeGreaterThan(1);
  await command(alloy, target, 'loop', 0);
  await expect.poll(() => get(tab, 'ended')).toBe(true);
});

test('frame steps land on the very next frame, at even and uneven frame rates', async ({ alloy }) => {
  test.setTimeout(120_000);
  for (const src of ['frames24.mp4', 'frames2997.webm', 'uneven.webm']) {
    const tab = await alloy.open(`frames.html?src=${src}&title=${src}`);
    const { target } = await player(alloy, tab);
    await command(alloy, target, 'seek', 1);
    // The uneven file has gaps in its numbers: of every seven frames the fourth and fifth are missing.
    const exists = (n: number) => src !== 'uneven.webm' || ![3, 4].includes(n % 7);
    const neighbour = (n: number, by: number) => {
      do n += by;
      while (!exists(n));
      return n;
    };
    let expected = await shown(tab);
    const steps = [1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, 1, -1, -1, -1, -1, -1, -1, -1, 1];
    for (const direction of steps) {
      expected = neighbour(expected, direction);
      expect(await command(alloy, target, 'frame', direction)).toBe(true);
      expect(await shown(tab), src).toBe(expected);
    }
    expect((await player(alloy, tab)).e).toMatchObject({ step: 'exact', paused: true });
    // Both ends of the media are ends of the steps.
    await command(alloy, target, 'seek', 0);
    expect(await command(alloy, target, 'frame', -1)).toBe('no-frame');
    await command(alloy, target, 'seek', 60);
    const last = await shown(tab);
    expect(await command(alloy, target, 'frame', 1)).toBe('no-frame');
    expect(await shown(tab)).toBe(last);
    await tab.close();
  }
});

test('the picture changes on screen, keeps the site’s own style, and comes back exactly', async ({
  alloy,
}) => {
  const tab = await alloy.open('frames.html?styled');
  await tab.evaluate(() => {
    (globalThis as unknown as { pick: typeof pick }).pick = ({ filter, transform }) => ({
      filter,
      transform,
    });
  });
  await film(tab).evaluate((v) => (v.style.cssText = 'opacity: 0.9; transform: translateX(10px)'));
  const { target } = await player(alloy, tab);
  const before = await look(tab);
  const page = await tab.locator('body').evaluate((b) => b.outerHTML);
  const shot = await film(tab).screenshot();
  const set = (l: Partial<Look>) =>
    send(alloy, 'media.look', {
      target,
      look: { brightness: 1, contrast: 1, saturation: 1, rotation: 0, mirror: false, ...l },
    });
  expect(await set({ brightness: 1.5 })).toBe(true);
  expect((await look(tab)).filter).toBe('grayscale(0.5) brightness(1.5)');
  expect((await look(tab)).transform).toBe(before.transform);
  expect(await set({ brightness: 0.5, contrast: 1.2, saturation: 0, rotation: 90, mirror: true })).toBe(true);
  expect((await look(tab)).filter).toBe('grayscale(0.5) brightness(0.5) contrast(1.2) saturate(0)');
  // On its side it is made to fit: 640 by 360 becomes 202.5 by 360, around the same middle.
  const box = await film(tab).boundingBox();
  expect(box?.height).toBeCloseTo(360, 0);
  expect(box?.width).toBeCloseTo(202.5, 0);
  expect((await film(tab).screenshot()).equals(shot)).toBe(false);
  // When its room changes, it fits again.
  await film(tab).evaluate((v) => (v.style.width = '360px'));
  await expect.poll(async () => (await film(tab).boundingBox())?.height).toBeCloseTo(360, 0);
  await film(tab).evaluate((v) => v.style.removeProperty('width'));
  expect((await player(alloy, tab)).e.look).toMatchObject({ rotation: 90, mirror: true });
  expect(await set({})).toBe(true);
  expect(await look(tab)).toEqual(before);
  expect(await tab.locator('body').evaluate((b) => b.outerHTML)).toBe(page);
  expect((await film(tab).screenshot()).equals(shot)).toBe(true);
});

test('when the site sets the picture itself, the site wins', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await send(alloy, 'media.look', {
    target,
    look: { brightness: 1.5, contrast: 1, saturation: 1, rotation: 180, mirror: false },
  });
  await film(tab).evaluate((v) => (v.style.transform = 'scale(0.5)'));
  await expect.poll(async () => (await player(alloy, tab)).e.look).toBeNull();
  expect(await film(tab).getAttribute('style')).toBe('transform: scale(0.5);');
  const plain = { brightness: 1, contrast: 1, saturation: 1, rotation: 0, mirror: false } as const;
  expect(await send(alloy, 'media.look', { target, look: { ...plain, brightness: 1.5 } })).toBe(true);
  await film(tab).evaluate((video) => {
    const rule = document.createElement('style');
    rule.textContent = '.fixture-recolored { filter: grayscale(0.25); }';
    document.head.append(rule);
    video.classList.add('fixture-recolored');
  });
  await expect
    .poll(() => film(tab).evaluate((video) => getComputedStyle(video).filter))
    .toBe('grayscale(0.25) brightness(1.5)');

  const siteFilter = await film(tab).evaluate((video) => {
    const value = video.style.getPropertyValue('filter');
    video.style.setProperty('filter', value, '');
    return value;
  });
  expect(await send(alloy, 'media.look', { target, look: plain })).toBe(true);
  expect(
    await film(tab).evaluate((video) => ({
      value: video.style.getPropertyValue('filter'),
      priority: video.style.getPropertyPriority('filter'),
    })),
  ).toEqual({ value: siteFilter, priority: '' });
});

test('taking site access back undoes the picture and ends the repeat', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await send(alloy, 'media.range', { target, range: { start: 1, end: 2, on: true } });
  await send(alloy, 'media.look', {
    target,
    look: { brightness: 1.5, contrast: 1, saturation: 1, rotation: 0, mirror: false },
  });
  expect(await film(tab).getAttribute('style')).toContain('brightness(1.5)');
  await command(alloy, target, 'pip');
  await send(alloy, 'floating.open', { tabId: target.tabId });
  const floating = () => alloy.context.pages().find((p) => p.url().includes('floating.html'));
  await expect.poll(() => floating()?.getByRole('region', { name: 'Now playing' }).isVisible()).toBe(true);
  // What the user does under "Site access" on Chrome's own page for the extension.
  const settings = await alloy.context.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate(async (extensionId) => {
    const api = (
      chrome as unknown as {
        developerPrivate: { updateExtensionConfiguration: (c: object) => Promise<void> };
      }
    ).developerPrivate;
    await api.updateExtensionConfiguration({ extensionId, hostAccess: 'ON_CLICK' });
  }, alloy.id);
  await settings.close();
  // The controls have nothing left to act on, and say so. The video itself is the page's and floats on.
  await expect.poll(() => floating()?.getByText('No player in this tab').isVisible()).toBe(true);
  expect(await tab.evaluate(() => document.pictureInPictureElement !== null)).toBe(true);
  await expect.poll(() => film(tab).getAttribute('style')).toBeNull();
  await play(tab);
  await expect.poll(() => get(tab, 'currentTime'), { timeout: 6000 }).toBeGreaterThan(2.3);
});

test('a reloaded extension leaves no changed picture behind', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await send(alloy, 'media.look', {
    target,
    look: { brightness: 0.5, contrast: 1, saturation: 1, rotation: 0, mirror: true },
  });
  expect(await film(tab).getAttribute('style')).toContain('scaleX(-1)');
  const panel = await alloy.panel();
  await panel.evaluate(() => chrome.runtime.reload()).catch(() => undefined);
  await expect.poll(() => film(tab).getAttribute('style'), { timeout: 10_000 }).toBeNull();
});

test('speed keeps its range, its pitch setting and its own presets', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  const panel = await alloy.panel('Overview');
  const card = panel.getByRole('region', { name: 'Now playing' });
  await card.locator('.speed-controls summary').click();
  for (const wanted of ['0.1', '16', '1.35']) {
    await card.getByLabel('Speed multiplier').fill(wanted);
    await card.getByRole('button', { name: 'Apply' }).click();
    await expect.poll(() => get(tab, 'playbackRate')).toBe(Number(wanted));
  }
  // The browser's own form check stops what is out of range. A forged request is stopped as well.
  await card.getByLabel('Speed multiplier').fill('17');
  await card.getByRole('button', { name: 'Apply' }).click();
  expect(await get(tab, 'playbackRate')).toBe(1.35);
  expect(await command(alloy, target, 'rate', 17)).toBe('rate-rejected');
  expect(await send(alloy, 'settings.update', { speeds: [17] })).toBe('invalid-message');
  await card.getByLabel('Speed multiplier').fill('1.35');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await card.getByLabel('Speed preset').selectOption('2');
  await expect.poll(() => get(tab, 'playbackRate')).toBe(2);
  await card.getByLabel('Speed preset').selectOption('1.35');
  await expect.poll(() => get(tab, 'playbackRate')).toBe(1.35);
  await card.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(card.getByLabel('Speed preset').locator('option[value="1.35"]')).toHaveCount(0);
  await card.getByRole('switch', { name: 'Keep pitch' }).click();
  await expect.poll(() => get(tab, 'preservesPitch')).toBe(false);
});

test('playback works from the keyboard alone', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  await player(alloy, tab);
  const panel = await alloy.panel('Overview');
  const card = panel.getByRole('region', { name: 'Now playing' });
  await expect(card).toBeVisible();
  const key = (k: string) => panel.keyboard.press(k);
  const time = () => get(tab, 'currentTime');
  await panel.locator('body').press('l');
  await expect.poll(time).toBeCloseTo(await get(tab, 'duration'), 1);
  await key('j');
  await expect.poll(time).toBe(0);
  await key(']');
  await expect.poll(() => get(tab, 'playbackRate')).toBe(1.1);
  await key('1');
  await expect.poll(() => get(tab, 'playbackRate')).toBe(1);
  await key('.');
  await expect.poll(() => shown(tab)).toBe(1);
  await key('k');
  await expect.poll(() => get(tab, 'paused')).toBe(false);
  await key('k');
  await expect.poll(() => get(tab, 'paused')).toBe(true);
  await key('r');
  await expect.poll(() => get(tab, 'loop')).toBe(true);
  // A field keeps its own keys, and Space on a button presses that button only.
  await card.locator('.speed-controls summary').click();
  await card.getByLabel('Speed multiplier').focus();
  await key('1');
  await key('k');
  await panel.waitForTimeout(300);
  expect(await get(tab, 'paused')).toBe(true);
  await card.getByRole('button', { name: /^Play/ }).focus();
  await key('Space');
  await expect.poll(() => get(tab, 'paused')).toBe(false);
  // And they can be turned off.
  await send(alloy, 'settings.update', { playbackKeys: false });
  await panel.locator('h2').first().click();
  await key('k');
  await panel.waitForTimeout(400);
  expect(await get(tab, 'paused')).toBe(false);
});
