import type { Page } from '@playwright/test';
import { DEFAULT_SPEED_OVERLAY, type SpeedOverlay } from '../../src/core/speed.ts';
import { expect, test, type Alloy } from './support/alloy.ts';
import { command, film, get, player } from './support/film.ts';
import { find, middle, parts, press, speeds } from './support/overlay.ts';

test.use({ allSites: true });

const SHOTS = 'test-results/screens';
const rate = (page: Page) => get(page, 'playbackRate');
const configure = async (alloy: Alloy, change: Partial<SpeedOverlay>) => {
  const panel = await alloy.panel();
  await panel.evaluate(
    (speedOverlay) =>
      chrome.runtime.sendMessage({ to: 'worker', type: 'settings.update', params: { speedOverlay } }),
    { ...DEFAULT_SPEED_OVERLAY, ...change },
  );
};
/** Opens a page whose site listens to everything around its player, like real ones do. */
async function open(alloy: Alloy, query = ''): Promise<Page> {
  const page = await alloy.open(`speed.html${query}`);
  await expect.poll(() => speeds(page)).toHaveLength(1);
  await page.bringToFront();
  return page;
}
const heard = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { heard: string[] }).heard.splice(0));

test('the speed is on the video, and its controls change the real player', async ({ alloy }) => {
  const page = await open(alloy);
  expect(await speeds(page)).toEqual(['1.00×']);
  const badge = await find(page, /^Playback speed/);
  const at = await middle(page, badge.id);
  const box = await film(page).boundingBox();
  // Top left, inside the picture, and small.
  expect((at?.x ?? 0) - (box?.x ?? 0)).toBeLessThan(60);
  expect((at?.y ?? 0) - (box?.y ?? 0)).toBeLessThan(40);
  await page.screenshot({ path: `${SHOTS}/speed-badge.png` });

  await press(page, /^Playback speed/);
  await press(page, 'Faster');
  await expect.poll(() => rate(page)).toBe(1.1);
  expect(await speeds(page)).toEqual(['1.10×']);
  // The button has focus. Its shortcut works without escaping to the site's keyboard handlers.
  await page.keyboard.press('r');
  await expect.poll(() => rate(page)).toBe(1);
  await page.keyboard.press('d');
  await expect.poll(() => rate(page)).toBe(1.1);
  await press(page, 'Slower');
  await press(page, 'Slower');
  await expect.poll(() => rate(page)).toBe(0.9);
  await press(page, '2×');
  await expect.poll(() => rate(page)).toBe(2);
  await page.screenshot({ path: `${SHOTS}/speed-panel.png` });
  await press(page, /^Other speed/);
  await page.keyboard.type('16,0');
  await page.keyboard.press('Enter');
  await expect.poll(() => rate(page)).toBe(16);
  expect((await find(page, 'Faster')).attribute('aria-disabled')).toBe('true');
  await page.keyboard.type('17');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await find(page, /^Other speed/)).attribute('aria-invalid')).toBe('true');
  expect(await rate(page)).toBe(16);
  await press(page, 'Normal speed');
  await expect.poll(() => rate(page)).toBe(1);
  // None of it was a click on the site's player, and no typing reached its shortcuts by the usual way.
  expect((await heard(page)).filter((e) => e !== 'window keydown')).toEqual([]);
  // The keyboard reaches everything, and Escape closes the panel.
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await find(page, /^Playback speed/)).attribute('aria-expanded'))
    .toBe('false');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await find(page, /^Playback speed/)).attribute('aria-expanded'))
    .toBe('true');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect.poll(() => rate(page)).toBe(1.1);
  await page.screenshot({ path: `${SHOTS}/speed-focus.png` });
});

test('the number is what the player really does, whoever changed it', async ({ alloy }) => {
  const page = await open(alloy);
  const { target } = await player(alloy, page);
  const reported = async () => (await player(alloy, page)).e.rate;
  // The site.
  await film(page).evaluate((v: HTMLVideoElement) => (v.playbackRate = 1.75));
  await expect.poll(() => speeds(page)).toEqual(['1.75×']);
  await expect.poll(reported).toBe(1.75);
  // A view of Alloy's.
  expect(await command(alloy, target, 'rate', 0.1)).toBe(true);
  await expect.poll(() => speeds(page)).toEqual(['0.10×']);
  // The video, seen from a view.
  await page.keyboard.press('d');
  await expect.poll(reported).toBe(0.2);
  const panel = await alloy.panel('Overview');
  await expect(panel.getByText('0.2×').first()).toBeVisible();
  // A site that does not let go of its speed.
  await page.bringToFront();
  await film(page).evaluate((v: HTMLVideoElement) => {
    v.playbackRate = 1;
    v.addEventListener('ratechange', () => {
      if (v.playbackRate !== 1) v.playbackRate = 1;
    });
  });
  await page.keyboard.press('d');
  await expect.poll(() => rate(page)).toBe(1);
  await expect.poll(() => speeds(page)).toEqual(['1.00×']);
});

