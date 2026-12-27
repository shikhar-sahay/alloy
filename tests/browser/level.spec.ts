// The one level and the presets, as recorded from the output device while Chrome plays.
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { boostDb, SOUND_PRESETS } from '../../src/core/sound.ts';
import { at, expect, NORMAL, test, type Alloy } from './support/alloy.ts';

const SHOTS = 'test-results/screens';
/** Places on the slider. Up to 100 they are percent, and from there on five percent each. */
const place = (percent: number) => (percent <= 100 ? percent : 100 + (percent - 100) / 5);
/** Turns the site's own player down, so that its sound is really quiet before Alloy gets it. */
const quiet = (tab: Page, volume: number) =>
  tab.locator('#tone').evaluate((el, v) => ((el as HTMLAudioElement).volume = v), volume);
const heard = async (alloy: Alloy, hz: number) => (await alloy.speaker.levels([hz]))[0] ?? Number.NaN;
const near = async (alloy: Alloy, hz: number, want: number, within = 0.8) =>
  expect
    .poll(async () => Math.abs((await heard(alloy, hz)) - want), { timeout: 12_000 })
    .toBeLessThan(within);

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

test('one slider goes from silence to 600%, and quiet sound follows it', async ({ alloy }) => {
  test.setTimeout(90_000);
  const tab = await alloy.tone(1000);
  await quiet(tab, 0.05);
  const original = NORMAL - 26;
  await near(alloy, 1000, original);
  // Opened first, because a popup closes when another window comes to the front.
  await alloy.panel();
  let popup = await alloy.popup(tab);
  expect(await popup.text()).toContain('Original sound');
  await popup.screenshot(`${SHOTS}/popup-level-off.png`);
  await popup.setVolume('Volume of 1000 Hz tone', place(300));
  await expect.poll(async () => (await alloy.sessions())[0]?.volume).toBe(3);
  await near(alloy, 1000, original + boostDb(3));
  await popup.setVolume('Volume of 1000 Hz tone', place(600));
  await expect.poll(async () => (await alloy.sessions())[0]?.volume).toBe(6);
  await near(alloy, 1000, original + boostDb(6));
  expect(await popup.text()).toContain('Lifts quiet sound by up to +16 dB');
  await popup.screenshot(`${SHOTS}/popup-level-600.png`);
  // The site gets loud. The boost lets go of it instead of making it louder still.
  await quiet(tab, 1);
  await expect.poll(() => heard(alloy, 1000)).toBeLessThan(-8);
  expect(await heard(alloy, 1000)).toBeGreaterThan(NORMAL - 0.5);
  await popup.setVolume('Volume of 1000 Hz tone', place(50));
  await near(alloy, 1000, at(0.5));
  await popup.setVolume('Volume of 1000 Hz tone', 0);
  await expect.poll(() => heard(alloy, 1000)).toBeLessThan(-100);
  await popup.click('Reset sound to the original');
  await near(alloy, 1000, NORMAL, 0.1);
  await popup.close();
  // What is shown is what is set, also in a popup that opens later.
  popup = await alloy.popup(tab);
  await popup.click('Voice Boost');
  await expect.poll(async () => (await alloy.sessions())[0]?.processing.lift).toBe(14);
  await popup.screenshot(`${SHOTS}/popup-voice.png`);
  await popup.click('Default');
  await near(alloy, 1000, NORMAL, 0.1);
  await popup.close();
});

