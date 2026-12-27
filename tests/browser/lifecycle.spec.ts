import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, hash, launch, NORMAL, test, type Alloy } from './support/alloy.ts';
import { run } from './support/desktop.ts';
import { show } from './support/downloads.ts';
import { command, film, get, play, player, send } from './support/film.ts';
import { speeds } from './support/overlay.ts';

const MP4 = hash(join(import.meta.dirname, '../fixtures/media/clip.mp4'));
const SHOTS = 'test-results/screens';

const focused = () => run('xdotool', ['getwindowfocus']);

async function press(page: Page, keys: string[]): Promise<void> {
  for (const key of keys) {
    run('xdotool', ['key', '--clearmodifiers', key]);
    await page.waitForTimeout(250);
  }
}

/** The permission prompt is part of Chrome's window, so nothing announces it. It ignores very early keys too. */
async function answerPrompt(page: Page, ...keys: string[]): Promise<void> {
  await page.waitForTimeout(2500);
  await press(page, keys);
}

/**
 * The Save As dialog is a window of its own, drawn by the desktop. Whether Return presses its button depends on
 * the toolkit version, so the caller can name the button's own shortcut as well.
 */
async function answerDialog(page: Page, open: () => Promise<void>, ...keys: string[]): Promise<void> {
  await page.bringToFront();
  const before = focused();
  await open();
  await expect.poll(focused, { message: 'the dialog opens', timeout: 15_000 }).not.toBe(before);
  const dialog = focused();
  await page.waitForTimeout(1000);
  for (const key of keys) {
    if (focused() !== dialog) break;
    await press(page, [key]);
    await page.waitForTimeout(700);
  }
  await expect.poll(focused, { message: 'the dialog closes' }).toBe(before);
}
const allowed = (panel: Page) =>
  panel.evaluate(() => chrome.permissions.contains({ permissions: ['downloads'] }));

