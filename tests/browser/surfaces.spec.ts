import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { DownloadRecord } from '../../src/core/downloads.ts';
import type { AlloyState, CaptureSession, TabState } from '../../src/core/model.ts';
import { element, frame, session as managed, state, tab } from '../support.ts';
import { expect, test, type Alloy } from './support/alloy.ts';

const SHOTS = 'test-results/screens';
const LONG =
  'An exceptionally long recording title that keeps going well past the width of any popup, part 14 of the complete collected lectures';

const video = (id: number, title: string, change: Partial<TabState> = {}, playing = false) =>
  tab(id, {
    origin: `https://${title.split(' ')[0]?.toLowerCase() ?? 'site'}.example`,
    title,
    audible: playing,
    activeAt: id,
    frames: [
      frame(
        [
          element({
            kind: 'video',
            pip: 'available',
            duration: 5048,
            time: 1723,
            at: 0,
            paused: !playing,
            rate: 1,
          }),
        ],
        {
          title,
          artist: 'Meridian Channel',
          documentId: `D${id}`,
        },
      ),
    ],
    ...change,
  });
const session = (tabId: number, volume: number, change: Partial<CaptureSession> = {}) =>
  managed(tabId, { origin: 'https://a.example', volume, ...change });

const busy: AlloyState = state({
  tabs: [
    video(4, 'Tidepool ecology field notes', { audible: true }),
    video(3, 'Night radio, live from the harbour'),
    tab(2, { origin: 'https://meet.example', title: 'Weekly planning call', audible: true, activeAt: 2 }),
  ],
  sessions: [session(4, 0.65), session(2, 0.3, { muted: true })],
  siteAccess: ['http://*/*', 'https://*/*'],
});

const file = (key: string, change: Partial<DownloadRecord>): DownloadRecord => ({
  key,
  chromeId: 1,
  chromeStart: null,
  name: `${key}.mp4`,
  format: 'mp4',
  status: 'completed',
  error: null,
  received: 48_600_000,
  total: 48_600_000,
  startedAt: 0,
  endedAt: null,
  source: null,
  scope: null,
  ...change,
});
const saveable = (id: number, title: string) => {
  const t = video(id, title);
  const player = t.frames[0]?.elements[0];
  if (player) {
    player.saving = {
      block: null,
      files: [
        { fileId: 'f1', format: 'mp4', width: 1920, height: 1080 },
        { fileId: 'f2', format: 'webm', width: null, height: null },
      ],
    };
  }
  return t;
};

const STATES: Record<string, AlloyState> = {
  downloads: state({
    tabs: [saveable(2, 'Tidepool ecology field notes'), saveable(1, LONG), video(3, 'Night radio')],
    siteAccess: ['http://*/*', 'https://*/*'],
    canDownload: true,
    downloads: [
      file('Low tide survey', { status: 'in-progress', received: 31_000_000 }),
      file('Interview without a stated size', { status: 'in-progress', received: 2_400_000, total: null }),
      file('Paused lecture', { status: 'paused', received: 9_000_000 }),
      file('Harbour film', {}),
      file(LONG, { status: 'interrupted', error: 'file-network' }),
      file('Moved concert', { status: 'failed', error: 'left-scope' }),
      file('Changed my mind', { status: 'cancelled' }),
      file('From before the restart', { status: 'unknown' }),
    ],
  }),
  'needs-permission': state({ tabs: [saveable(1, 'Tidepool ecology field notes')] }),
  tracks: state({
    tabs: [
      tab(1, {
        origin: 'https://queue.example',
        title: 'Queue',
        frames: [
          frame([element({ kind: 'video', pip: 'available', paused: false })], {
            title: 'Second movement',
            artist: 'Fixture Orchestra',
            tracks: { previous: true, next: true },
          }),
        ],
      }),
      video(2, 'Tidepool ecology field notes', { muted: true }),
    ],
    mutedTogether: [2],
  }),
  empty: state(),
  busy,
  'long-title': state({ tabs: [video(1, LONG)], sessions: [session(1, 1)] }),
  permission: state({ tabs: [tab(1, { origin: null, title: null, audible: true })] }),
  problems: state({
    tabs: [
      video(1, 'Interrupted lecture', { notice: 'interrupted' }),
      video(2, 'Moved concert', { notice: 'left-site' }),
      video(3, 'Failed podcast', { notice: 'capture-failed' }),
      tab(4, { notice: 'activation-required', audible: true, title: 'Not opened here' }),
    ],
  }),
  live: state({
    tabs: [
      tab(1, {
        title: 'Live stream',
        frames: [
          frame([element({ kind: 'video', duration: null, seekable: [], pip: 'disabled', time: 95 })], {
            title: 'Live stream',
          }),
        ],
      }),
    ],
  }),
};

