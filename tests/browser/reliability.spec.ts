// Breaks the real audio thread and races the real browser, then checks what is left: sound, streams, state.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { at, expect, KEYS, NORMAL, test, type Alloy } from './support/alloy.ts';

type Moment = 'when made' | 'at its first block' | 'after a few blocks' | 'when it gets loud';

/**
 * Makes one kind of processor in this copy of the extension throw a real exception on Chrome's audio thread.
 * Everything else is the production build. Returns the way back. The audio page reads the file when it opens.
 */
function sabotage(alloy: Alloy, which: 'alloy-strip' | 'alloy-output', moment: Moment): () => void {
  const file = join(alloy.extension, 'worklet.js');
  const real = readFileSync(file, 'utf8');
  const rigged = `
const registerProcessor = (name, Real) => globalThis.registerProcessor(name, name !== '${which}' ? Real : class extends Real {
  blocks = 0;
  constructor(options) {
    super(options);
    if ('${moment}' === 'when made') throw new Error('Sabotaged');
  }
  process(inputs, outputs) {
    this.blocks++;
    const loud = inputs[0]?.[0]?.some((x) => Math.abs(x) > 0.5);
    if ({ 'at its first block': true, 'after a few blocks': this.blocks > 4, 'when it gets loud': loud }['${moment}'])
      throw new Error('Sabotaged');
    return super.process(inputs, outputs);
  }
});
`;
  writeFileSync(file, rigged + real);
  return () => writeFileSync(file, real);
}

/** A tenth of a second of loud sound in one tab, which is what sets the sabotage off. */
const burst = (tab: Page) =>
  tab.evaluate(async () => {
    const context = new AudioContext();
    const tone = new OscillatorNode(context, { frequency: 5000 });
    tone.connect(new GainNode(context, { gain: 0.8 })).connect(context.destination);
    tone.start();
    await new Promise((done) => setTimeout(done, 100));
    await context.close();
  });

/** What Chrome itself says about captured tabs and badges. */
const chromeSays = async (alloy: Alloy) =>
  (await alloy.panel()).evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const captured = await chrome.tabCapture.getCapturedTabs();
    const badges = await Promise.all(tabs.map((t) => chrome.action.getBadgeText({ tabId: t.id })));
    return {
      streams: captured.filter((c) => c.status === 'active' || c.status === 'pending').length,
      badges: badges.filter((b) => b === 'ON').length,
    };
  });

const muteOf = (panel: Page, tabId: number) =>
  panel.evaluate(async (id) => (await chrome.tabs.get(id)).mutedInfo?.muted, tabId);

test('a failed tab processor gives that tab back, and leaves the other managed', async ({ alloy }) => {
  sabotage(alloy, 'alloy-strip', 'when it gets loud');
  const broken = await alloy.tone(440);
  await alloy.capture(broken);
  await alloy.capture(await alloy.tone(1000));
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('25');
  await panel.getByRole('slider', { name: 'Volume of 1000 Hz tone' }).fill('50');
  await panel.getByRole('button', { name: 'Focus on 440 Hz tone' }).click();
  await alloy.hear({ 440: at(0.25), 1000: at(0.1) });

  await burst(broken);
  await expect(panel.getByRole('button', { name: 'End focus' })).toHaveCount(0);
  await expect(panel.getByText('Volume control was interrupted.').first()).toBeVisible();
  // One is Chrome's again at full level. The other keeps its volume, and nobody holds it down any more.
  await alloy.hear({ 440: NORMAL, 1000: at(0.5) });
  expect(await chromeSays(alloy)).toEqual({ streams: 1, badges: 1 });
  expect((await alloy.sessions()).map((s) => s.duck)).toEqual([1]);
  await expect(panel.getByRole('meter', { name: 'Level of 440 Hz tone' })).toHaveCount(0);
  await expect
    .poll(async () =>
      Number(await panel.getByRole('meter', { name: 'Output level' }).getAttribute('aria-valuenow')),
    )
    .toBe(Math.round(at(0.5)));

  // The same tab can be managed again, by a new processor on the same healthy output.
  await alloy.capture(broken);
  await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('25');
  await alloy.hear({ 440: at(0.25), 1000: at(0.5) });
  expect(await chromeSays(alloy)).toEqual({ streams: 2, badges: 2 });
});

