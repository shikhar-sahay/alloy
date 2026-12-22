import type { TestInfo } from '@playwright/test';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test, type Alloy } from './support/alloy.ts';
import { level } from './support/speaker.ts';

// Measurements, not targets. The limits only catch a serious regression: M2's objectives are under 50 ms of
// delay and under 100 ms of silence at the start, and docs/STATUS.md records how far away they are.
const report = (info: TestInfo, type: string, value: unknown) =>
  info.annotations.push({ type, description: JSON.stringify(value) });

/** Total time the tone is missing while something happens, in steps of 10 ms. */
async function silenceDuring(alloy: Alloy, hz: number, action: () => Promise<unknown>): Promise<number> {
  const from = Date.now();
  await sleep(400);
  await action();
  await sleep(900);
  const pcm = alloy.speaker.since(from);
  let silent = 0;
  for (let i = 0; i + 480 <= pcm.length; i += 480)
    if (level(pcm.subarray(i, i + 480), hz) < -50) silent += 10;
  return silent;
}

/** Median time in ms between the bursts of two tabs. */
async function offset(alloy: Alloy): Promise<number> {
  await sleep(2000);
  const from = Date.now();
  await sleep(12_000);
  const pcm = alloy.speaker.since(from);
  const onsets = (hz: number) => {
    const out: number[] = [];
    let on = false;
    for (let i = 0; i + 480 < pcm.length; i += 48) {
      const db = level(pcm.subarray(i, i + 480), hz);
      if (!on && db > -26) out.push(i / 48);
      if (db > -26) on = true;
      if (db < -45) on = false;
    }
    return out;
  };
  const other = onsets(3000);
  const gaps = onsets(2000).flatMap((a) => other.filter((b) => Math.abs(b - a) < 400).map((b) => b - a));
  return gaps.sort((a, b) => a - b)[gaps.length >> 1] ?? Number.NaN;
}

test('silence when volume control starts and stops', async ({ alloy }, info) => {
  const tab = await alloy.tone(440);
  await alloy.capture(tab);
  const panel = await alloy.panel('Mixer');
  const starts: number[] = [];
  const stops: number[] = [];
  for (let i = 0; i < 5; i++) {
    stops.push(
      await silenceDuring(alloy, 440, () =>
        panel.getByRole('button', { name: /^Stop volume control/ }).click(),
      ),
    );
    starts.push(
      await silenceDuring(alloy, 440, () => panel.getByRole('button', { name: 'Control volume' }).click()),
    );
  }
  report(info, 'start silence ms', starts);
  report(info, 'stop silence ms', stops);
  expect(Math.max(...starts, ...stops)).toBeLessThan(500);
});

test('delay added by volume control', async ({ alloy }, info) => {
  const still = await alloy.open('burst.html?hz=2000');
  await still.getByRole('button').click();
  const captured = await alloy.open('burst.html?hz=3000');
  await captured.getByRole('button').click();
  const before = await offset(alloy);
  await alloy.capture(captured);
  const during = await offset(alloy);
  report(info, 'added delay ms', { before, during, added: during - before });
  expect(during - before).toBeGreaterThan(0);
  expect(during - before).toBeLessThan(250);
});