test('a preset is enough to start, and both views and the Mixer show the same', async ({ alloy }) => {
  test.setTimeout(90_000);
  const tab = await alloy.tone(125);
  await alloy.panel();
  const popup = await alloy.popup(tab);
  await popup.click('Bass Boost');
  await expect.poll(async () => (await alloy.sessions())[0]?.status).toBe('active');
  const pressed = (name: string) =>
    popup.evaluate<string | null>(
      `[...document.querySelectorAll('.preset')].find((b) => b.textContent === ${JSON.stringify(name)})?.getAttribute('aria-pressed')`,
    );
  await expect.poll(() => pressed('Bass Boost')).toBe('true');
  const bass = await heard(alloy, 125);
  expect(bass).toBeGreaterThan(NORMAL - 1);
  await popup.close();
  const panel = await alloy.panel('Mixer');
  const row = panel.getByRole('listitem').filter({ hasText: '125 Hz tone' }).first();
  await row.getByRole('button', { name: /^Sound/ }).click();
  const presets = row.getByRole('group', { name: 'Sound presets' });
  await expect(presets.getByRole('button', { name: 'Bass Boost' })).toHaveAttribute('aria-pressed', 'true');
  for (const preset of SOUND_PRESETS) {
    await presets.getByRole('button', { name: preset.name, exact: true }).click();
    await expect(presets.getByRole('button', { name: preset.name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect
      .poll(async () => (await alloy.sessions())[0]?.processing)
      .toMatchObject(preset.id === 'default' ? { lift: 0, profile: 'flat' } : preset.sound);
  }
  // The level is one value everywhere.
  const slider = panel.getByRole('slider', { name: 'Volume of 125 Hz tone' });
  await slider.fill(String(place(250)));
  await expect(slider).toHaveAttribute('aria-valuetext', /250%/);
  const again = await alloy.popup(tab);
  await expect
    .poll(() =>
      again.evaluate<string>(`document.querySelector('[aria-label="Volume of 125 Hz tone"]').ariaValueText`),
    )
    .toMatch(/250%/);
  await again.setVolume('Volume of 125 Hz tone', place(120));
  await expect(slider).toHaveAttribute('aria-valuetext', /120%/);
  await again.close();
  await panel.screenshot({ path: `${SHOTS}/mixer-presets.png`, fullPage: true });
});

test('mute, other tabs, and new tabs are not touched by a boost', async ({ alloy }) => {
  const first = await alloy.tone(440);
  await quiet(first, 0.1);
  await alloy.capture(first);
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('200');
  await near(alloy, 440, NORMAL - 20 + boostDb(6), 1);
  const second = await alloy.tone(1000);
  await near(alloy, 1000, NORMAL);
  await alloy.capture(second);
  const sessions = await alloy.sessions();
  expect(sessions.map((s) => s.volume).sort()).toEqual([1, 6]);
  expect(sessions.map((s) => s.processing.lift)).toEqual([0, 0]);
  await panel.getByRole('button', { name: 'Mute 440 Hz tone' }).click();
  await expect.poll(() => heard(alloy, 440)).toBeLessThan(-100);
  await near(alloy, 1000, NORMAL);
  await panel.getByRole('button', { name: 'Mute 440 Hz tone' }).click();
  await near(alloy, 440, NORMAL - 20 + boostDb(6), 1);
  // Leaving the site ends it, and the next page starts at its own level.
  await first.goto('http://127.0.0.1:8982/tone.html?hz=440');
  await expect.poll(async () => (await alloy.sessions()).length).toBe(1);
});

test('no step in level or preset can be heard as a click', async ({ alloy }) => {
  const tab = await alloy.tone(440);
  await quiet(tab, 0.2);
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  const slider = panel.getByRole('slider', { name: 'Volume of 440 Hz tone' });
  await alloy.speaker.levels([440]);
  const from = Date.now();
  for (const to of ['200', '30', '160', '100']) {
    await slider.fill(to);
    await panel.waitForTimeout(500);
  }
  const pcm = alloy.speaker.since(from);
  // A 440 Hz tone cannot move faster than this between two samples, at the loudest it gets here.
  let peak = 0;
  let step = 0;
  let last = pcm[0] ?? 0;
  for (const s of pcm) {
    peak = Math.max(peak, Math.abs(s));
    step = Math.max(step, Math.abs(s - last));
    last = s;
  }
  expect(peak).toBeLessThan(32_768 * 10 ** (-1 / 20));
  expect(step / peak).toBeLessThan(2 * Math.sin((Math.PI * 440) / 48_000) * 1.5);
});

test('a level that was just set arrives, also if the view changes at once', async ({ alloy }) => {
  const tab = await alloy.tone(440);
  await alloy.capture(tab);
  const panel = await alloy.panel('Overview');
  await expect(panel.getByRole('slider', { name: 'Volume of 440 Hz tone' })).toBeVisible();
  await panel.evaluate(async () => {
    const slider = document.querySelector<HTMLInputElement>('[aria-label="Volume of 440 Hz tone"]');
    const mixer = [...document.querySelectorAll<HTMLElement>('nav button')].find(
      (b) => b.textContent === 'Mixer',
    );
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(slider, '50');
    slider?.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
    mixer?.click();
  });
  await expect(panel.getByRole('heading', { name: 'Master' })).toBeVisible();
  await expect.poll(async () => (await alloy.sessions())[0]?.volume).toBe(0.5);
});

test('a level set in the popup arrives, also if the popup closes at once', async ({ alloy }) => {
  const tab = await alloy.tone(440);
  await alloy.capture(tab);
  const popup = await alloy.popup(tab);
  // The popup can be gone before it answers. What counts is what the tab got.
  const gone = (e: unknown) => {
    if (!String(e).includes('The popup closed')) throw e;
  };
  await popup
    .evaluate(
      `(() => {
    const slider = document.querySelector('[aria-label^=Volume]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '50');
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(() => window.close(), 0);
  })()`,
    )
    .catch(gone);
  await expect.poll(async () => (await alloy.sessions())[0]?.volume).toBe(0.5);
});

test('a level set while the view is changing arrives', async ({ alloy }) => {
  const tab = await alloy.tone(440);
  await alloy.capture(tab);
  const panel = await alloy.panel('Overview');
  for (const percent of [20, 40, 60, 80, 30, 50]) {
    await panel.getByRole('button', { name: 'Overview', exact: true }).click();
    await expect(panel.locator('.sound-card input[type=range]')).toBeVisible();
    // No wait here: the slider of the Overview is still there, and goes away with the next render.
    await panel.getByRole('button', { name: 'Mixer', exact: true }).click();
    await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill(String(percent));
    await expect.poll(async () => (await alloy.sessions())[0]?.volume, { timeout: 3000 }).toBe(percent / 100);
  }
});
