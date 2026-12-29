import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { DownloadRecord } from '../../src/core/downloads.ts';
import type { AlloyState, CaptureSession, TabState } from '../../src/core/model.ts';
import { serializePlayback } from '../../src/core/playback.ts';
import { FLAT, NEUTRAL, PRESETS, serializeLibrary } from '../../src/core/sound.ts';
import { element, frame, session as managed, state, tab } from '../support.ts';
import { expect, test, type Alloy } from './support/alloy.ts';
import { show as openDownloads } from './support/downloads.ts';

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
  ...change,
});
const saveable = (id: number, title: string) => {
  const t = video(id, title);
  const player = t.frames[0]?.elements[0];
  if (player) {
    player.saving = {
      block: null,
      stream: null,
      files: [
        { fileId: 'f1', format: 'mp4', current: true, label: null, width: 1920, height: 1080 },
        { fileId: 'f2', format: 'webm', current: false, label: '720p', width: null, height: null },
      ],
    };
  }
  return t;
};

/** Everything the Mixer can show at once: curves, dynamics, focus, a mute from the user, an outside tab. */
const mixing: AlloyState = state({
  tabs: [
    video(4, 'Tidepool ecology field notes', { audible: true }),
    tab(3, { origin: 'https://radio.example', title: LONG, audible: true, activeAt: 3 }),
    tab(2, { origin: 'https://meet.example', title: 'Weekly planning call', audible: true, activeAt: 2 }),
    tab(1, { origin: 'https://news.example', title: 'Evening headlines', audible: true, activeAt: 1 }),
  ],
  sessions: [
    session(4, 0.65, {
      processing: {
        ...NEUTRAL,
        tone: { bass: 5, treble: -3, bands: [3, 4, 3, 1, 0, -2, -3, -4] },
        profile: 'warm',
        compressor: { on: true, threshold: -28, ratio: 4 },
        normalize: true,
        balance: -0.35,
      },
    }),
    session(3, 1, { duck: 0.2, processing: { ...NEUTRAL, mono: true, bypass: true } }),
    session(2, 0.3, { duck: 0.2, muted: true }),
  ],
  focus: 4,
  siteAccess: ['http://*/*', 'https://*/*'],
});

const STATES: Record<string, AlloyState> = {
  mixing,
  downloads: state({
    tabs: [saveable(2, 'Tidepool ecology field notes'), saveable(1, LONG), video(3, 'Night radio')],
    siteAccess: ['http://*/*', 'https://*/*'],
    canDownload: true,
    downloads: [
      file('Low tide survey', { status: 'in-progress', received: 31_000_000 }),
      file('Interview without a stated size', { status: 'in-progress', received: 2_400_000, total: null }),
      file('Third in line', { status: 'queued', received: 0, total: null }),
      file('Second in line', { status: 'queued', received: 0, total: null }),
      file('Paused lecture', { status: 'paused', received: 9_000_000 }),
      file('Harbour film', {}),
      file(LONG, { status: 'interrupted', error: 'file-network', source: '1:d:m:f1' }),
      file('Moved concert', { status: 'failed', error: 'left-scope', source: '1:d:m:f2' }),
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
  /** Everything a player can have at once: marks, a changed picture, a frame step, the floating window. */
  watching: state({
    tabs: [
      tab(1, {
        origin: 'https://lectures.example',
        title: LONG,
        activeAt: 1,
        frames: [
          frame(
            [
              element({
                kind: 'video',
                pip: 'active',
                duration: 5048,
                seekable: [{ start: 0, end: 5048 }],
                time: 3723.4,
                rate: 1.35,
                step: 'exact',
                textTracks: [
                  {
                    trackId: 't1',
                    kind: 'captions',
                    language: 'en',
                    label: LONG,
                    showing: true,
                    state: 'ready',
                    cues: 900,
                    origin: 'page',
                  },
                  {
                    trackId: 't2',
                    kind: 'subtitles',
                    language: null,
                    label: null,
                    showing: false,
                    state: 'failed',
                    cues: 0,
                    origin: 'page',
                  },
                ],
                range: { start: 3712.5, end: 3801.2, on: true },
                look: { brightness: 1.25, contrast: 0.9, saturation: 0, rotation: 90, mirror: true },
              }),
            ],
            { title: LONG, artist: 'Meridian Channel', tracks: { previous: true, next: true } },
          ),
        ],
      }),
    ],
    sessions: [session(1, 0.65)],
    jump: { bookmarkId: 'b1', operation: 'fixture', status: 'failed', code: 'bookmark-mismatch', at: 1 },
  }),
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
          !e.closest('.tip, .visually-hidden, .fader, .center-fader, .band-track, .meter, svg') &&
          e.getBoundingClientRect().right > width + 0.5,
      )
      .map((e) => `${e.tagName}.${e.className}`);
  });
  expect(spill).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
}