test('a failed output gives every tab back, keeps mutes, and is built anew on request', async ({ alloy }) => {
  const repair = sabotage(alloy, 'alloy-output', 'when it gets loud');
  const [one, two] = [await alloy.tone(440), await alloy.tone(1000)];
  await alloy.capture(one);
  await alloy.capture(two);
  await alloy.capture(await alloy.tone(1700));
  const panel = await alloy.panel('Mixer');
  await panel.getByRole('button', { name: 'Mute 1700 Hz tone' }).click();
  await panel.getByRole('slider', { name: 'Volume of 1000 Hz tone' }).fill('25');
  await panel.getByRole('button', { name: 'Focus on 440 Hz tone' }).click();
  await alloy.hear({ 440: NORMAL, 1000: at(0.05), 1700: null });

  await burst(one);
  await expect.poll(async () => (await alloy.sessions()).length).toBe(0);
  await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
  await alloy.hear({ 440: NORMAL, 1000: NORMAL, 1700: null });
  expect(await chromeSays(alloy)).toEqual({ streams: 0, badges: 0 });
  expect((await alloy.state()).focus).toBeNull();
  // Nothing starts again by itself.
  await panel.waitForTimeout(2500);
  expect(await chromeSays(alloy)).toEqual({ streams: 0, badges: 0 });

  repair();
  await alloy.capture(two);
  await panel.getByRole('slider', { name: 'Volume of 1000 Hz tone' }).fill('25');
  await alloy.hear({ 440: NORMAL, 1000: at(0.25) });
  await expect
    .poll(async () =>
      Number(await panel.getByRole('meter', { name: 'Output level' }).getAttribute('aria-valuenow')),
    )
    .toBe(Math.round(at(0.25)));
  // The new output is protected like the first one was. The other two tabs are out of the recording.
  await one.close();
  await two.evaluate(async () => {
    document.querySelector('audio')?.pause();
    const context = new AudioContext();
    for (const frequency of [1010, 1310]) {
      const tone = new OscillatorNode(context, { frequency });
      tone.connect(new GainNode(context, { gain: 0.9 })).connect(context.destination);
      tone.start();
    }
    await context.resume();
  });
  await panel.getByRole('slider', { name: 'Volume of 1000 Hz tone' }).fill('100');
  await expect(panel.getByText(/^Limiting peaks by/)).toBeVisible();
  // Read where the promise is made, at the limiter itself. The recording comes after the sound server has turned
  // 44.1 kHz into 48 kHz, which can lift a clipped wave like this one a little between the samples.
  const top = await panel.evaluate(async () => {
    let highest = 0;
    const channel = new BroadcastChannel('alloy-meters');
    channel.onmessage = ({ data }: MessageEvent<{ type: string; output: { peak: number[] } }>) => {
      if (data.type === 'levels') highest = Math.max(highest, ...data.output.peak);
    };
    await new Promise((done) => setTimeout(done, 1500));
    channel.close();
    return highest;
  });
  expect(top).toBeGreaterThan(0.95);
  expect(top).toBeLessThanOrEqual(10 ** (-0.3 / 20));
  expect(await chromeSays(alloy)).toEqual({ streams: 1, badges: 1 });
});

for (const which of ['alloy-strip', 'alloy-output'] as const)
  for (const moment of ['when made', 'at its first block', 'after a few blocks'] as const)
    test(`${which} that breaks ${moment} never takes a tab's sound`, async ({ alloy }) => {
      const repair = sabotage(alloy, which, moment);
      const tab = await alloy.tone(440);
      const panel = await alloy.panel('Mixer');
      await alloy.press(KEYS.capture, tab);
      const notice = panel.getByText(/Volume control could not start|Volume control was interrupted/);
      await expect(notice.first()).toBeVisible();
      await alloy.hear({ 440: NORMAL });
      expect(await alloy.sessions()).toEqual([]);
      expect(await chromeSays(alloy)).toEqual({ streams: 0, badges: 0 });
      expect(await alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
      repair();
      await alloy.capture(tab);
      await panel.getByRole('slider', { name: 'Volume of 440 Hz tone' }).fill('25');
      await alloy.hear({ 440: at(0.25) });
    });

test('a mute at any moment of a start counts', async ({ alloy }) => {
  const tab = await alloy.tone(440);
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  const [first] = await alloy.sessions();
  if (!first) throw new Error('not captured');
  const { tabId } = first;
  const ask = (type: string) =>
    panel.evaluate(
      ([t, id]) => chrome.runtime.sendMessage({ to: 'worker', type: t, params: { tabId: id } }) as unknown,
      [type, tabId] as const,
    );
  for (const [i, delay] of [0, 15, 40, 80, 130, 200, 300].entries()) {
    const muted = i % 2 === 0;
    await ask('capture.stop');
    await panel.evaluate(([id, m]) => chrome.tabs.update(id, { muted: m }), [tabId, !muted] as const);
    const start = ask('capture.start');
    await panel.waitForTimeout(delay);
    // The last of three changes in a row is the one that counts.
    await panel.evaluate(
      async ([id, m]) => {
        for (const now of [m, !m, m]) await chrome.tabs.update(id, { muted: now });
      },
      [tabId, muted] as const,
    );
    expect(await start).toMatchObject({ ok: true });
    await expect.poll(async () => (await alloy.sessions())[0]?.muted, { message: `${delay} ms` }).toBe(muted);
    await alloy.hear({ 440: muted ? null : NORMAL });
    expect(await muteOf(panel, tabId)).toBe(muted);
  }
});

test('a tab in focus at 0% lets the others play', async ({ alloy }) => {
  await alloy.capture(await alloy.tone(440));
  await alloy.capture(await alloy.tone(1000));
  const panel = await alloy.panel('Mixer');
  const volume = panel.getByRole('slider', { name: 'Volume of 440 Hz tone' });
  await panel.getByRole('button', { name: 'Focus on 440 Hz tone' }).click();
  await alloy.hear({ 440: NORMAL, 1000: at(0.2) });
  await volume.fill('0');
  await expect(panel.getByText(/It is at 0% volume, so the others play as usual/)).toBeVisible();
  await alloy.hear({ 440: null, 1000: NORMAL });
  await volume.fill('50');
  await alloy.hear({ 440: at(0.5), 1000: at(0.2) });
});
