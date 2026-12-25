// What volume control costs, read from the processes themselves. Measurements, not targets: the limits only
// catch a serious regression, because the numbers depend on the machine. docs/findings/ALLOY-M4.md keeps them.
import { readdirSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Processing } from '../../src/core/sound.ts';
import { expect, test } from './support/alloy.ts';

const SECONDS = 6;
/** Linux counts processor time in hundredths of a second. */
const TICKS = 100;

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
  const tabs = [];
  for (const hz of [440, 1000, 1700, 3000]) tabs.push(await alloy.tone(hz));
  // Settings shows no meters, so this is the sound alone.
  const panel = await alloy.panel('Settings');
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
