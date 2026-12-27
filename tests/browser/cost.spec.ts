// What volume control costs, read from the processes themselves. Measurements, not targets: the limits only
// catch a serious regression, because the numbers depend on the machine. docs/findings/ALLOY-M4.md keeps them.
import { readdirSync, readFileSync } from 'node:fs';
import { availableParallelism, release } from 'node:os';
import type { TestInfo } from '@playwright/test';
import { setTimeout as sleep } from 'node:timers/promises';
import { NEUTRAL, VOICE_BOOST, type Processing } from '../../src/core/sound.ts';
import { DEFAULT_SPEED_OVERLAY } from '../../src/core/speed.ts';
import { expect, test, type Alloy } from './support/alloy.ts';
import { command, player, play, send } from './support/film.ts';

const SECONDS = 6;
/** Linux counts processor time in hundredths of a second. */
const TICKS = 100;

function recordRun(alloy: Alloy, info: TestInfo, fixture: string, seconds: number): void {
  info.annotations.push({
    type: 'measurement-environment',
    description: JSON.stringify({
      browser: alloy.context.browser()?.version(),
      platform: process.platform,
      kernel: release(),
      logicalCpus: availableParallelism(),
      fixture,
      seconds,
      method: '/proc process ticks and anonymous resident memory; dedicated test browser',
    }),
  });
}

/** The process that holds Alloy's pages, sound included, and the one that plays Chrome's sound. */
const KINDS = { alloy: '--extension-process', output: 'audio.mojom.AudioService' } as const;

function usage(): Record<keyof typeof KINDS, { ticks: number; mb: number }> {
  const found = { alloy: { ticks: 0, mb: 0 }, output: { ticks: 0, mb: 0 } };
  for (const pid of readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    try {
      const command = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      for (const kind of ['alloy', 'output'] as const) {
        if (!command.includes(KINDS[kind])) continue;
        const stat = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]?.split(' ') ?? [];
        found[kind].ticks += Number(stat[11]) + Number(stat[12]);
        const rss = /^RssAnon:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'));
        found[kind].mb += Number(rss?.[1] ?? 0) / 1024;
      }
    } catch {
      // The process ended while it was being read.
    }
  }
  return found;
}

/** Share of one processor core, in percent, and memory of its own, in MB. */
async function cost() {
  await sleep(1500);
  const before = usage();
  await sleep(SECONDS * 1000);
  const after = usage();
  const share = (kind: keyof typeof KINDS) =>
    Number((((after[kind].ticks - before[kind].ticks) / TICKS / SECONDS) * 100).toFixed(1));
  return { alloy: share('alloy'), output: share('output'), mb: Math.round(after.alloy.mb) };
}

test('processor time and memory, by number of tabs and by feature', async ({ alloy }, info) => {
  test.setTimeout(240_000);
  const results: Record<string, Awaited<ReturnType<typeof cost>>> = {};
  recordRun(alloy, info, 'Local looping synthetic tones at 440, 1000, 1700 and 3000 Hz', SECONDS);
  // Settings shows no meters, so this is the sound alone.
  const panel = await alloy.panel('Settings');
  results['idle, Settings open'] = await cost();
  const tabs = [await alloy.tone(440)];
  results['one ordinary media tab'] = await cost();
  for (const hz of [1000, 1700, 3000]) tabs.push(await alloy.tone(hz));
  results['no volume control'] = await cost();
  for (const [i, tab] of tabs.entries()) {
    await alloy.capture(tab);
    if (i !== 2) results[`${i + 1} managed`] = await cost();
  }
  await alloy.panel('Mixer');
  results['4 managed, Mixer open'] = await cost();
  await alloy.panel('Settings');
  const change = async (settings: Partial<Processing>) => {
    const ids = (await alloy.sessions()).map((s) => s.tabId);
    await panel.evaluate(
      async ({ all, c }) => {
        for (const tabId of all)
          await chrome.runtime.sendMessage({ to: 'worker', type: 'tab.sound', params: { tabId, change: c } });
      },
      { all: ids, c: settings },
    );
    // A cost measured without the feature would look very good.
    for (const s of await alloy.sessions()) expect(s.processing).toMatchObject(settings);
  };
  const level = async (volume: number) => {
    const ids = (await alloy.sessions()).map((s) => s.tabId);
    await panel.evaluate(
      async ({ all, volume }) => {
        for (const tabId of all)
          await chrome.runtime.sendMessage({ to: 'worker', type: 'tab.volume', params: { tabId, volume } });
      },
      { all: ids, volume },
    );
    expect((await alloy.sessions()).map((s) => s.volume)).toEqual(ids.map(() => volume));
  };
  await level(6);
  results['4 managed, 600%'] = await cost();
  await level(1);
  await change(VOICE_BOOST.sound);
  results['4 managed, Voice Boost'] = await cost();
  await change(NEUTRAL);
  results['4 managed, back to neutral'] = await cost();
  const bands = [3, 4, 3, 1, -1, -2, -3, -4];
  await change({ tone: { bass: 3, treble: -3, bands }, profile: null });
  results['4 managed, equalizer'] = await cost();
  await change({ compressor: { on: true, threshold: -30, ratio: 3 } });
  results['4 managed, equalizer and compression'] = await cost();
  await change({ normalize: true });
  results['4 managed, everything'] = await cost();
  await alloy.panel('Mixer');
  results['4 managed, everything, Mixer open'] = await cost();
  await panel
    .getByRole('button', { name: /^Sound / })
    .nth(1)
    .click();
  results['4 managed, everything, equalizer open'] = await cost();
  await alloy.panel('Settings');
  for (const tab of tabs) await tab.close();
  await expect.poll(() => alloy.contexts('OFFSCREEN_DOCUMENT')).toBe(0);
  results['after all of it'] = await cost();
  info.annotations.push({ type: 'cost', description: JSON.stringify(results) });
  expect(results['4 managed, everything'].alloy).toBeLessThan(60);
  expect(results['after all of it'].alloy).toBeLessThan(5);
});

