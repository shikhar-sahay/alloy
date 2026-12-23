import type { Page } from '@playwright/test';
import { OTHER_SITE } from '../fixtures/server.ts';
import { expect, test, type Alloy } from './support/alloy.ts';

const SHOTS = 'test-results/screens';
const paused = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el: HTMLMediaElement): boolean => el.paused);
const start = (page: Page, selector: string) =>
  page.locator(selector).evaluate(async (el: HTMLMediaElement) => {
    await el.play();
  });
const report = (page: Page) => page.getByRole('region', { name: 'All media' }).getByRole('status');
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('region', { name: 'All media' }).getByRole('button', { name });
const muted = (alloy: Alloy) =>
  alloy.state().then((s) => Object.fromEntries(s.tabs.map((t) => [t.title ?? '', t.muted] as const)));

test.describe('with access to all sites', () => {
  test.use({ allSites: true });

  test('pause all stops every player in every window, and resume starts only those', async ({ alloy }) => {
    const pair = await alloy.open('pair.html');
    const feed = await alloy.open('feed.html');
    const idle = await alloy.open('video.html');
    const panel = await alloy.panel('Overview');
    await start(pair, '#first');
    await start(pair, '#second');
    await start(feed, '#current');
    // One of them in a window of its own.
    await panel.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ title: 'Fixture video feed' });
      if (tab?.id) await chrome.windows.create({ tabId: tab.id });
    });
    const popup = await alloy.popup(pair);
    await button(panel, 'Pause all 3').click();
    await expect(report(panel)).toHaveText('Paused 3 players.');
    expect(await Promise.all([paused(pair, '#first'), paused(pair, '#second')])).toEqual([true, true]);
    expect(await paused(feed, '#current')).toBe(true);
    // The popup, which did not act, shows the same state.
    await expect.poll(() => popup.text()).toContain('Resume 3');
    await popup.click('Resume 3');
    await expect.poll(() => paused(pair, '#second')).toBe(false);
    await expect.poll(() => paused(feed, '#current')).toBe(false);
    expect(await paused(idle, '#v')).toBe(true);
    await popup.close();
    await expect(button(panel, 'Pause all 3')).toBeVisible();
    // Again, to show that repeating it is safe.
    await button(panel, 'Pause all 3').click();
    await expect(button(panel, 'Resume 3')).toBeVisible();
    // A player the user starts by hand leaves the group.
    await start(pair, '#first');
    await expect(button(panel, 'Resume 2')).toBeVisible();
  });

  test('a player that restarts itself, and one that is gone, are named as failures', async ({ alloy }) => {
    const stubborn = await alloy.open('pair.html?stubborn');
    const feed = await alloy.open('feed.html');
    await start(stubborn, '#second');
    await start(feed, '#current');
    const panel = await alloy.panel('Overview');
    await expect(button(panel, 'Pause all 2')).toBeVisible();
    await button(panel, 'Pause all 2').click();
    await expect(report(panel)).toContainText('Paused 1 of 2 players.');
    await expect(report(panel)).toContainText('Pair: The site changed it back straight away.');
    await panel.screenshot({ path: `${SHOTS}/group-partial.png`, fullPage: true });
    expect(await paused(stubborn, '#second')).toBe(false);
    expect(await paused(feed, '#current')).toBe(true);

    // A target from before the player was replaced must not reach the new one.
    const old = (await alloy.state()).tabs.find((t) => t.title === 'Fixture video feed');
    const known = old?.frames[0]?.elements.find((e) => e.visible);
    await feed.locator('#current').evaluate((el: HTMLVideoElement) => {
      el.src = 'media/clip.webm?replaced';
      return el.play();
    });
    const outcomes: unknown = await panel.evaluate(
      (targets) =>
        chrome.runtime.sendMessage({
          to: 'worker',
          type: 'group.playback',
          params: { action: 'pause', targets },
        }),
      [{ tabId: old?.tabId, documentId: old?.frames[0]?.documentId, mediaId: known?.mediaId }],
    );
    expect(outcomes).toMatchObject({ ok: true, value: [{ ok: false, code: 'stale-target' }] });
    expect(await paused(feed, '#current')).toBe(false);
  });

  test('a group acts only on the tabs that were left in', async ({ alloy }) => {
    const pair = await alloy.open('pair.html');
    const feed = await alloy.open('feed.html');
    await start(pair, '#first');
    await start(feed, '#current');
    const panel = await alloy.panel('Overview');
    await panel.getByText('Applies to all 2 tabs').click();
    await panel.getByRole('checkbox', { name: 'Pair' }).uncheck();
    await expect(panel.getByText('Applies to 1 of 2 tabs')).toBeVisible();
    await panel.screenshot({ path: `${SHOTS}/group-scope.png`, fullPage: true });
    await button(panel, 'Pause all').click();
    await expect(report(panel)).toHaveText('Paused 1 player.');
    expect(await paused(feed, '#current')).toBe(true);
    expect(await paused(pair, '#first')).toBe(false);
  });

  test('a group mute can be heard, and undoing it spares a tab that was muted before', async ({ alloy }) => {
    const first = await alloy.tone(440);
    const second = await alloy.tone(1000);
    await alloy.tone(1700, OTHER_SITE);
    await alloy.capture(first);
    const panel = await alloy.panel('Overview');
    await panel.getByRole('button', { name: 'Mute 1000 Hz tone' }).click();
    await expect.poll(() => muted(alloy)).toMatchObject({ '1000 Hz tone': true });
    await alloy.hear({ 440: -20, 1000: null, 1700: -20 });
    await button(panel, 'Mute 2 tabs').click();
    await expect(report(panel)).toHaveText('Muted 2 tabs.');
    await alloy.hear({ 440: null, 1000: null, 1700: null });
    // Leaving the page does not lift a mute, and the group still knows the tab.
    await second.reload();
    await button(panel, 'Unmute 2 tabs').click();
    await expect(report(panel)).toHaveText('Unmuted 2 tabs.');
    await alloy.hear({ 440: -20, 1700: -20 });
    expect(await muted(alloy)).toMatchObject({ '440 Hz tone': false, '1700 Hz tone': false });
    const tab = await panel.evaluate(() => chrome.tabs.query({ title: '1000 Hz tone' }));
    expect(tab[0]?.mutedInfo?.muted).toBe(true);
  });

  test('ending volume control after a group mute leaves the tab muted until it is undone', async ({
    alloy,
  }) => {
    const first = await alloy.tone(440);
    await alloy.tone(1000);
    await alloy.capture(first);
    const panel = await alloy.panel('Overview');
    await button(panel, 'Mute 2 tabs').click();
    await expect(button(panel, 'Unmute 2 tabs')).toBeVisible();
    await alloy.press('alt+shift+c', first);
    await expect.poll(() => alloy.sessions()).toEqual([]);
    await alloy.hear({ 440: null, 1000: null });
    await alloy.stopWorker();
    await button(panel, 'Unmute 2 tabs').click();
    await expect(report(panel)).toHaveText('Unmuted 2 tabs.');
    await alloy.hear({ 440: -20, 1000: -20 });
  });

  test('activity follows the page, Chrome and volume control', async ({ alloy }) => {
    const tone = await alloy.tone(440);
    const panel = await alloy.panel('Overview');
    const card = panel.getByRole('region', { name: 'Now playing' });
    await expect(card.getByText('Playing', { exact: true })).toBeVisible();
    await alloy.capture(tone);
    await expect(card.getByText('Playing, volume control on')).toBeVisible();
    await panel.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ title: '440 Hz tone' });
      if (tab?.id) await chrome.tabs.update(tab.id, { muted: true });
    });
    await expect(card.getByText('Playing, muted, volume control on')).toBeVisible();
    await tone.locator('audio').evaluate((el: HTMLAudioElement) => el.pause());
    await expect(card.getByText('Paused, muted, volume control on')).toBeVisible();
    await tone.locator('audio').evaluate((el: HTMLAudioElement) => {
      el.loop = false;
      el.currentTime = el.duration;
      return el.play();
    });
    await expect(card.getByText(/^Ended/)).toBeVisible();
    await tone.close();
    await expect(panel.getByText('No media found')).toBeVisible();
  });
});

test('pause all says which sound it cannot reach', async ({ alloy }) => {
  const mine = await alloy.tone(440);
  await alloy.tone(1000, OTHER_SITE);
  const popup = await alloy.popup(mine);
  await expect.poll(() => popup.text()).toContain('Pause all');
  await popup.click('Pause all');
  await expect.poll(() => popup.text()).toContain('Paused 1 player.');
  expect(await popup.text()).toContain('Another tab: Alloy cannot see a player in this tab');
  expect(await paused(mine, 'audio')).toBe(true);
  await popup.screenshot(`${SHOTS}/popup-group.png`);
  await alloy.hear({ 440: null, 1000: -20 });
  await popup.close();
});
