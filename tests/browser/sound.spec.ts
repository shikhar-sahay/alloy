// What the audio features do to sound that Chrome really plays, as recorded from the output device.
import { mkdirSync, readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { FLAT, headroomDb, PRESETS, responseDb, writeProfileFile, type Tone } from '../../src/core/sound.ts';
import { at, expect, KEYS, NORMAL, play, test, type Alloy } from './support/alloy.ts';
import { sides } from './support/speaker.ts';

const LOW = 125;
const MID = 1000;
const HIGH = 8000;
const SHOTS = 'test-results/screens';
test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

/** A fixture tone after a curve and the headroom that goes with it, by the formula the graph is drawn from. */
const through = (tone: Tone, hz: number, volume = 1) => at(volume) + responseDb(tone, hz) + headroomDb(tone);
const flatWith = (change: Partial<Tone>): Tone => ({ ...FLAT, ...change });

const strip = (panel: Page, title: string) =>
  panel.getByRole('listitem').filter({ has: panel.getByRole('heading', { name: title, exact: true }) });

async function managed(alloy: Alloy, ...tones: number[]): Promise<{ tabs: Page[]; panel: Page }> {
  const tabs: Page[] = [];
  for (const hz of tones) {
    const tab = await alloy.tone(hz);
    await alloy.capture(tab);
    tabs.push(tab);
  }
  return { tabs, panel: await alloy.panel('Mixer') };
}

async function openSound(panel: Page, title: string): Promise<Locator> {
  const row = strip(panel, title);
  await row.getByRole('button', { name: /^Sound/ }).click();
  return row;
}

/** Plays more tones in a tab that is already playing, so one curve can be heard at several frequencies. */
const also = (tab: Page, ...tones: number[]) =>
  tab.evaluate(async (all) => {
    for (const hz of all) {
      const el = new Audio(`/tone-${hz}-10.wav`);
      el.loop = true;
      document.body.append(el);
      await el.play();
    }
  }, tones);

test('an equalizer changes one tab and nothing else, and bypass and reset undo it', async ({ alloy }) => {
  const { panel, tabs } = await managed(alloy, MID, 1700);
  if (tabs[0]) await also(tabs[0], LOW, HIGH);
  await alloy.tone(3000);
  const row = await openSound(panel, '1000 Hz tone');
  const untouched = { 1700: NORMAL, 3000: NORMAL };
  const expected = (tone: Tone) => ({
    [LOW]: through(tone, LOW),
    [MID]: through(tone, MID),
    [HIGH]: through(tone, HIGH),
    ...untouched,
  });
  await alloy.hear(expected(FLAT));

  await row.getByRole('slider', { name: '1 kilohertz' }).fill('-12');
  const cut = flatWith({ bands: [0, 0, 0, 0, -12, 0, 0, 0] });
  await alloy.hear(expected(cut));

  await row.getByRole('switch', { name: /^Bypass/ }).click();
  await alloy.hear(expected(FLAT));
  await expect(row.getByRole('slider', { name: '1 kilohertz' })).toHaveValue('-12');
  await row.getByRole('switch', { name: /^Bypass/ }).click();
  await alloy.hear(expected(cut));
  await row.getByRole('button', { name: 'Reset tone' }).click();
  await alloy.hear(expected(FLAT));

  // Bass and treble, with the room that a boost needs taken from everything else.
  await row.getByRole('slider', { name: 'Bass' }).fill('9');
  await row.getByRole('slider', { name: 'Treble' }).fill('-9');
  await alloy.hear(expected(flatWith({ bass: 9, treble: -9 })));
  await row.getByRole('button', { name: /reset bass$/ }).click();
  await row.getByRole('button', { name: /reset treble$/ }).click();
  await alloy.hear(expected(FLAT));

  for (const preset of PRESETS) {
    await row.getByRole('combobox', { name: 'Profile' }).selectOption(preset.id);
    await alloy.hear(expected(preset.tone));
  }
});

test('the tone of the mix adds to each tab, and leaves other tabs alone', async ({ alloy }) => {
  const { panel } = await managed(alloy, LOW, HIGH);
  await alloy.tone(MID);
  const low = await openSound(panel, '125 Hz tone');
  await low.getByRole('slider', { name: 'Bass' }).fill('-6');
  const own = flatWith({ bass: -6 });
  await panel.getByRole('button', { name: /^Sound of the mix/ }).click();
  const master = strip(panel, 'Master');
  await master.getByRole('slider', { name: 'Treble' }).fill('-12');
  await master.getByRole('slider', { name: 'Bass' }).fill('-3');
  const mix = flatWith({ bass: -3, treble: -12 });
  await alloy.hear({
    [LOW]: through(own, LOW) + responseDb(mix, LOW),
    [HIGH]: through(mix, HIGH),
    [MID]: NORMAL,
  });
  await master.getByRole('switch', { name: 'Bypass the tone of the mix' }).click();
  await alloy.hear({ [LOW]: through(own, LOW), [HIGH]: NORMAL, [MID]: NORMAL });
});

test('compression and loudness turn a tab down by the right amount', async ({ alloy }) => {
  const { panel } = await managed(alloy, MID, 1700);
  const row = await openSound(panel, '1000 Hz tone');
  await row.getByRole('switch', { name: 'Compress' }).click();
  // 10 dB over -30 at 3:1 leaves a third of it.
  await alloy.hear({ [MID]: -30 + 10 / 3, 1700: NORMAL });
  await expect(row.getByText('Turning loud parts down by 7 dB right now.')).toBeVisible();
  await row.getByRole('slider', { name: 'Ratio' }).fill('10');
  await alloy.hear({ [MID]: -29, 1700: NORMAL });
  await row.getByRole('switch', { name: 'Compress' }).click();
  await alloy.hear({ [MID]: NORMAL, 1700: NORMAL });

  // A 1 kHz tone at -20 dBFS on both sides measures -20 LUFS, 3 above the target.
  await row.getByRole('switch', { name: 'Even out loudness' }).click();
  await expect(row.getByText('Measured −20 LUFS, turned down by 3 dB.')).toBeVisible();
  await alloy.hear({ [MID]: -23, 1700: NORMAL });
  await row.getByRole('switch', { name: 'Even out loudness' }).click();
  await alloy.hear({ [MID]: NORMAL });
});

test('balance and mono place the sound, and center restores it', async ({ alloy }) => {
  const { panel, tabs } = await managed(alloy, MID);
  const row = await openSound(panel, '1000 Hz tone');
  const heard = async (left: number | null, right: number | null, hz = MID) => {
    const got = await sides(hz);
    [left, right].forEach((want, i) => {
      if (want === null) expect(got[i]).toBeLessThan(-60);
      else expect(Math.abs((got[i] ?? 0) - want), `side ${i}: ${got[i]}`).toBeLessThan(0.8);
    });
  };
  const balance = row.getByRole('slider', { name: 'Balance' });
  await heard(NORMAL, NORMAL);
  await balance.fill('-1');
  await heard(NORMAL, null);
  await balance.fill('0.5');
  await heard(at(0.5), NORMAL);
  await row.getByRole('button', { name: /reset balance$/ }).click();
  await heard(NORMAL, NORMAL);

  // A tone on the left side only.
  await tabs[0]?.evaluate(() => {
    const context = new AudioContext();
    const tone = new OscillatorNode(context, { frequency: 3000 });
    tone
      .connect(new GainNode(context, { gain: 0.1 }))
      .connect(new StereoPannerNode(context, { pan: -1 }))
      .connect(context.destination);
    tone.start();
  });
  await heard(NORMAL, null, 3000);
  await row.getByRole('switch', { name: 'Mono' }).click();
  await heard(at(0.5), at(0.5), 3000);
  await row.getByRole('switch', { name: 'Mono' }).click();
  await heard(NORMAL, null, 3000);
});

test('focus turns the others down and gives every one its own level back', async ({ alloy }) => {
  const { panel, tabs } = await managed(alloy, 440, MID, 1700);
  await alloy.tone(3000);
  await strip(panel, '1000 Hz tone')
    .getByRole('slider', { name: /^Volume/ })
    .fill('50');
  await panel.getByRole('button', { name: 'Focus on 440 Hz tone' }).click();
  await expect(panel.getByRole('heading', { name: 'In focus: 440 Hz tone' })).toBeVisible();
  await expect(panel.getByText('Turned down: 1000 Hz tone, 1700 Hz tone.')).toBeVisible();
  await alloy.hear({ 440: NORMAL, [MID]: at(0.5 * 0.2), 1700: at(0.2), 3000: NORMAL });

  // A volume set meanwhile is the user's, so it counts during focus and stays after it.
  await strip(panel, '1700 Hz tone')
    .getByRole('slider', { name: /^Volume/ })
    .fill('80');
  await panel.getByRole('slider', { name: 'Level of the other tabs during focus' }).fill('50');
  await alloy.hear({ 440: NORMAL, [MID]: at(0.25), 1700: at(0.4), 3000: NORMAL });

  // A mute is the user's too. It neither ends with focus nor is mistaken for part of it.
  await panel.getByRole('button', { name: 'Mute 1000 Hz tone' }).click();
  await expect(panel.getByText('Muted separately, and stays so: 1000 Hz tone.')).toBeVisible();
  // The worker goes away and comes back in between.
  await alloy.stopWorker();
  await panel.getByRole('button', { name: 'Focus on 1700 Hz tone' }).click();
  await alloy.hear({ 440: at(0.5), [MID]: null, 1700: at(0.8), 3000: NORMAL });
  await panel.getByRole('button', { name: 'End focus' }).click();
  await alloy.hear({ 440: NORMAL, [MID]: null, 1700: at(0.8), 3000: NORMAL });
  await panel.getByRole('button', { name: 'Mute 1000 Hz tone' }).click();
  await alloy.hear({ 440: NORMAL, [MID]: at(0.5), 1700: at(0.8), 3000: NORMAL });

  // Silence in the focused tab lifts the others, and its sound lowers them again.
  await panel.getByRole('button', { name: 'Focus on 440 Hz tone' }).click();
  await alloy.hear({ [MID]: at(0.25) });
  await tabs[0]?.locator('audio').evaluate((el: HTMLAudioElement) => el.pause());
  await expect(panel.getByText(/It is silent, so the others play as usual/)).toBeVisible();
  await alloy.hear({ 440: null, [MID]: at(0.5), 1700: at(0.8) });
  await tabs[0]?.locator('audio').evaluate((el: HTMLAudioElement) => el.play());
  await expect(panel.getByText(/^Turned down/)).toBeVisible();
  await alloy.hear({ 440: NORMAL, [MID]: at(0.25), 1700: at(0.4) });

  // It ends with the tab.
  await tabs[0]?.close();
  await expect(panel.getByRole('button', { name: 'End focus' })).toHaveCount(0);
  await alloy.hear({ 440: null, [MID]: at(0.5), 1700: at(0.8), 3000: NORMAL });
});

test('a new tab joins an active focus, and stopping the focused tab ends it', async ({ alloy }) => {
  const { panel } = await managed(alloy, 440);
  await panel.getByRole('button', { name: 'Focus on 440 Hz tone' }).click();
  await expect(panel.getByText('No other tab is under volume control yet.')).toBeVisible();
  const late = await alloy.tone(MID);
  await alloy.hear({ 440: NORMAL, [MID]: NORMAL });
  await alloy.capture(late);
  await alloy.hear({ 440: NORMAL, [MID]: at(0.2) });
  // A held-back tab that leaves volume control plays as the page wants it.
  await alloy.press(KEYS.capture, late);
  await alloy.hear({ 440: NORMAL, [MID]: NORMAL });
  await alloy.press(KEYS.capture, late);
  await alloy.hear({ 440: NORMAL, [MID]: at(0.2) });
  await panel.getByRole('button', { name: 'Stop volume control for 440 Hz tone' }).click();
  await alloy.hear({ 440: NORMAL, [MID]: NORMAL });
  expect((await alloy.state()).focus).toBeNull();
});

test('two loud tabs stay under the ceiling, and quiet sound passes unchanged', async ({ alloy }) => {
  const { panel, tabs } = await managed(alloy, 440, MID);
  await expect(panel.getByText('Peaks clear')).toBeVisible();
  for (const [i, tab] of tabs.entries()) {
    await tab.locator('audio').evaluate((el: HTMLAudioElement) => el.pause());
    await tab.evaluate(
      (hz) => {
        const context = new AudioContext();
        const tone = new OscillatorNode(context, { frequency: hz });
        tone.connect(new GainNode(context, { gain: 0.9 })).connect(context.destination);
        tone.start();
      },
      [450, 1010][i] ?? 0,
    );
  }
  // Their sum peaks at 1.8, which is 5.1 dB over full scale. Without protection the device would clip it.
  await expect(panel.getByText('Limiting peaks by 5 dB')).toBeVisible();
  const from = Date.now();
  await panel.waitForTimeout(1500);
  const pcm = alloy.speaker.since(from);
  const top = pcm.reduce((a, b) => Math.max(a, Math.abs(b)), 0) / 32_768;
  expect(top).toBeGreaterThan(0.9);
  expect(top).toBeLessThanOrEqual(10 ** (-0.3 / 20) + 0.002);
  // A sine that is only turned down has no overtones. A clipped one has a strong third.
  const [third = 0] = await alloy.speaker.levels([1350]);
  expect(third).toBeLessThan(-40);
});

test('meters show what is played, only while they are visible, and let the worker sleep', async ({
  alloy,
}) => {
  const { panel, tabs } = await managed(alloy, 440, MID);
  const level = (name: string) =>
    panel
      .getByRole('meter', { name })
      .getAttribute('aria-valuenow')
      .then((v) => Number(v));
  const near = (name: string, db: number) =>
    expect.poll(async () => Math.abs((await level(name)) - db), { message: name }).toBeLessThanOrEqual(1);
  await near('Level of 440 Hz tone', NORMAL);
  await near('Output level', NORMAL + 6);
  await strip(panel, '440 Hz tone')
    .getByRole('slider', { name: /^Volume/ })
    .fill('25');
  await near('Level of 440 Hz tone', at(0.25));
  await near('Level of 1000 Hz tone', NORMAL);
  await panel.getByRole('button', { name: 'Mute 440 Hz tone' }).click();
  await near('Level of 440 Hz tone', -60);
  await panel.getByRole('button', { name: 'Mute 440 Hz tone' }).click();

  // The bars peak where the tone is.
  await openSound(panel, '1000 Hz tone');
  const tallest = () =>
    panel.locator('.tone-bars rect').evaluateAll((bars) => {
      const of = (b: Element, a: string) => Number(b.getAttribute(a));
      const top = bars.reduce((a, b) => (of(b, 'height') > of(a, 'height') ? b : a));
      const hz = (x: number) => 20 * 1000 ** (x / 300);
      return of(top, 'height') > 20
        ? hz(of(top, 'x')) * 0.97 < 1000 && hz(of(top, 'x') + of(top, 'width')) * 1.03 > 1000
        : null;
    });
  await expect.poll(tallest).toBe(true);

  // Readings keep coming while the worker is gone, and do not bring it back.
  // A tone that starts over is news from the page, and rightly wakes the worker. These last long enough.
  for (const [i, tab] of tabs.entries())
    await tab.locator('audio').evaluate(async (el: HTMLAudioElement, hz) => {
      el.src = `/tone-${hz}-90.wav`;
      await el.play();
    }, [440, MID][i]);
  await panel.waitForTimeout(1500);
  await alloy.stopWorker();
  await panel.waitForTimeout(12_000);
  expect(await alloy.contexts('BACKGROUND')).toBe(0);
  await near('Level of 1000 Hz tone', NORMAL);

  // Nobody looking means nothing measured.
  const frames = () =>
    panel.evaluate(async () => {
      const channel = new BroadcastChannel('alloy-meters');
      let count = 0;
      channel.onmessage = ({ data }: MessageEvent<{ type: string }>) => {
        if (data.type === 'levels') count++;
      };
      await new Promise((done) => setTimeout(done, 1000));
      channel.close();
      return count;
    });
  expect(await frames()).toBeGreaterThan(10);
  await alloy.panel('Settings');
  await panel.waitForTimeout(3000);
  expect(await frames()).toBe(0);
  await alloy.panel('Mixer');
  await near('Level of 1000 Hz tone', NORMAL);
  for (const tab of tabs) await tab.close();
});

test('two views share the meters, and each can come and go on its own', async ({ alloy }) => {
  const { panel } = await managed(alloy, 440, MID);
  /** What the audio page sends in one second: how many frames, and whose frequencies are in them. */
  const heard = (page: Page) =>
    page.evaluate(async () => {
      const channel = new BroadcastChannel('alloy-meters');
      const got: { frames: number; of: number[]; tabs: number } = { frames: 0, of: [], tabs: 0 };
      channel.onmessage = ({
        data,
      }: MessageEvent<{ type: string; channels: unknown[]; spectrum: { of: number } | null }>) => {
        if (data.type !== 'levels') return;
        got.frames++;
        got.tabs = data.channels.length;
        if (data.spectrum && !got.of.includes(data.spectrum.of)) got.of.push(data.spectrum.of);
      };
      await new Promise((done) => setTimeout(done, 1000));
      channel.close();
      return got;
    });
  // Without an open editor nobody needs frequencies, so none are worked out.
  const level = (page: Page) =>
    page.getByRole('meter', { name: 'Level of 1000 Hz tone' }).getAttribute('aria-valuenow');
  await expect.poll(() => level(panel)).toBe('-20');
  expect(await heard(panel)).toMatchObject({ of: [], tabs: 2 });

  const opened = alloy.context.waitForEvent('page');
  await panel.evaluate(
    (url) => chrome.windows.create({ url, width: 460, height: 700, left: 420 }),
    alloy.url('sidepanel'),
  );
  const second = await opened;
  await second.getByRole('button', { name: 'Mixer', exact: true }).click();
  await openSound(second, '1000 Hz tone');
  await expect.poll(() => level(second)).toBe('-20');
  const tabId = (await alloy.sessions())[1]?.tabId;
  await expect.poll(async () => (await heard(panel)).of).toEqual([tabId]);

  // The view without an editor stays, and its frames go on without frequencies.
  await second.close();
  await expect.poll(async () => (await heard(panel)).of).toEqual([]);
  expect((await heard(panel)).frames).toBeGreaterThan(10);
  expect(await level(panel)).toBe('-20');

  // A tab that is let go has no reading any more. The other one does.
  await panel.getByRole('button', { name: 'Stop volume control for 440 Hz tone' }).click();
  await expect.poll(async () => (await heard(panel)).tabs).toBe(1);
  expect(await level(panel)).toBe('-20');

  // Leaving says so, which ends the measuring at once rather than after the timeout.
  await alloy.panel('Settings');
  await panel.waitForTimeout(300);
  expect((await heard(panel)).frames).toBe(0);
});

test('losing the audio page gives every tab back, and sound settings do not return by themselves', async ({
  alloy,
}) => {
  const { panel } = await managed(alloy, 440, MID);
  const row = await openSound(panel, '1000 Hz tone');
  await row.getByRole('slider', { name: '1 kilohertz' }).fill('-12');
  await panel.getByRole('button', { name: 'Focus on 1000 Hz tone' }).click();
  await alloy.hear({ 440: at(0.2), [MID]: NORMAL - 12 });
  await panel.evaluate(() => chrome.offscreen.closeDocument());
  await alloy.hear({ 440: NORMAL, [MID]: NORMAL });
  await expect.poll(async () => (await alloy.sessions()).length).toBe(0);
  expect((await alloy.state()).focus).toBeNull();
});

test('own profiles: save, change, rename, delete, export, import', async ({ alloy }) => {
  const { panel } = await managed(alloy, MID);
  const row = await openSound(panel, '1000 Hz tone');
  const profile = row.getByRole('combobox', { name: 'Profile' });
  const chosen = () => profile.evaluate((e: HTMLSelectElement) => e.selectedOptions[0]?.textContent);
  const save = async (name: string) => {
    await row.getByRole('button', { name: 'Save as new' }).click();
    await row.getByRole('textbox', { name: 'Profile name' }).fill(name);
    await row.getByRole('button', { name: 'Save', exact: true }).click();
  };
  const band = row.getByRole('slider', { name: '1 kilohertz' });
  await band.fill('-6');
  await expect.poll(chosen).toBe('Flat, changed');
  await save('Flat');
  await expect(panel.getByText(/already/)).toBeVisible();
  await row.getByRole('textbox', { name: 'Profile name' }).fill('  Late   night ');
  await row.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(chosen).toBe('Late night');
  await band.fill('-12');
  await expect.poll(chosen).toBe('Late night, changed');
  await row.getByRole('button', { name: 'Update Late night' }).click();
  await expect.poll(chosen).toBe('Late night');
  await row.getByRole('button', { name: 'Rename Late night' }).click();
  await row.getByRole('textbox', { name: 'Profile name' }).fill('Evening');
  await row.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect.poll(chosen).toBe('Evening');
  // Another curve and back proves that the profile holds the changed value.
  await profile.selectOption('warm');
  await profile.selectOption({ label: 'Evening' });
  await expect(band).toHaveValue('-12');
  await alloy.hear({ [MID]: NORMAL - 12 });

  await panel.getByText(/^Profiles and sites/).click();
  await panel.getByRole('button', { name: 'Export profiles' }).click();
  await expect.poll(() => Object.keys(alloy.files())).toEqual(['alloy-sound-profiles.json']);
  const file = readFileSync(`${alloy.folder}/alloy-sound-profiles.json`, 'utf8');
  const tone = flatWith({ bands: [0, 0, 0, 0, -12, 0, 0, 0] });
  expect(JSON.parse(file)).toEqual(JSON.parse(writeProfileFile([{ id: 'x', name: 'Evening', tone }])));

  const pick = (content: string) =>
    panel
      .getByLabel('Profile file')
      .setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(content) });
  await pick(file);
  await expect(panel.getByText('1 profile added.')).toBeVisible();
  await expect(profile.locator('option', { hasText: 'Evening (2)' })).toHaveCount(1);
  const damaged = file.replace('-12', '400');
  await pick(damaged);
  await expect(panel.getByText('Nothing in this file could be used.')).toBeVisible();
  await pick('<html>');
  await expect(panel.getByText('This is not an Alloy profile file. Nothing was changed.')).toBeVisible();
  await pick(file + ' '.repeat(70_000));
  await expect(panel.getByText('This is not an Alloy profile file. Nothing was changed.')).toBeVisible();

  await row.getByRole('button', { name: 'Delete Evening', exact: true }).click();
  await expect.poll(chosen).toBe('Your own');
  await alloy.hear({ [MID]: NORMAL - 12 });
  await panel.screenshot({ path: `${SHOTS}/mixer-profiles.png`, fullPage: true });
});

