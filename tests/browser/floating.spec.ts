import type { Page } from '@playwright/test';
import { expect, NORMAL, at, test, type Alloy } from './support/alloy.ts';
import { command, film, get, play, player, send } from './support/film.ts';
import { Popup } from './support/popup.ts';

test.use({ allSites: true });

const inPip = (page: Page) => page.evaluate(() => document.pictureInPictureElement !== null);
const windows = (alloy: Alloy) => alloy.context.pages().filter((p) => p.url().includes('/floating.html'));

async function float(alloy: Alloy, tab: Page): Promise<Page> {
  const { target } = await player(alloy, tab);
  expect(await send(alloy, 'floating.open', { tabId: target.tabId })).toBe(true);
  await expect.poll(() => windows(alloy).length).toBe(1);
  const page = windows(alloy)[0];
  if (!page) throw new Error('No floating window');
  await expect(page.getByRole('region', { name: 'Now playing' })).toBeVisible();
  return page;
}

test('Picture-in-Picture opens from the docked side panel', { tag: '@linux-desktop' }, async ({ alloy }) => {
  const tab = await alloy.open('video.html');
  const popup = await alloy.popup(tab);
  await popup.click('Open side panel');
  await expect.poll(() => alloy.contexts('SIDE_PANEL')).toBe(1);
  // The window that stands in for the panel elsewhere has the same address, so it has to go first.
  await (await alloy.panel()).close();
  const docked = await Popup.at(alloy.url('sidepanel'));
  await docked.click('Overview');
  await docked.click('Open Picture-in-Picture');
  await expect.poll(() => inPip(tab)).toBe(true);
  await docked.click('Close Picture-in-Picture');
  await expect.poll(() => inPip(tab)).toBe(false);
  await docked.close();
});

test('the floating controls act on their tab and follow it', async ({ alloy }) => {
  const tab = await alloy.open('frames.html?title=Harbour');
  await play(tab);
  await film(tab).evaluate((v: HTMLVideoElement) => v.pause());
  const other = await alloy.open('frames.html?title=Other&src=clip.webm');
  await player(alloy, other);
  const controls = await float(alloy, tab);
  await expect(controls.getByRole('heading', { name: 'Harbour' })).toBeVisible();
  // The window's own title goes into Chrome's history, so it must not name the media.
  expect(await controls.title()).toBe('Alloy controls');
  await controls.getByRole('button', { name: 'Play Harbour' }).click();
  await expect.poll(() => get(tab, 'paused')).toBe(false);
  await controls.getByRole('button', { name: 'Pause Harbour' }).click();
  await controls.getByRole('combobox', { name: 'Speed' }).selectOption('1.5');
  await expect.poll(() => get(tab, 'playbackRate')).toBe(1.5);
  await controls.getByRole('slider', { name: /^Position/ }).fill('4');
  await expect.poll(() => get(tab, 'currentTime')).toBeCloseTo(4, 1);
  await controls.keyboard.press('j');
  await expect.poll(() => get(tab, 'currentTime')).toBe(0);
  expect(await get(other, 'currentTime')).toBe(0);
  // Picture-in-Picture from this window, and back.
  await controls.getByRole('button', { name: 'Open Picture-in-Picture' }).click();
  await expect.poll(() => inPip(tab)).toBe(true);
  // What the page does shows up here.
  await film(tab).evaluate((v: HTMLVideoElement) => (v.playbackRate = 2));
  await expect(controls.getByRole('combobox', { name: 'Speed' })).toHaveValue('2');
  // Another request points the same window at the other tab.
  const { target } = await player(alloy, other);
  await send(alloy, 'floating.open', { tabId: target.tabId });
  await expect(controls.getByRole('heading', { name: 'Other' })).toBeVisible();
  expect(windows(alloy)).toHaveLength(1);
});

test('the floating controls say so when the media ends, changes, moves on or closes', async ({ alloy }) => {
  const tab = await alloy.open('frames.html?title=Harbour');
  const { target } = await player(alloy, tab);
  const controls = await float(alloy, tab);
  const card = controls.getByRole('region', { name: 'Now playing' });
  await command(alloy, target, 'rate', 8);
  await play(tab);
  await expect(card.getByText('Ended')).toBeVisible();
  await film(tab).evaluate((v: HTMLVideoElement) => (v.src = 'media/uneven.webm'));
  await expect(card.getByText('Paused')).toBeVisible();
  await expect(controls.getByRole('slider', { name: /^Position/ })).toHaveAttribute(
    'aria-valuetext',
    '0:00 of 0:04',
  );
  await controls.getByRole('button', { name: 'Play Harbour' }).click();
  await expect.poll(() => get(tab, 'currentTime')).toBeGreaterThan(0.3);
  // The worker may end at any time. The window reads the stored state and wakes it with the next command.
  await alloy.stopWorker();
  await controls.getByRole('button', { name: 'Pause Harbour' }).click();
  await expect.poll(() => get(tab, 'paused')).toBe(true);
  await tab.goto('about:blank');
  await expect(controls.getByText('No player in this tab')).toBeVisible();
  await tab.goto('http://localhost:8981/frames.html?title=Again');
  await expect(controls.getByRole('heading', { name: 'Again' })).toBeVisible();
  await tab.close();
  await expect(controls.getByText('This tab was closed')).toBeVisible();
  // The button closes the page it is on, often before Playwright has finished the click.
  const closed = controls.waitForEvent('close');
  void controls
    .getByRole('button', { name: 'Close controls' })
    .click()
    .catch(() => undefined);
  await closed;
  await expect.poll(() => windows(alloy).length).toBe(0);
  expect(await send(alloy, 'media.source', { target })).toBe('stale-target');
});