test.describe('with access to all sites', () => {
  test.use({ allSites: true });

  test('Chrome’s own prompt decides: dismissed, denied, allowed, taken back', async ({ alloy }) => {
    await alloy.open('files.html?src=/slow/clip.mp4');
    const panel = await alloy.panel('Downloads');
    const save = panel.getByRole('button', { name: /^Save / });
    const allow = panel.getByRole('button', { name: 'Allow downloads' });
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await panel.screenshot({ path: `${SHOTS}/downloads-permission.png`, fullPage: true });

    // Escape closes the prompt. Return presses Deny, which Chrome focuses first.
    for (const keys of [['Escape'], ['Return']]) {
      await allow.click();
      await answerPrompt(panel, ...keys);
      await expect(panel.getByText('Downloads are still off, and nothing was saved.')).toBeVisible();
      expect(await allowed(panel)).toBe(false);
      expect((await alloy.state()).canDownload).toBe(false);
    }
    await panel.screenshot({ path: `${SHOTS}/downloads-denied.png`, fullPage: true });

    await allow.click();
    await answerPrompt(panel, 'Tab', 'Return');
    await expect(allow).toHaveCount(0);
    // Access to sites is unchanged, and nothing else was added.
    const held = await panel.evaluate(() => chrome.permissions.getAll());
    expect(held.permissions).toHaveLength(7);

    // It works at once, and in a worker that starts later.
    await save.click();
    await expect.poll(() => alloy.files()).toEqual({ 'Harbour film.mp4': MP4 });
    await alloy.stopWorker();
    await save.click();
    await expect(panel.getByText(/ KB of 64 KB/)).toBeVisible();

    // Revoking before handoff cancels the read and leaves no second download.
    await alloy.panel('Settings');
    await panel.getByRole('button', { name: 'Remove access' }).last().click();
    await alloy.panel('Downloads');
    await expect(panel.getByText('Cancelled', { exact: true })).toBeVisible();
    expect(await allowed(panel)).toBe(false);
    expect(alloy.files()).toEqual({ 'Harbour film.mp4': MP4 });
    // Chrome does not ask twice for something the user already agreed to.
    await allow.click();
    await expect.poll(() => allowed(panel)).toBe(true);
    await expect(save).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('an update keeps preferences and profiles, frees captured sound and takes over open pages', async ({
    alloy,
  }) => {
    const tone = await alloy.tone(440);
    const video = await alloy.open('video.html');
    await alloy.capture(tone);
    const panel = await alloy.panel('Mixer');
    await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('25');
    await alloy.hear({ 440: NORMAL - 12 });
    // With sound changes and focus active at that moment, and one profile of the user's own.
    await panel.getByRole('button', { name: /^Sound Unchanged/ }).click();
    await panel.getByRole('slider', { name: 'Bass' }).fill('-6');
    await panel.getByRole('button', { name: 'Save as new' }).click();
    await panel.getByRole('textbox', { name: 'Profile name' }).fill('Less bass');
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await alloy.sessions())[0]?.processing.profile).not.toBe('flat');
    await panel.getByRole('button', { name: 'Focus on 440 Hz tone' }).click();
    await expect(panel.getByRole('button', { name: 'End focus' })).toBeVisible();
    // Settings as version 0.1 stored them.
    await panel.evaluate(() =>
      chrome.storage.local.set({
        settings: { version: 1, theme: 'light', skipSeconds: 30, loadArtwork: false, retired: 'x' },
      }),
    );
    await updateExtension(alloy, panel);

    const after = await alloy.panel('Settings');
    expect(await after.evaluate(() => chrome.runtime.getManifest().version)).toBe('9.9.9');
    await expect(after.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(after.getByRole('radio', { name: '30 s' })).toBeChecked();
    await expect(after.getByRole('switch', { name: 'Show artwork' })).not.toBeChecked();
    // Capture ended with the old version, is not restarted, and the tab is back to normal.
    expect(await alloy.sessions()).toEqual([]);
    expect((await alloy.state()).focus).toBeNull();
    await alloy.hear({ 440: NORMAL });
    const kept = await after.evaluate(() => chrome.storage.local.get('sound'));
    expect(kept.sound).toMatchObject({ profiles: [{ name: 'Less bass', tone: { bass: -6 } }], sites: [] });
    // Pages that were already open answer to the new version without a reload.
    await alloy.panel('Overview');
    await after.getByRole('button', { name: /^Play Harbour lights/ }).click();
    await expect.poll(() => video.locator('#v').evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
    await after.getByRole('button', { name: /^Pause Harbour lights/ }).click();
    await expect.poll(() => video.locator('#v').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  });

  test('an update puts a changed picture back, ends a repeat, and keeps bookmarks and remembered sites', async ({
    alloy,
  }) => {
    const tab = await alloy.open('frames.html');
    const { target } = await player(alloy, tab);
    await command(alloy, target, 'rate', 1.5);
    await send(alloy, 'playback.keep', { target, part: 'speed' });
    await send(alloy, 'bookmark.add', { target });
    await send(alloy, 'media.range', { target, range: { start: 1, end: 2, on: true } });
    await send(alloy, 'media.look', {
      target,
      look: { brightness: 0.5, contrast: 1, saturation: 1, rotation: 0, mirror: true },
    });
    await play(tab);
    await command(alloy, target, 'pip');
    await send(alloy, 'floating.open', { tabId: target.tabId });
    const panel = await alloy.panel();
    const before = await panel.evaluate(() => chrome.storage.local.get('playback'));
    await updateExtension(alloy, panel);
    await expect.poll(() => film(tab).getAttribute('style')).toBeNull();
    await expect.poll(() => get(tab, 'currentTime')).toBeGreaterThan(2.5);
    const after = await alloy.panel('Overview');
    expect(await after.evaluate(() => chrome.storage.local.get('playback'))).toEqual(before);
    // Chrome closes pages of the old version, so no window is left with controls that do nothing.
    expect(alloy.context.pages().filter((p) => p.url().includes('floating.html'))).toHaveLength(0);
    expect(await tab.evaluate(() => document.pictureInPictureElement !== null)).toBe(true);
    await expect.poll(async () => (await player(alloy, tab)).e.look).toBeNull();
  });

  test('an update takes Alloy’s captions off the page, gives the site’s back and leaves one speed control', async ({
    alloy,
  }) => {
    const tab = await alloy.open('captions.html?show=0');
    const { target, e } = await player(alloy, tab);
    const trackId = e.textTracks[0]?.trackId;
    const mode = () => tab.evaluate(() => document.querySelector('video')?.textTracks[0]?.mode);
    expect(await send(alloy, 'text.show', { target, trackId, offset: 0, hidesSite: true })).toBe(true);
    await expect(tab.locator('alloy-captions')).toHaveCount(1);
    expect(await mode()).toBe('hidden');
    await updateExtension(alloy, await alloy.panel());
    await expect(tab.locator('alloy-captions')).toHaveCount(0);
    expect(await mode()).toBe('showing');
    await expect.poll(async () => (await player(alloy, tab)).e.layer).toBeNull();
    // One speed control, of the new version, and one step for one key.
    await expect.poll(() => speeds(tab)).toEqual(['1.00×']);
    await tab.bringToFront();
    await tab.keyboard.press('d');
    await expect.poll(() => speeds(tab)).toEqual(['1.10×']);
    expect(await get(tab, 'playbackRate')).toBe(1.1);
  });

  test('an update keeps the user’s mute, and the new version claims none', async ({ alloy }) => {
    // Muted by the user in Chrome's own settings, which is what "Mute site" in the tab menu sets.
    const settings = await alloy.context.newPage();
    await settings.goto('chrome://settings/content/sound');
    await settings.evaluate(() =>
      (chrome as unknown as { send: (name: string, args: unknown[]) => void }).send(
        'setCategoryPermissionForPattern',
        ['http://127.0.0.1:8982', '', 'sound', 'block', false],
      ),
    );
    await settings.close();
    await alloy.capture(await alloy.tone(440, 'http://127.0.0.1:8982'));
    await alloy.capture(await alloy.tone(1000));
    const panel = await alloy.panel('Mixer');
    await alloy.hear({ 440: null, 1000: NORMAL });
    const ids = (await alloy.sessions()).map((s) => s.tabId);
    /** Whether each tab was changed. */
    const group = (page: Page, muted: boolean): Promise<boolean[]> =>
      page.evaluate(
        async ([tabIds, m]) => {
          const reply: { value: { changed: boolean }[] } = await chrome.runtime.sendMessage({
            to: 'worker',
            type: 'group.mute',
            params: { tabIds, muted: m },
          });
          return reply.value.map((o) => o.changed);
        },
        [ids, muted] as const,
      );
    expect(await group(panel, true)).toEqual([false, true]);
    await alloy.hear({ 440: null, 1000: null });
    // A stopped worker still knows which one was its own.
    await alloy.stopWorker();
    expect(await group(panel, false)).toEqual([false, true]);
    await alloy.hear({ 440: null, 1000: NORMAL });
    expect(await group(panel, true)).toEqual([false, true]);

    await updateExtension(alloy, panel);
    const after = await alloy.panel('Mixer');
    expect((await alloy.state()).mutedTogether).toEqual([]);
    expect(await alloy.sessions()).toEqual([]);
    // Chrome lifts every mute an extension made when that extension goes away. The user's stays.
    await alloy.hear({ 440: null, 1000: NORMAL });
    expect(await group(after, false)).toEqual([false, false]);
    await alloy.hear({ 440: null, 1000: NORMAL });
  });
});

/** Puts a newer version in place and lets Chrome load it, as an update does. */
async function updateExtension(alloy: Alloy, panel: Page): Promise<void> {
  const file = join(alloy.extension, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  writeFileSync(file, JSON.stringify({ ...manifest, version: '9.9.9' }));
  // Chrome reloads an unpacked extension only in Developer mode, which is how a person would have it.
  const settings = await alloy.context.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate(() =>
    (
      chrome as unknown as {
        developerPrivate: { updateProfileConfiguration: (c: object) => Promise<void> };
      }
    ).developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }),
  );
  await settings.close();
  await panel.evaluate(() => chrome.runtime.reload()).catch(() => undefined);
  await panel.close();
  await expect
    .poll(async () => {
      const page = await alloy.context.newPage();
      const version = await page
        .goto(alloy.url('sidepanel'))
        .then(() => page.evaluate(() => chrome.runtime.getManifest().version))
        .catch(() => null);
      await page.close();
      return version;
    })
    .toBe('9.9.9');
}

test('the speed control comes and goes with the access to a site', async ({ alloy }) => {
  const page = await alloy.open('speed.html');
  await page.waitForTimeout(500);
  expect(await speeds(page)).toEqual([]);
  const panel = await alloy.panel('Settings');
  const allow = panel.getByRole('button', { name: 'Allow on all sites' });
  await allow.click();
  await answerPrompt(panel, 'Tab', 'Return');
  await expect.poll(() => speeds(page)).toEqual(['1.00×']);
  await panel.getByRole('button', { name: 'Remove access' }).first().click();
  await expect.poll(() => speeds(page)).toEqual([]);
  await page.bringToFront();
  await page.keyboard.press('d');
  // Nothing that happens on the page brings it back either.
  await play(page);
  await page.waitForTimeout(700);
  expect(await get(page, 'playbackRate')).toBe(1);
  expect(await speeds(page)).toEqual([]);
  // Chrome does not ask twice for something the user already agreed to.
  await panel.bringToFront();
  await allow.click();
  await expect.poll(() => speeds(page)).toEqual(['1.00×']);
  await page.bringToFront();
  await page.keyboard.press('d');
  await expect.poll(() => speeds(page)).toEqual(['1.10×']);
});

test.describe('with a folder prompt', () => {
  test.use({ allSites: true, mayDownload: true });

  test('after Chrome restarts, only a kept list is there, and an unfinished file is not called saved', async ({
    alloy,
  }) => {
    await alloy.open('files.html');
    let panel = await alloy.panel('Downloads');
    const save = panel.getByRole('button', { name: /^Save / });
    await save.click();
    await expect(panel.locator('.state', { hasText: 'Saved' })).toBeVisible();
    await show(panel, 'History');
    await panel.getByRole('switch', { name: 'Keep this list after Chrome closes' }).click();
    await show(panel, 'Detected');
    await alloy.open('files.html?src=/slow/clip.mp4&title=Unfinished');
    await panel.getByRole('button', { name: 'Save Unfinished' }).click();
    await expect(panel.getByText(/ KB of 64 KB/)).toBeVisible();
    await alloy.context.close();

    const again = await launch(alloy.profile, alloy.extension);
    try {
      panel = await again.newPage();
      await panel.goto(alloy.url('sidepanel'));
      await panel.getByRole('button', { name: 'Downloads', exact: true }).click();
      await show(panel, 'History');
      const rows = panel.locator('section', { hasText: 'Saved with Alloy' }).getByRole('listitem');
      await expect(rows).toHaveCount(2);
      await expect(rows.filter({ hasText: 'Harbour film.mp4' }).locator('.state')).toHaveText('Saved');
      const unfinished = rows.filter({ hasText: 'Unfinished.mp4' }).locator('.state');
      await expect(unfinished).toHaveText(/Interrupted|Not saved|Cancelled|no record/);
      expect(alloy.files()).toEqual({ 'Harbour film.mp4': MP4 });
    } finally {
      await again.close();
    }
  });

  test('the user can choose where each file goes, or change their mind', async ({ alloy }) => {
    await alloy.open('files.html');
    const panel = await alloy.panel('Downloads');
    await show(panel, 'Queue');
    await panel.getByRole('switch', { name: 'Ask where to save each file' }).click();
    await show(panel, 'Detected');
    const save = panel.getByRole('button', { name: /^Save / });
    await answerDialog(panel, () => save.click(), 'Escape');
    await expect(panel.locator('.state', { hasText: 'Cancelled' })).toBeVisible();
    expect(alloy.files()).toEqual({});
    await answerDialog(panel, () => save.click(), 'Return', 'alt+s');
    await expect(panel.locator('.state', { hasText: 'Saved' })).toBeVisible();
    expect(alloy.files()).toEqual({ 'Harbour film.mp4': MP4 });
  });
});