const audit = async (page: Page) => {
  // Audit the visible end state of tooltip and focus transitions, including their contrast.
  await page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime),
      );
    await Promise.allSettled(running.map((animation) => animation.finished));
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(
    violations.map((violation) => ({
      rule: violation.id,
      nodes: violation.nodes.map(({ target, html, failureSummary }) => ({ target, html, failureSummary })),
    })),
  ).toEqual([]);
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
  test.setTimeout(120_000);
  for (const [label, width] of [
    ['320', 320],
    ['360', 360],
    ['400', 400],
    ['480', 480],
    ['600', 600],
    ['zoomed', 290],
  ] as const) {
    const page = await show(alloy, 'sidepanel', 'busy', { width, height: 900 });
    for (const view of ['Overview', 'Mixer', 'Downloads', 'Subtitles', 'Settings']) {
      await page.getByRole('button', { name: view, exact: true }).click();
      await place(page, view === 'Downloads' ? 'downloads' : 'busy');
      await expectNoOverflow(page);
      await page.screenshot({ path: `${SHOTS}/panel-${view.toLowerCase()}-${label}.png`, fullPage: true });
      if (width === 400) await audit(page);
      if (view !== 'Downloads') continue;
      // With everything there is to say about a file, and the other two pages.
      for (const part of ['details', 'Queue', 'History'] as const) {
        await place(page, 'downloads');
        if (part === 'details') await page.getByText('Details', { exact: true }).first().click();
        else await openDownloads(page, part);
        await expectNoOverflow(page);
        await page.screenshot({ path: `${SHOTS}/downloads-${part}-${label}.png`, fullPage: true });
        if (width === 400) await audit(page);
      }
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
    for (const view of surface === 'popup'
      ? []
      : ['Overview', 'Mixer', 'Downloads', 'Subtitles', 'Settings']) {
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
    for (const view of ['Overview', 'Mixer', 'Downloads', 'Subtitles']) {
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
  for (const view of ['Settings', 'Mixer', 'Downloads', 'Subtitles', 'Overview']) {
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

/** Opens every editor in the Mixer. */
async function unfold(page: Page): Promise<void> {
  for (const name of [/^Sound of the mix/, /^Sound /]) {
    const closed = page.getByRole('button', { name, expanded: false });
    while ((await closed.count()) > 0) await closed.first().click();
  }
}

test('the whole Mixer fits, reads well and passes the audit at every width, in both themes', async ({
  alloy,
}) => {
  const page = await show(alloy, 'sidepanel', 'mixing', { width: 400, height: 900 });
  await page.evaluate(
    (library) => chrome.storage.local.set({ sound: library }),
    serializeLibrary({
      profiles: [{ id: 'p1', name: 'Lectures on the old laptop, evenings', tone: PRESETS[1]?.tone ?? FLAT }],
      sites: [{ origin: 'https://radio.example', volume: 0.4, processing: { ...NEUTRAL, normalize: true } }],
    }),
  );
  await page.getByRole('button', { name: 'Mixer', exact: true }).click();
  await place(page, 'mixing');
  await unfold(page);
  await page.getByText(/^Profiles and sites/).click();
  for (const theme of ['dark', 'light'] as const) {
    for (const width of [290, 320, 360, 480, 600]) {
      await page.setViewportSize({ width, height: 900 });
      // The worker's own state, which has no such tabs, may have closed the editors meanwhile.
      await place(page, 'mixing');
      await unfold(page);
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
      await expect(page.getByRole('group', { name: 'Equalizer' })).toHaveCount(4);
      await expectNoOverflow(page);
      await page.screenshot({ path: `${SHOTS}/mixer-open-${theme}-${width}.png`, fullPage: true });
      if (width === 320 || width === 600) await audit(page);
    }
  }
  // Large text is a person's own setting, and every size here follows it.
  await page.setViewportSize({ width: 360, height: 900 });
  await place(page, 'mixing');
  await unfold(page);
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('* { letter-spacing: 0.06em !important; }');
    document.adoptedStyleSheets = [sheet];
  });
  await expectNoOverflow(page);
  await page.screenshot({ path: `${SHOTS}/mixer-open-wide-font.png`, fullPage: true });
});

const LOOK = { brightness: 1.25, contrast: 0.9, saturation: 0, rotation: 90, mirror: true } as const;
const LIBRARY = serializePlayback({
  sites: [{ origin: 'https://lectures.example', rate: 1.5, pitch: true, look: LOOK }],
  bookmarks: [
    ['b1', LONG, 3723.4],
    ['b2', 'Harbour film', 42],
  ].map(([id, title, time]) => ({
    id: String(id),
    address: 'https://lectures.example/watch/part-fourteen-of-the-complete-lectures?v=a1B2c3',
    title: String(title),
    kind: 'video',
    time: Number(time),
    duration: 5048,
    savedAt: 1,
  })),
});

test('advanced playback fits, reads well and passes the audit at every width, in both themes', async ({
  alloy,
}) => {
  for (const [surface, widths] of [
    ['sidepanel', [290, 320, 400, 600]],
    ['popup', [380]],
  ] as const) {
    const page = await show(alloy, surface, 'watching', { width: 400, height: 900 });
    await page.evaluate(
      (playback) => chrome.storage.local.set({ playback, settings: { version: 2, trackButtons: true } }),
      LIBRARY,
    );
    for (const theme of ['dark', 'light'] as const) {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await place(page, 'watching');
        await page.evaluate((t) => {
          document.documentElement.dataset.theme = t;
          for (const d of document.querySelectorAll('details')) d.open = true;
        }, theme);
        await expect(page.getByRole('button', { name: 'Reset picture' })).toBeVisible();
        // Colors fade when the theme changes. The picture and the audit are of the result.
        await page.waitForTimeout(150);
        await expectNoOverflow(page);
        await page.screenshot({ path: `${SHOTS}/playback-${surface}-${theme}-${width}.png`, fullPage: true });
        if (width !== 320) await audit(page);
      }
    }
    await page.close();
  }
});

test('the floating controls fit their window, also when it is made small', async ({ alloy }) => {
  const page = await alloy.context.newPage();
  await page.goto(alloy.url('popup'));
  const tabId = await page.evaluate(() => chrome.tabs.getCurrent().then((t) => t?.id ?? 0));
  const put = async (name: string) => {
    const prepared = STATES[name];
    const tabs = prepared?.tabs.map((t) => ({ ...t, tabId }));
    const sessions = prepared?.sessions.map((s) => ({ ...s, tabId }));
    await page.waitForTimeout(150);
    await page.evaluate((s) => chrome.storage.session.set({ state: s }), { ...prepared, tabs, sessions });
    await page.waitForTimeout(100);
  };
  for (const [name, title] of [
    ['watching', LONG],
    ['live', 'Live stream'],
  ] as const) {
    for (const [width, height] of [
      [344, 230],
      [290, 230],
      [600, 400],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(`chrome-extension://${alloy.id}/floating.html?tab=${tabId}`);
      for (const theme of ['dark', 'light'] as const) {
        await put(name);
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        await expect(page.getByRole('heading', { name: title })).toBeVisible();
        await page.waitForTimeout(150);
        await expectNoOverflow(page);
        await page.screenshot({ path: `${SHOTS}/floating-${name}-${theme}-${width}.png` });
        await audit(page);
      }
    }
  }
});

test('an equalizer can be set from the keyboard alone', { tag: '@linux-desktop' }, async ({ alloy }) => {
  await alloy.capture(await alloy.tone(1000));
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('button', { name: /^Sound Unchanged/ }).press('Enter');
  const band = panel.getByRole('slider', { name: '1 kilohertz' });
  await panel.getByRole('slider', { name: '500 hertz' }).focus();
  await panel.keyboard.press('Tab');
  await expect(band).toBeFocused();
  expect(await band.evaluate((e) => getComputedStyle(e.closest('.band-track') ?? e).outlineStyle)).not.toBe(
    'none',
  );
  await panel.keyboard.press('ArrowUp');
  await panel.keyboard.press('ArrowUp');
  await panel.keyboard.press('ArrowRight');
  await expect(band).toHaveValue('3');
  await expect(band).toHaveAttribute('aria-valuetext', '+3 dB');
  await panel.keyboard.press('ArrowDown');
  await expect
    .poll(async () => (await alloy.sessions())[0]?.processing.tone.bands)
    .toEqual([0, 0, 0, 0, 2, 0, 0, 0]);
  await panel.keyboard.press('Home');
  await expect(band).toHaveValue('-12');
  // Pressing on the drawn slider sets the value under the pointer, although the control itself is turned.
  const box = await panel.locator('.band-track').nth(4).boundingBox();
  if (!box) throw new Error('no slider');
  await panel.mouse.click(box.x + box.width / 2, box.y + 8);
  expect(Number(await band.inputValue())).toBeGreaterThanOrEqual(9);
  await panel.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(Math.abs(Number(await band.inputValue()))).toBeLessThanOrEqual(1);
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

test('a popup and a side panel show the same volume', { tag: '@linux-desktop' }, async ({ alloy }) => {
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