/** Opens a page and then puts a prepared state where the worker would, so any situation can be looked at. */
async function show(
  alloy: Alloy,
  surface: 'popup' | 'sidepanel',
  name: string,
  size: { width: number; height: number },
): Promise<Page> {
  const page = await alloy.context.newPage();
  await page.setViewportSize(size);
  await page.goto(alloy.url(surface));
  await expect(page.locator('.skeleton')).toHaveCount(0);
  await place(page, name);
  return page;
}

/** The worker may write the real state at any time, so this goes right before every look. */
async function place(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(150);
  await page.evaluate((s) => chrome.storage.session.set({ state: s }), STATES[name]);
  if (name === 'tracks')
    await page.evaluate(() => chrome.storage.local.set({ settings: { version: 2, trackButtons: true } }));
  await page.waitForTimeout(100);
}

async function expectNoOverflow(page: Page): Promise<void> {
  const spill = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll('body *')]
      .filter(
        (e) =>
          !e.closest('.tip, .visually-hidden, .fader, svg') && e.getBoundingClientRect().right > width + 0.5,
      )
      .map((e) => `${e.tagName}.${e.className}`);
  });
  expect(spill).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
}

const audit = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
};

test('popup: every state fits and passes the accessibility audit', async ({ alloy }) => {
  for (const name of Object.keys(STATES)) {
    const page = await show(alloy, 'popup', name, { width: 380, height: 600 });
    await expectNoOverflow(page);
    await page.screenshot({ path: `${SHOTS}/popup-${name}.png`, fullPage: true });
    await audit(page);
    await page.close();
  }
});

test('side panel: every view fits from 320 to 600 px and at 200% zoom', async ({ alloy }) => {
  for (const [label, width] of [
    ['320', 320],
    ['360', 360],
    ['400', 400],
    ['480', 480],
    ['600', 600],
    ['zoomed', 290],
  ] as const) {
    const page = await show(alloy, 'sidepanel', 'busy', { width, height: 900 });
    for (const view of ['Overview', 'Mixer', 'Downloads', 'Settings']) {
      await page.getByRole('button', { name: view, exact: true }).click();
      await place(page, view === 'Downloads' ? 'downloads' : 'busy');
      await expectNoOverflow(page);
      await page.screenshot({ path: `${SHOTS}/panel-${view.toLowerCase()}-${label}.png`, fullPage: true });
      if (width === 400) await audit(page);
    }
    await page.close();
  }
});

test('a wide system font does not push anything out of a narrow panel', async ({ alloy }) => {
  for (const [surface, width] of [
    ['sidepanel', 290],
    ['sidepanel', 320],
    ['popup', 380],
  ] as const) {
    const page = await show(alloy, surface, 'busy', { width, height: 900 });
    // Half a point of extra width per letter is more than any common interface font adds.
    await page.evaluate(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('* { letter-spacing: 0.06em !important; }');
      document.adoptedStyleSheets = [sheet];
    });
    for (const view of surface === 'popup' ? [] : ['Overview', 'Mixer', 'Downloads', 'Settings']) {
      await page.getByRole('button', { name: view, exact: true }).click();
      await place(page, view === 'Downloads' ? 'downloads' : 'busy');
      await expectNoOverflow(page);
      await page.screenshot({ path: `${SHOTS}/wide-font-${view.toLowerCase()}-${width}.png` });
    }
    await expectNoOverflow(page);
    await page.close();
  }
});

