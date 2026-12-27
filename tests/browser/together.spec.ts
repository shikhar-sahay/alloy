// Playback tools next to everything that was there before: Chrome's own floating window, full screen, captured sound.
import { expect, test } from './support/alloy.ts';
import { run } from './support/desktop.ts';
import { command, film, get, play, player, send } from './support/film.ts';

test.use({ allSites: true });

test('Chrome’s own buttons on the floating video work on a player Alloy has changed, and Alloy follows', async ({
  alloy,
}) => {
  const tab = await alloy.open('frames.html');
  await tab.evaluate(() => {
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Named by the site' });
    const log: string[] = [];
    (globalThis as unknown as { log: string[] }).log = log;
    for (const action of ['play', 'pause'] as const)
      navigator.mediaSession.setActionHandler(action, () => {
        log.push(action);
        void document.querySelector('video')?.[action]();
      });
  });
  const { target } = await player(alloy, tab);
  await command(alloy, target, 'rate', 1.5);
  await send(alloy, 'media.range', { target, range: { start: 1, end: 5, on: true } });
  await command(alloy, target, 'pip');
  await play(tab);
  await expect.poll(async () => (await player(alloy, tab)).e.paused).toBe(false);
  // The floating window belongs to Chrome, so only the desktop can reach it.
  await expect
    .poll(() => run('xdotool', ['search', '--onlyvisible', '--name', '^Picture in picture$']))
    .toMatch(/\d/);
  const id = run('xdotool', ['search', '--onlyvisible', '--name', '^Picture in picture$']);
  const place = run('xdotool', ['getwindowgeometry', '--shell', id]);
  const n = (key: string) => Number(new RegExp(`^${key}=(\\d+)`, 'm').exec(place)?.[1]);
  const press = async () => {
    const [x, y] = [n('X') + n('WIDTH') / 2, n('Y') + n('HEIGHT') / 2];
    run('xdotool', ['mousemove', String(x - 20), String(y - 20)]);
    await tab.waitForTimeout(300);
    run('xdotool', ['mousemove', String(x), String(y)]);
    await tab.waitForTimeout(700);
    run('xdotool', ['click', '1']);
  };
  await press();
  await expect.poll(() => get(tab, 'paused')).toBe(true);
  await expect.poll(async () => (await player(alloy, tab)).e.paused).toBe(true);
  await press();
  await expect.poll(async () => (await player(alloy, tab)).e.paused).toBe(false);
  // The site's own handlers ran and its metadata is untouched: Alloy never takes the page's media session over.
  expect(await tab.evaluate(() => (globalThis as unknown as { log: string[] }).log)).toEqual([
    'pause',
    'play',
  ]);
  expect(await tab.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Named by the site');
  expect((await player(alloy, tab)).e).toMatchObject({ rate: 1.5, range: { on: true }, pip: 'active' });
});

test('full screen ends Picture-in-Picture, and a changed picture stays inside a full-screen player', async ({
  alloy,
}) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await command(alloy, target, 'pip');
  await expect.poll(async () => (await player(alloy, tab)).e.pip).toBe('active');
  await tab.evaluate(() => {
    const box = document.querySelector<HTMLElement>('#player');
    const video = document.querySelector('video');
    if (!box || !video) return;
    video.style.cssText = 'width: 100%; height: 100%';
    document
      .querySelector('h1')
      ?.addEventListener('click', () => void video.requestFullscreen(), { once: true });
  });
  // Chrome refuses full screen to a page whose window does not have the keyboard, and the small window that
  // just opened takes it for a moment.
  await tab.bringToFront();
  await expect.poll(() => tab.evaluate(() => document.hasFocus())).toBe(true);
  await tab.locator('h1').click();
  await expect.poll(() => tab.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await expect.poll(async () => (await player(alloy, tab)).e.pip).toBe('available');
  await tab.evaluate(() => document.exitFullscreen());
  await expect.poll(() => tab.evaluate(() => document.fullscreenElement === null)).toBe(true);
  // Players that put their own box in full screen keep the turned picture, fitted to the new room.
  await send(alloy, 'media.look', {
    target,
    look: { brightness: 1, contrast: 1, saturation: 1, rotation: 90, mirror: false },
  });
  await tab.evaluate(() =>
    document
      .querySelector('h1')
      ?.addEventListener('click', () => void document.querySelector('#player')?.requestFullscreen(), {
        once: true,
      }),
  );
  await tab.locator('h1').click();
  await expect.poll(() => tab.evaluate(() => document.fullscreenElement?.id)).toBe('player');
  await expect
    .poll(async () =>
      Math.abs(((await film(tab).boundingBox())?.height ?? 0) - (await tab.evaluate(() => innerHeight))),
    )
    .toBeLessThan(2);
});

test('captured sound keeps its one path while the video repeats, turns, floats and changes speed', async ({
  alloy,
}) => {
  test.setTimeout(90_000);
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  const level = async () => (await alloy.speaker.levels([440]))[0] ?? Number.NaN;
  await tab.locator('h1').click();
  await send(alloy, 'media.range', { target, range: { start: 0.5, end: 5.5, on: true } });
  await film(tab).evaluate((v: HTMLVideoElement) => v.play());
  await tab.waitForTimeout(800);
  const alone = await level();
  expect(alone).toBeGreaterThan(-45);
  await alloy.capture(tab);
  await send(alloy, 'tab.volume', { tabId: target.tabId, volume: 0.5 });
  await tab.waitForTimeout(700);
  expect((await level()) - alone).toBeCloseTo(-6, 0);
  // None of these may add a second way out for the sound, or end the first.
  await command(alloy, target, 'pip');
  await send(alloy, 'floating.open', { tabId: target.tabId });
  await send(alloy, 'media.look', {
    target,
    look: { brightness: 1.5, contrast: 1, saturation: 0, rotation: 180, mirror: true },
  });
  await tab.waitForTimeout(700);
  expect((await level()) - alone).toBeCloseTo(-6, 0);
  // Pitch correction leaves the tone where it was, at another speed.
  await command(alloy, target, 'rate', 1.25);
  await tab.waitForTimeout(700);
  expect(Math.abs((await level()) - alone + 6)).toBeLessThan(2);
  await command(alloy, target, 'rate', 1);
  await send(alloy, 'tab.mute', { tabId: target.tabId, muted: true });
  await tab.waitForTimeout(700);
  expect(await level()).toBeLessThan(-60);
  await command(alloy, target, 'pip');
  await tab.waitForTimeout(300);
  expect(await level()).toBeLessThan(-60);
  await send(alloy, 'tab.mute', { tabId: target.tabId, muted: false });
  await send(alloy, 'capture.stop', { tabId: target.tabId });
  await tab.waitForTimeout(900);
  expect((await level()) - alone).toBeCloseTo(0, 0);
  expect(await get(tab, 'paused')).toBe(false);
  expect(await alloy.sessions()).toHaveLength(0);
});
