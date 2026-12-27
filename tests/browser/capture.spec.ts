import { OTHER_SITE } from '../fixtures/server.ts';
import { at, expect, KEYS, NORMAL, test } from './support/alloy.ts';

const A = 440;
const B = 1000;
const C = 1700;

test('a tab is captured only after the user opens Alloy there', async ({ alloy }) => {
  const tab = await alloy.tone(A);
  const panel = await alloy.panel('Mixer');
  // The panel can hear that a tab is playing, but Chrome hides which one.
  await expect(panel.getByRole('heading', { name: 'Another tab' })).toBeVisible();
  await panel.getByRole('button', { name: 'Control volume' }).click();
  await expect(panel.getByText('only after you open Alloy there')).toBeVisible();
  expect(await alloy.sessions()).toEqual([]);
  await alloy.hear({ [A]: NORMAL });

  await alloy.capture(tab);
  await expect(panel.getByText('Volume control on')).toBeVisible();
  await alloy.hear({ [A]: NORMAL });
});

test('the popup turns volume control on, and closing it changes nothing', async ({ alloy }) => {
  const tab = await alloy.tone(A);
  const popup = await alloy.popup(tab);
  // Moving the level is enough. There is nothing to turn on first.
  await popup.setVolume('Volume of 440 Hz tone', 50);
  await alloy.hear({ [A]: at(0.5) });
  await popup.close();
  await alloy.hear({ [A]: at(0.5) });
});

test('volume, mute and stop do what they say', async ({ alloy }) => {
  const tab = await alloy.tone(A);
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  const fader = panel.getByRole('slider', { name: 'Volume of 440 Hz tone' });
  for (const percent of [50, 25, 10, 100]) {
    await fader.fill(String(percent));
    await alloy.hear({ [A]: at(percent / 100) });
  }
  await fader.fill('0');
  await alloy.hear({ [A]: null });
  await fader.fill('50');
  const mute = panel.getByRole('button', { name: 'Mute 440 Hz tone' });
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await alloy.hear({ [A]: null });
  await mute.click();
  await alloy.hear({ [A]: at(0.5) });
  await panel.getByRole('button', { name: 'Stop volume control for 440 Hz tone' }).click();
  await alloy.hear({ [A]: NORMAL });
  await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
});

test('three tabs are independent, and master scales all of them', async ({ alloy }, info) => {
  const a = await alloy.tone(A);
  const b = await alloy.tone(B);
  const c = await alloy.tone(C, OTHER_SITE);
  for (const tab of [a, b, c]) await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('25');
  await panel.getByRole('slider', { name: 'Volume of 1000 Hz tone' }).fill('50');
  await alloy.hear({ [A]: at(0.25), [B]: at(0.5), [C]: NORMAL });
  await panel.getByRole('button', { name: 'Mute 1700 Hz tone' }).click();
  await alloy.hear({ [A]: at(0.25), [B]: at(0.5), [C]: null });
  await panel.getByRole('slider', { name: 'Master volume' }).fill('50');
  await alloy.hear({ [A]: at(0.125), [B]: at(0.25), [C]: null });
  await panel.locator('#root').screenshot({ path: info.outputPath('mixer-managed.png') });

  // With several sessions the audio page stays open, so a leaked stream would keep its tab silent.
  await panel.getByRole('button', { name: 'Stop volume control for 440 Hz tone' }).click();
  await alloy.hear({ [A]: NORMAL, [B]: at(0.25) });
  await b.close();
  await expect.poll(async () => (await alloy.sessions()).length).toBe(1);
  await alloy.hear({ [A]: NORMAL, [B]: null, [C]: null });
});

test('master leaves tabs outside volume control alone', async ({ alloy }) => {
  const a = await alloy.tone(A);
  await alloy.tone(B);
  await alloy.capture(a);
  await (await alloy.panel('Mixer')).getByRole('slider', { name: 'Master volume' }).fill('25');
  await alloy.hear({ [A]: at(0.25), [B]: NORMAL });
});