test('side panel: other states, and the light theme', async ({ alloy }) => {
  for (const name of ['empty', 'permission', 'problems', 'long-title', 'needs-permission', 'tracks']) {
    const page = await show(alloy, 'sidepanel', name, { width: 360, height: 900 });
    for (const view of ['Overview', 'Mixer', 'Downloads']) {
      await page.getByRole('button', { name: view, exact: true }).click();
      await place(page, name);
      await expectNoOverflow(page);
      await page.screenshot({ path: `${SHOTS}/panel-${view.toLowerCase()}-${name}.png`, fullPage: true });
      await audit(page);
    }
    await page.close();
  }
  const settings = await show(alloy, 'sidepanel', 'busy', { width: 400, height: 900 });
  await settings.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings.getByText('Light', { exact: true }).click();
  await expect(settings.locator('html')).toHaveAttribute('data-theme', 'light');
  for (const view of ['Settings', 'Mixer', 'Downloads', 'Overview']) {
    await settings.getByRole('button', { name: view, exact: true }).click();
    await place(settings, view === 'Downloads' ? 'downloads' : 'busy');
    await settings.screenshot({ path: `${SHOTS}/panel-${view.toLowerCase()}-light.png`, fullPage: true });
    await audit(settings);
  }
});

test('everything works from the keyboard, with a visible focus', async ({ alloy }) => {
  const page = await show(alloy, 'popup', 'busy', { width: 380, height: 640 });
  const visited: string[] = [];
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const e = document.activeElement;
      if (!(e instanceof HTMLElement) || e === document.body) return null;
      const ring = e.closest('.fader') ?? e;
      return { name: e.ariaLabel ?? e.textContent, outlined: getComputedStyle(ring).outlineStyle !== 'none' };
    });
    if (!focused || visited.includes(focused.name)) break;
    expect(focused.outlined, `${focused.name} shows focus`).toBe(true);
    visited.push(focused.name);
    if (focused.name.startsWith('Volume of')) await page.screenshot({ path: `${SHOTS}/popup-focus.png` });
  }
  expect(visited).toEqual(
    expect.arrayContaining([
      'Open side panel',
      'Settings',
      'Go to tab',
      'Playback speed, 1×',
      'Volume of Tidepool ecology field notes',
    ]),
  );
  expect(visited.length).toBeGreaterThan(12);
  const speed = page.getByLabel('Playback speed, 1×');
  await speed.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('spinbutton', { name: 'Speed multiplier' })).toBeFocused();
});

test('reduced motion removes transitions', async ({ alloy }) => {
  const page = await show(alloy, 'popup', 'busy', { width: 380, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(
    await page
      .locator('.button, .icon-button')
      .first()
      .evaluate((e) => getComputedStyle(e).transitionDuration),
  ).toMatch(/^0s/);
});

test('settings take effect, persist, and stay in step between two views', async ({ alloy }) => {
  const first = await alloy.panel('Settings');
  const second = await alloy.context.newPage();
  await second.goto(alloy.url('sidepanel'));
  await second.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(first.getByRole('switch', { name: 'Show artwork' })).toBeChecked();
  await first.getByText('30 s').click();
  await first.getByRole('switch', { name: 'Show artwork' }).click();
  await expect(second.getByRole('radio', { name: '30 s' })).toBeChecked();
  await expect(second.getByRole('switch', { name: 'Show artwork' })).not.toBeChecked();
  await second.reload();
  await expect(second.getByRole('radio', { name: '30 s' })).toBeChecked();
  await expect(second.getByRole('switch', { name: 'Show artwork' })).not.toBeChecked();
  await second.getByRole('button', { name: 'Reset', exact: true }).click();
  await second.getByRole('button', { name: 'Confirm reset' }).click();
  await expect(first.getByRole('radio', { name: '10 s' })).toBeChecked();
  await expect(first.getByRole('switch', { name: 'Show artwork' })).toBeChecked();
});

test('a popup and a side panel show the same volume', async ({ alloy }) => {
  const page = await alloy.tone(440);
  await alloy.capture(page);
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('40');
  const popup = await alloy.popup(page);
  const value = () => popup.evaluate<string>('document.querySelector("[aria-label^=Volume]").value');
  await expect.poll(value).toBe('40');
  await popup.click('Mute 440 Hz tone');
  await expect(panel.getByRole('button', { name: 'Mute 440 Hz tone' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await popup.screenshot(`${SHOTS}/popup-real.png`);
  await popup.close();
});