test.describe('playback tools', () => {
  test.use({ allSites: true });

  test('a repeated part, a changed picture and the floating controls stay cheap', async ({ alloy }, info) => {
    test.setTimeout(120_000);
    const tab = await alloy.open('frames.html');
    const { target } = await player(alloy, tab);
    const panel = await alloy.panel('Settings');
    await panel.evaluate(() => {
      const seen = { writes: 0 };
      (globalThis as unknown as { seen: typeof seen }).seen = seen;
      chrome.storage.session.onChanged.addListener((c) => (seen.writes += c.state ? 1 : 0));
    });
    const writes = () =>
      panel.evaluate(() => (globalThis as unknown as { seen: { writes: number } }).seen.writes);
    /** Every web page of this profile. Only one of them plays anything. */
    const page = () =>
      readdirSync('/proc')
        .filter((n) => /^\d+$/.test(n))
        .reduce((sum, n) => {
          try {
            const line = readFileSync(`/proc/${n}/cmdline`, 'utf8');
            if (!line.includes('--type=renderer') || line.includes(KINDS.alloy)) return sum;
            const stat = readFileSync(`/proc/${n}/stat`, 'utf8').split(') ')[1]?.split(' ') ?? [];
            return sum + Number(stat[11]) + Number(stat[12]);
          } catch {
            return sum;
          }
        }, 0);
    const measure = async () => {
      await sleep(1000);
      const [w, t] = [await writes(), page()];
      await sleep(10_000);
      return {
        writes: (await writes()) - w,
        page: Number((((page() - t) / TICKS / 10) * 100).toFixed(1)),
      };
    };
    const results: Record<string, unknown> = {};
    recordRun(alloy, info, 'Local known-frame video, 160 by 90 pixels, six seconds', 10);
    await command(alloy, target, 'loop', 1);
    await play(tab);
    const overlay = (on: boolean) =>
      send(alloy, 'settings.update', { speedOverlay: { ...DEFAULT_SPEED_OVERLAY, on } });
    await overlay(false);
    results['whole video, six seconds, repeated by Chrome, no speed control'] = await measure();
    await overlay(true);
    results['with the speed control on the video'] = await measure();
    await send(alloy, 'media.range', { target, range: { start: 1, end: 1.6, on: true } });
    const repeat = await measure();
    results['a part of 0.6 seconds, repeated by Alloy'] = repeat;
    await send(alloy, 'media.look', {
      target,
      look: { brightness: 1.2, contrast: 1.1, saturation: 0.9, rotation: 90, mirror: false },
    });
    results['and a changed picture'] = await measure();
    await send(alloy, 'floating.open', { tabId: target.tabId });
    results['and floating controls'] = await measure();
    info.annotations.push({ type: 'cost', description: JSON.stringify(results) });
    // About sixteen turns happen in this time. The worker hears of a few, not of each.
    expect(repeat.writes).toBeLessThanOrEqual(4);
  });
});