test('one mute works before, during and after volume control', async ({ alloy }) => {
  const tab = await alloy.tone(A);
  const popup = await alloy.popup(tab);
  await popup.click('Mute 440 Hz tone');
  await alloy.hear({ [A]: null });
  await popup.close();
  // Chrome's mute has no effect on captured audio. The tab must stay silent all the same.
  await alloy.capture(tab);
  await alloy.hear({ [A]: null });
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('button', { name: 'Mute 440 Hz tone' }).click();
  await alloy.hear({ [A]: NORMAL });
  await panel.getByRole('button', { name: 'Mute 440 Hz tone' }).click();
  await alloy.press(KEYS.capture, tab);
  await expect.poll(async () => (await alloy.sessions()).length).toBe(0);
  await alloy.hear({ [A]: null });
});

test('staying on the site keeps control, leaving it stops and restores', async ({ alloy }) => {
  const tab = await alloy.tone(A);
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('25');
  for (const move of [() => tab.reload(), () => tab.locator('#same').click()]) {
    await move();
    await tab.waitForLoadState();
    await tab.locator('h1').click();
    await tab.locator('audio').evaluate((el: HTMLAudioElement) => el.play());
    await alloy.hear({ [A]: at(0.25) });
  }
  await tab.locator('#other').click();
  await tab.waitForURL(/127\.0\.0\.1/);
  await expect.poll(async () => (await alloy.sessions()).length).toBe(0);
  await expect(panel.getByText('went to a different site')).toBeVisible();
  await tab.locator('h1').click();
  await tab.locator('audio').evaluate((el: HTMLAudioElement) => el.play());
  await alloy.hear({ [A]: NORMAL });
  await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
});

test('repeated start and stop leaves nothing behind', async ({ alloy }) => {
  const tab = await alloy.tone(A);
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  for (let i = 0; i < 10; i++) {
    await panel.getByRole('button', { name: /^Stop volume control/ }).click();
    await panel.getByRole('button', { name: 'Control volume' }).click();
  }
  await expect(panel.getByText('Volume control on')).toBeVisible();
  await alloy.hear({ [A]: NORMAL });
  await panel.getByRole('button', { name: /^Stop volume control/ }).click();
  await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
  await alloy.hear({ [A]: NORMAL });
});

test('the worker can stop and come back without a gap in control', async ({ alloy }) => {
  const tab = await alloy.tone(A);
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  const fader = panel.getByRole('slider', { name: 'Volume of 440 Hz tone' });
  await fader.fill('25');
  await alloy.hear({ [A]: at(0.25) });
  await alloy.stopWorker();
  await expect.poll(() => alloy.contexts('BACKGROUND')).toBe(0);
  await alloy.hear({ [A]: at(0.25) });
  await fader.fill('50');
  await alloy.hear({ [A]: at(0.5) });
  await panel.reload();
  await expect(fader).toHaveValue('50');
});

test('losing the audio page restores the tab and is reported', async ({ alloy }) => {
  const tab = await alloy.tone(A);
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('25');
  await alloy.hear({ [A]: at(0.25) });
  await panel.evaluate(() => chrome.offscreen.closeDocument());
  await alloy.hear({ [A]: NORMAL });
  await expect(panel.getByText('Volume control was interrupted')).toBeVisible();
  await panel.getByRole('button', { name: 'Control volume' }).click();
  await expect(panel.getByText('Volume control on')).toBeVisible();
  await alloy.hear({ [A]: NORMAL });
});

test('sound without a player can still be mixed', async ({ alloy }) => {
  const tab = await alloy.open('sound-only.html');
  await tab.getByRole('button', { name: 'Play' }).click();
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('slider', { name: 'Volume of Web Audio only' }).fill('50');
  await alloy.hear({ 1500: at(0.5) });
  await alloy.panel('Overview');
  await expect(panel.getByRole('button', { name: 'Play Web Audio only' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});