test('keys work on the page, and only when they do something nobody else is waiting for', async ({
  alloy,
}) => {
  const page = await open(alloy, '?webm');
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.keyboard.press('s');
  await expect.poll(() => rate(page)).toBe(1.2);
  await page.keyboard.press('r');
  await expect.poll(() => rate(page)).toBe(1);
  // A delegated listener can see each key before Alloy; a listener that cancels it owns the key.
  expect((await heard(page)).filter((e) => e === 'keydown')).toHaveLength(5);
  await page.evaluate(() => document.addEventListener('keydown', (e) => e.preventDefault(), { once: true }));
  await page.keyboard.press('d');
  expect(await rate(page)).toBe(1);
  await heard(page);
  // Already at 1×, so this one is the site's.
  await page.keyboard.press('r');
  expect(await heard(page)).toEqual(['window keydown', 'keydown']);
  for (const combination of ['Control+d', 'Shift+D', 'Alt+s']) {
    await page.evaluate(() => addEventListener('keydown', (e) => e.preventDefault(), { once: true }));
    await page.keyboard.press(combination);
  }
  expect(await rate(page)).toBe(1);
  // Typing.
  for (const field of ['#text', '#area', '#rich', '#search', '#role', '#shadow']) {
    await page.locator(field).click();
    await page.keyboard.type('sdrv');
  }
  expect(await rate(page)).toBe(1);
  expect(await speeds(page)).toHaveLength(1);
  await expect(page.locator('#text')).toHaveValue('sdrv');
  await expect(page.locator('#rich')).toHaveText('sdrv');
  await page.locator('h1').click();
  // The control goes away and comes back. The other keys work without it.
  await page.keyboard.press('v');
  await expect.poll(() => speeds(page)).toEqual([]);
  await page.keyboard.press('d');
  await expect.poll(() => rate(page)).toBe(1.1);
  await page.keyboard.press('v');
  await expect.poll(() => speeds(page)).toEqual(['1.10×']);
  // A key made up by the page is not the user's.
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true })));
  expect(await rate(page)).toBe(1.1);
  // No player, no claim.
  await film(page).evaluate((v) => v.remove());
  await expect.poll(() => speeds(page)).toEqual([]);
  await heard(page);
  await page.keyboard.press('d');
  await page.keyboard.press('v');
  expect(await heard(page)).toEqual(['window keydown', 'keydown', 'window keydown', 'keydown']);
});

test('keys, step, place and visibility follow the settings, on pages that are already open', async ({
  alloy,
}) => {
  const page = await open(alloy);
  const panel = await alloy.panel('Settings');
  const group = panel.getByRole('region', { name: 'Speed on videos' });
  await group.getByRole('button', { name: 'Key for faster: D' }).click();
  await panel.keyboard.press('s');
  await expect(group.getByText('S is already used for “slower”.')).toBeVisible();
  await panel.keyboard.press('x');
  await expect(group.getByRole('button', { name: 'Key for faster: X' })).toBeVisible();
  await group.getByText('0.25×', { exact: true }).click();
  await group.getByRole('combobox', { name: 'Place' }).selectOption('Bottom right');
  await group.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: `${SHOTS}/speed-settings.png`, fullPage: true });
  await page.bringToFront();
  await page.keyboard.press('d');
  expect(await rate(page)).toBe(1);
  await page.keyboard.press('x');
  await expect.poll(() => rate(page)).toBe(1.25);
  const box = await film(page).boundingBox();
  const corner = async () => {
    const at = await middle(page, (await find(page, /^Playback speed/)).id);
    if (!at || !box) return null;
    return `${at.y > box.y + box.height / 2 ? 'bottom' : 'top'} ${at.x > box.x + box.width / 2 ? 'right' : 'left'}`;
  };
  await expect.poll(corner).toBe('bottom right');
  // Dragged to another corner, which is kept.
  const from = await middle(page, (await find(page, /^Playback speed/)).id);
  await page.mouse.move(from?.x ?? 0, from?.y ?? 0);
  await page.mouse.down();
  await page.mouse.move((box?.x ?? 0) + 500, (box?.y ?? 0) + 60, { steps: 5 });
  await page.mouse.up();
  await expect.poll(corner).toBe('top right');
  expect((await find(page, /^Playback speed/)).attribute('aria-expanded')).toBe('false');
  await expect(group.getByRole('combobox', { name: 'Place' })).toHaveValue('top-right');
  // Gone while the pointer rests, back when it moves over the video.
  await configure(alloy, { hides: true });
  await page.bringToFront();
  const state = async () =>
    (await parts(page, 'alloy-speed'))[0]?.find((p) => p.attribute('class')?.startsWith('box'));
  await page.mouse.move((box?.x ?? 0) + 300, (box?.y ?? 0) + 200);
  await page.mouse.move((box?.x ?? 0) + 310, (box?.y ?? 0) + 210);
  await expect.poll(async () => (await state())?.attribute('class')).toBe('box gone lively');
  await expect.poll(async () => (await state())?.attribute('class'), { timeout: 5000 }).toBe('box gone');
  await configure(alloy, { on: false });
  await expect.poll(() => speeds(page)).toEqual([]);
  await page.bringToFront();
  await page.keyboard.press('d');
  await expect.poll(() => rate(page)).toBe(1.35);
  await configure(alloy, { on: false, keysOn: false });
  await page.bringToFront();
  await page.waitForTimeout(300);
  await page.keyboard.press('d');
  expect(await rate(page)).toBe(1.35);
});