test.describe('timed text and the queue', () => {
  test.use({ allSites: true, mayDownload: true });

  test('transcripts, captions and a waiting queue stay cheap', async ({ alloy }, info) => {
    test.setTimeout(240_000);
    recordRun(alloy, info, 'Local video of six seconds, repeated; synthetic cues of twelve words', SECONDS);
    const tab = await alloy.open('captions.html?tracks=en');
    const { target } = await player(alloy, tab);
    await command(alloy, target, 'loop', 1);
    await play(tab);
    const addLong = (count: number) =>
      tab.evaluate((n) => {
        const cues = Array.from({ length: n }, (_, i) => {
          const at = (ms: number) => new Date(ms).toISOString().slice(11, 23);
          return `${at(i * 2000)} --> ${at(i * 2000 + 1900)}\nwords that a person says in about two seconds, number ${i} of them`;
        });
        (globalThis as unknown as { add: (n: string, c: object) => void }).add('en', {
          src: URL.createObjectURL(new Blob([`WEBVTT\n\n${cues.join('\n\n')}\n`], { type: 'text/vtt' })),
          label: `Long ${n}`,
        });
      }, count);
    const panel = await alloy.panel('Settings');
    await panel.evaluate(() => {
      const seen = { writes: 0 };
      (globalThis as unknown as { seen: typeof seen }).seen = seen;
      chrome.storage.session.onChanged.addListener((c) => (seen.writes += c.state ? 1 : 0));
    });
    const writes = () =>
      panel.evaluate(() => (globalThis as unknown as { seen: { writes: number } }).seen.writes);
    const measure = async () => {
      const w = await writes();
      const { alloy: cpu, mb } = await cost();
      return { cpu, mb, writes: (await writes()) - w };
    };
    const results: Record<string, unknown> = {};
    results['playing, Settings open'] = await measure();
    await addLong(3000);
    await addLong(20_000);
    await alloy.panel('Subtitles');
    results['Subtitles open, no transcript'] = await measure();
    /** From the click until the browser has drawn the rows, on the page's own clock. */
    const open = (name: string, count: number) =>
      panel.evaluate(
        async ([wanted, rows]) => {
          const from = performance.now();
          document.querySelector<HTMLElement>(`button[aria-label="Open ${wanted}"]`)?.click();
          while (document.querySelectorAll('.segment').length !== rows)
            await new Promise((done) => setTimeout(done, 5));
          await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
          return Math.round(performance.now() - from);
        },
        [name, count] as const,
      );
    results['open 5 segments, ms'] = await open('English', 5);
    results['5 segments, following'] = await measure();
    results['open 3,000 segments, ms'] = await open('Long 3000', 3000);
    const long = await measure();
    results['3,000 segments, following'] = long;
    /** The slowest of five searches, each from the key press until its result is drawn. */
    const search = (text: string) =>
      panel.evaluate(async (query) => {
        const box = document.querySelector<HTMLInputElement>('.find input');
        const status = document.querySelector('.find [role=status]');
        const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        if (!box || !status || !native) throw new Error('No search box');
        const type = async (value: string, done: () => boolean) => {
          const from = performance.now();
          native.set?.call(box, value);
          box.dispatchEvent(new Event('input', { bubbles: true }));
          while (!done()) await new Promise((next) => setTimeout(next, 5));
          await new Promise((next) => requestAnimationFrame(() => setTimeout(next)));
          return performance.now() - from;
        };
        let slowest = 0;
        for (let i = 0; i < 5; i++) {
          slowest = Math.max(slowest, await type(query, () => status.textContent.startsWith('1 of ')));
          slowest = Math.max(slowest, await type('', () => status.textContent === ''));
        }
        return Math.round(slowest);
      }, text);
    results['search 3,000, one match, ms'] = await search('number 2999');
    results['search 3,000, in every segment, ms'] = await search('person says');
    results['back to 5 segments, ms'] = await open('English', 5);
    results['open 20,000 segments, ms'] = await open('Long 20000', 20_000);
    results['20,000 segments, following'] = await measure();
    results['search 20,000, one match, ms'] = await search('number 19999');
    results['search 20,000, in every segment, ms'] = await search('person says');
    results['back to 5 segments from 20,000, ms'] = await open('English', 5);
    await panel.getByRole('switch', { name: 'Show on the video' }).click();
    results['5 segments and captions on the video'] = await measure();
    await alloy.panel('Settings');
    results['captions on the video, Settings open'] = await measure();
    await send(alloy, 'text.hide', { target });
    // A queue: one file that takes three seconds and three that wait.
    for (const n of [1, 2, 3, 4]) await alloy.open(`files.html?src=/slow/clip.mp4&title=Queue${n}`);
    await alloy.panel('Downloads');
    results['Downloads open, no queue'] = await measure();
    await panel.getByRole('button', { name: /^Save all/ }).click();
    results['one file being read, three waiting'] = await measure();
    await expect.poll(() => Object.keys(alloy.files()).length, { timeout: 30_000 }).toBe(4);
    results['after the queue'] = await measure();
    info.annotations.push({ type: 'cost', description: JSON.stringify(results) });
    // Neither a search nor leaving may depend on how much is not on screen.
    expect(results['search 20,000, one match, ms']).toBeLessThan(3000);
    expect(results['back to 5 segments from 20,000, ms']).toBeLessThan(2000);
    // The present segment is marked in the view. Playing a long transcript never writes shared state.
    expect(long.writes).toBeLessThan(20);
    expect(long.cpu).toBeLessThan(40);
  });
});