test('a remembered site gets its sound back, and only once volume control is on', async ({ alloy }) => {
  const { panel, tabs } = await managed(alloy, MID);
  const [tab] = tabs;
  if (!tab) return;
  const row = await openSound(panel, '1000 Hz tone');
  await row.getByRole('slider', { name: /^Volume/ }).fill('50');
  await row.getByRole('slider', { name: '1 kilohertz' }).fill('-6');
  await alloy.hear({ [MID]: at(0.5) - 6 });
  await row.getByRole('button', { name: 'Remember' }).click();
  await expect(row.getByText('Remembered. It applies when you turn on volume control there.')).toBeVisible();
  await row.getByRole('button', { name: /^Stop volume control/ }).click();
  await alloy.hear({ [MID]: NORMAL });

  // Opening the site starts nothing.
  await tab.reload();
  await play(tab);
  await alloy.hear({ [MID]: NORMAL });
  expect(await alloy.sessions()).toEqual([]);
  await alloy.capture(tab);
  await alloy.hear({ [MID]: at(0.5) - 6 });
  // Another site is not affected.
  const other = await alloy.tone(1700, 'http://127.0.0.1:8982');
  await alloy.capture(other);
  await alloy.hear({ [MID]: at(0.5) - 6, 1700: NORMAL });

  await panel.getByText(/^Profiles and sites/).click();
  await panel.getByRole('button', { name: 'Forget localhost:8981' }).click();
  await expect(panel.getByText(/No sites remembered/)).toBeVisible();
  // Forgetting is about the next time. What plays now stays as it is.
  await alloy.hear({ [MID]: at(0.5) - 6 });
  await alloy.press(KEYS.capture, tab);
  await expect.poll(async () => (await alloy.sessions()).length).toBe(1);
  await alloy.capture(tab);
  await alloy.hear({ [MID]: NORMAL });
});

test('the popup says what is active and leads to the Mixer', async ({ alloy }) => {
  const { panel, tabs } = await managed(alloy, 440, MID);
  const row = await openSound(panel, '1000 Hz tone');
  await row.getByRole('combobox', { name: 'Profile' }).selectOption('vocal');
  await panel.getByRole('button', { name: 'Focus on 440 Hz tone' }).click();
  await expect.poll(async () => (await alloy.sessions()).map((s) => s.duck)).toEqual([1, 0.2]);
  const [tab] = tabs;
  if (!tab) return;
  const popup = await alloy.popup(tab);
  await expect.poll(() => popup.text()).toContain('In focus');
  expect(await popup.text()).toContain('At 20% for focus, Vocal');
  expect(await popup.evaluate<boolean>(`Boolean(document.querySelector('[aria-label="Open Mixer"]'))`)).toBe(
    true,
  );
  await popup.screenshot(`${SHOTS}/popup-sound.png`);
  await popup.close();
});