test('every video has its own control, decorations have none, and none is left behind', async ({ alloy }) => {
  const page = await open(alloy);
  const add = (id: string, change: { muted?: boolean; loop?: boolean } = {}, size = '320px') =>
    page.evaluate(
      ([name, props, width]) => {
        const v = Object.assign(
          document.createElement('video'),
          { src: 'media/frames24.mp4', preload: 'auto' },
          props,
        );
        v.id = name;
        v.style.width = width;
        document.body.append(v);
      },
      [id, change, size] as const,
    );
  await add('second');
  await add('decoration', { muted: true, loop: true });
  await add('icon', {}, '120px');
  await expect.poll(() => speeds(page)).toEqual(['1.00×', '1.00×']);
  await press(page, /^Playback speed/, 1);
  await press(page, '1.5×', 1);
  await expect.poll(() => speeds(page)).toEqual(['1.00×', '1.50×']);
  expect(await page.locator('#second').evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(1.5);
  // A key goes to the one that plays.
  await page.locator('h1').click();
  await page.locator('#second').evaluate((v: HTMLVideoElement) => v.play());
  await page.keyboard.press('d');
  await expect.poll(() => speeds(page)).toEqual(['1.00×', '1.60×']);
  // The next film in the same player starts with what the player says, under a new identity.
  const before = (await player(alloy, page)).target.mediaId;
  await page.locator('#second').evaluate((v: HTMLVideoElement) => v.remove());
  await film(page)
    .first()
    .evaluate((v: HTMLVideoElement) => {
      v.playbackRate = 2;
      v.src = 'media/frames2997.webm';
    });
  await expect.poll(async () => (await player(alloy, page)).target.mediaId).not.toBe(before);
  await expect.poll(() => speeds(page)).toEqual(['1.00×']);
  // A page that goes elsewhere without loading, and one that does load.
  await page.evaluate(() => history.pushState(null, '', '?next'));
  await film(page)
    .first()
    .evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('ratechange')));
  await expect.poll(() => speeds(page)).toHaveLength(1);
  await page.goto('http://localhost:8981/tone.html?hz=440');
  await expect.poll(() => speeds(page)).toEqual([]);
  await page.goBack();
  await expect.poll(() => speeds(page)).toHaveLength(1);
});

test('the control stays usable in full screen, of the video and of its player', async ({ alloy }) => {
  const page = await open(alloy, '?webm');
  for (const what of ['#player', 'video']) {
    await page.evaluate((s) => {
      const h1 = document.querySelector('h1');
      if (h1) h1.onclick = () => void document.querySelector(s)?.requestFullscreen();
    }, what);
    await page.locator('h1').click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
    await page.waitForTimeout(400);
    await press(page, /^Playback speed/);
    await press(page, 'Faster');
    await expect.poll(() => rate(page)).toBe(1.1);
    // The video did not take the click for its own.
    expect(await get(page, 'paused')).toBe(true);
    if (what === '#player') await page.screenshot({ path: `${SHOTS}/speed-fullscreen.png` });
    await page.keyboard.press('r');
    await expect.poll(() => rate(page)).toBe(1);
    await press(page, /^Playback speed/);
    await page.evaluate(() => document.exitFullscreen());
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
    await expect.poll(() => speeds(page)).toEqual(['1.00×']);
  }
  await heard(page);
});

test('a video in a frame of another site has its control there', async ({ alloy }) => {
  const page = await alloy.open('framed.html');
  await expect.poll(() => speeds(page)).toEqual([]);
  const frame = page.frames()[1];
  if (!frame) throw new Error('No frame');
  await expect(frame.locator('alloy-speed')).toHaveCount(1);
  await frame.locator('h1').click();
  await page.keyboard.press('d');
  await expect.poll(() => frame.locator('video').evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(1.1);
});

test('without motion where that is asked for', async ({ alloy }) => {
  const page = await open(alloy);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const box = (await parts(page, 'alloy-speed'))[0]?.find((p) => p.attribute('class')?.startsWith('box'));
  const cdp = await alloy.context.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeIds } = await cdp.send('DOM.pushNodesByBackendIdsToFrontend', {
    backendNodeIds: [box?.id ?? 0],
  });
  const style = async () =>
    (await cdp.send('CSS.getComputedStyleForNode', { nodeId: nodeIds[0] ?? 0 })).computedStyle.find(
      (s) => s.name === 'transition-duration',
    )?.value;
  expect(await style()).toBe('0s');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await style()).toBe('0.12s');
});
