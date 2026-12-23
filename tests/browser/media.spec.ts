import type { Page } from '@playwright/test';
import { expect, KEYS, test } from './support/alloy.ts';

const paused = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el: HTMLMediaElement) => el.paused);

test('the production extension loads with only the permissions it declares', async ({ alloy }) => {
  const panel = await alloy.panel();
  const manifest = await panel.evaluate(() => chrome.runtime.getManifest());
  expect(manifest).toMatchObject({ manifest_version: 3, name: 'Alloy' });
  const held = await panel.evaluate(() => chrome.permissions.getAll());
  expect([...(held.permissions ?? [])].sort()).toEqual([
    'activeTab',
    'offscreen',
    'scripting',
    'sidePanel',
    'storage',
    'tabCapture',
  ]);
  expect(held.origins).toEqual([]);
});

test('without access, other tabs stay private', async ({ alloy }) => {
  await alloy.tone(440);
  const panel = await alloy.panel('Overview');
  await expect(panel.getByRole('heading', { name: 'Another tab' })).toBeVisible();
  await expect(panel.getByText('Allow site access to find')).toBeVisible();
  expect(JSON.stringify(await alloy.state())).not.toMatch(/Hz tone|localhost/);
});

test('the popup finds and controls the video in its tab', async ({ alloy }) => {
  const tab = await alloy.open('video.html');
  const popup = await alloy.popup(tab);
  // Page text is shown as text, whatever it contains.
  expect(await popup.text()).toContain('Harbour lights <img src=x onerror=alert(1)>');
  expect(await popup.evaluate('document.querySelectorAll("img").length')).toBe(0);
  await popup.click('Play Harbour lights <img src=x onerror=alert(1)>');
  await expect.poll(() => paused(tab, 'video')).toBe(false);
  await popup.click('Pause Harbour lights <img src=x onerror=alert(1)>');
  await expect.poll(() => paused(tab, 'video')).toBe(true);
  await popup.click('Open Picture-in-Picture');
  await expect.poll(() => tab.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(true);
  await popup.close();
  await alloy.press(KEYS.pip, tab);
  await expect.poll(() => tab.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(false);
  await alloy.press(KEYS.pip, tab);
  await expect.poll(() => tab.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(true);
});

test('the popup opens the real side panel, on the view that was asked for', async ({ alloy }) => {
  const watcher = await alloy.panel('Overview');
  const tab = await alloy.tone(440);
  const popup = await alloy.popup(tab);
  await popup.click('Settings');
  await expect.poll(() => alloy.contexts('SIDE_PANEL')).toBe(1);
  await expect.poll(() => alloy.contexts('POPUP')).toBe(0);
  await expect(watcher.getByRole('button', { name: 'Settings', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test.describe('with site access', () => {
  test.use({ allSites: true });

  test('playback controls act on the page and follow it', async ({ alloy }) => {
    const tab = await alloy.open('video.html');
    const panel = await alloy.panel('Overview');
    const card = panel.getByRole('region', { name: 'Now playing' });
    await expect(card.getByText('Fixture Orchestra, localhost:8981')).toBeVisible();

    await card.getByRole('button', { name: /^Play/ }).click();
    // Nobody has clicked this page. The click in Alloy counts, because it is passed on by Chrome itself.
    await expect(card.getByRole('button', { name: /^Pause/ })).toBeVisible();
    await card.getByRole('button', { name: /^Pause/ }).click();
    await expect.poll(() => paused(tab, 'video')).toBe(true);

    await card.getByRole('slider', { name: /^Position/ }).fill('4');
    await expect
      .poll(() => tab.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(4, 0);
    await card.getByRole('button', { name: 'Back 10 seconds' }).click();
    await expect.poll(() => tab.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(0);
    await card.locator('.speed-controls summary').click();
    await card.getByLabel('Speed preset').selectOption('1.5');
    await expect.poll(() => tab.locator('video').evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(1.5);

    // Changes made on the page show up without asking.
    await tab.locator('video').evaluate((v: HTMLVideoElement) => (v.playbackRate = 2));
    await expect(card.getByLabel('Speed multiplier')).toHaveValue('2');
  });

  test('several players in a tab are told apart, and unusable ones are left out', async ({ alloy }) => {
    const tab = await alloy.open('many.html');
    await tab.mouse.click(5, 400);
    const panel = await alloy.panel('Overview');
    // Two visible players and one inside a closed shadow root. The broken one shows as such, the empty one not at all.
    await panel.getByText('4 players in this tab').click();
    await expect(panel.getByRole('button', { name: /^Play Audio \d/ })).toHaveCount(4);
    await expect(panel.locator('.players [aria-disabled=true]')).toHaveCount(1);
    await tab.locator('#second').evaluate((el: HTMLAudioElement) => el.play());
    await panel.getByRole('button', { name: 'Pause Audio 1' }).click();
    await expect.poll(() => paused(tab, '#second')).toBe(true);
    expect(await paused(tab, '#first')).toBe(true);
  });

  test('players that come and go are followed', async ({ alloy }) => {
    const tab = await alloy.open('many.html');
    const panel = await alloy.panel('Overview');
    await expect(panel.getByText('4 players in this tab')).toBeVisible();
    await tab.evaluate(() => (globalThis as unknown as { insert: () => void }).insert());
    await expect(panel.getByText('5 players in this tab')).toBeVisible();
    await tab.locator('#late').evaluate((el) => el.remove());
    await expect(panel.getByText('4 players in this tab')).toBeVisible();
    await tab.goto('about:blank');
    await expect(panel.getByText('No media found')).toBeVisible();
  });

  test('closing a tab removes it, and Go to tab brings it forward', async ({ alloy }) => {
    const a = await alloy.tone(440);
    const b = await alloy.tone(1000);
    const panel = await alloy.panel('Overview');
    await expect(panel.getByRole('heading', { name: '1000 Hz tone' })).toBeVisible();
    await panel.getByRole('button', { name: 'Show controls for 440 Hz tone' }).click();
    await panel
      .getByRole('region', { name: 'Now playing' })
      .getByRole('button', { name: 'Go to tab' })
      .click();
    await expect
      .poll(() =>
        panel.evaluate(() => chrome.tabs.query({ active: true }).then((t) => t.map((x) => x.title))),
      )
      .toContain('440 Hz tone');
    await b.close();
    await expect(panel.getByRole('heading', { name: '1000 Hz tone' })).toHaveCount(0);
    await expect(panel.getByRole('heading', { name: '440 Hz tone' })).toBeVisible();
    expect(a.isClosed()).toBe(false);
  });
});