test('closing the controls or the floating video leaves playback alone', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  const { target } = await player(alloy, tab);
  await command(alloy, target, 'loop', 1);
  await play(tab);
  const controls = await float(alloy, tab);
  await controls.getByRole('button', { name: 'Open Picture-in-Picture' }).click();
  await expect.poll(async () => (await player(alloy, tab)).e.pip).toBe('active');
  await controls.close();
  expect(await get(tab, 'paused')).toBe(false);
  expect(await inPip(tab)).toBe(true);
  await tab.evaluate(() => document.exitPictureInPicture());
  await expect.poll(async () => (await player(alloy, tab)).e.pip).toBe('available');
  expect(await get(tab, 'paused')).toBe(false);
});

test('Picture-in-Picture follows its video through replacement, a second video and navigation', async ({
  alloy,
}) => {
  const tab = await alloy.open('frames.html?title=First');
  const { target } = await player(alloy, tab);
  const panel = await alloy.panel('Overview');
  await panel.getByRole('button', { name: 'Open Picture-in-Picture' }).click();
  await expect.poll(() => inPip(tab)).toBe(true);
  // Another film in the same player stays in the same floating window.
  await film(tab).evaluate((v: HTMLVideoElement) => (v.src = 'media/clip.webm'));
  await expect.poll(async () => (await player(alloy, tab)).target.mediaId).not.toBe(target.mediaId);
  expect((await player(alloy, tab)).e.pip).toBe('active');
  // Chrome has one floating video. A second one takes its place, and both players know.
  const second = await alloy.open('frames.html?title=Second');
  await player(alloy, second);
  await panel.getByRole('button', { name: 'Show controls for Second' }).click();
  await panel.getByRole('button', { name: 'Open Picture-in-Picture' }).click();
  await expect.poll(() => inPip(second)).toBe(true);
  await expect.poll(() => inPip(tab)).toBe(false);
  await expect.poll(async () => (await player(alloy, tab)).e.pip).toBe('available');
  await second.goto('about:blank');
  await expect(panel.getByRole('button', { name: 'Close Picture-in-Picture' })).toHaveCount(0);
  // Refused by the site: said before anyone presses it.
  await film(tab).evaluate((v: HTMLVideoElement) => (v.disablePictureInPicture = true));
  await film(tab).evaluate((v: HTMLVideoElement) => (v.playbackRate = 1.25));
  await expect(panel.getByRole('button', { name: 'Open Picture-in-Picture' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  expect(await command(alloy, (await player(alloy, tab)).target, 'pip')).not.toBe(true);
});

test('Go to tab brings the player itself into view', async ({ alloy }) => {
  const tab = await alloy.open('frames.html');
  await tab.evaluate(() => (document.body.style.paddingTop = '3000px'));
  await player(alloy, tab);
  await alloy.open('frames.html?title=Front&src=clip.webm');
  const controls = await float(alloy, tab);
  await controls.getByRole('button', { name: 'Go to tab' }).click();
  await expect.poll(() => tab.evaluate(() => scrollY)).toBeGreaterThan(1000);
  await expect(film(tab)).toBeInViewport({ ratio: 0.9 });
  await expect
    .poll(() =>
      controls.evaluate(() => chrome.tabs.query({ active: true }).then((t) => t.map((x) => x.title))),
    )
    .toContain('Known frames');
});

test(
  'floating controls neither start audio capture nor make a second sound',
  { tag: '@linux-desktop' },
  async ({ alloy }) => {
    const tab = await alloy.tone(440);
    const { target } = await player(alloy, tab);
    const controls = await float(alloy, tab);
    expect(await alloy.sessions()).toHaveLength(0);
    await alloy.hear({ 440: NORMAL });
    await expect(controls.getByText(/Turn on volume control/)).toBeVisible();
    await alloy.capture(tab);
    // One path: the captured level is what is heard, at the volume set here.
    await controls.getByRole('slider', { name: /^Volume of/ }).fill('50');
    await expect.poll(async () => (await alloy.sessions())[0]?.volume).toBe(0.5);
    await controls.waitForTimeout(600);
    await alloy.hear({ 440: at(0.5) });
    await controls.close();
    await alloy.hear({ 440: at(0.5) });
    expect(await alloy.sessions()).toHaveLength(1);
    expect(target.tabId).toBeGreaterThan(0);
  },
);

test('sound, a policy and an unloaded video each explain why nothing can float', async ({ alloy }) => {
  const panel = await alloy.panel('Overview');
  const button = panel.getByRole('button', { name: 'Open Picture-in-Picture' });
  const reason = async () => {
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    return button.locator('.tip').textContent();
  };
  const sound = await alloy.tone(440);
  await player(alloy, sound);
  expect(await reason()).toContain('needs a video');
  await sound.close();
  // A page can forbid it for a frame, whatever the video in it says.
  const outer = await alloy.open('burst.html');
  await outer.setContent(
    `<title>Frame</title><iframe src="http://localhost:8981/frames.html" allow="picture-in-picture 'none'" width="700" height="500"></iframe>`,
  );
  await expect.poll(async () => (await player(alloy, outer)).e.pip).toBe('disabled');
  expect(await reason()).toContain('turned off Picture-in-Picture');
  expect(await command(alloy, (await player(alloy, outer)).target, 'pip')).not.toBe(true);
});
