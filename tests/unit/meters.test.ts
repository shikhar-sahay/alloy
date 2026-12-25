// Who is looking at the meters, and what that makes the audio page do.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MIX, WATCH_TIMEOUT } from '../../src/core/meters.ts';
import { MeterFeed } from '../../src/offscreen/meters.ts';

/** The audio page's end of the channel. */
let hear: (data: unknown) => void;
const watched: [number | null, boolean][] = [];
const last = () => watched.at(-1);

beforeEach(() => {
  vi.useFakeTimers();
  watched.length = 0;
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      set onmessage(listener: (event: { data: unknown }) => void) {
        hear = (data) => listener({ data });
      }
    },
  );
  new MeterFeed((spectrum, watching) => watched.push([spectrum, watching]));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const watch = (view: string, spectrum: number | null = null, watching = true) =>
  hear({ type: 'watch', view, watching, spectrum });

test('measuring starts with the first view and ends the moment the last one leaves', () => {
  watch('a');
  watch('b');
  expect(last()).toEqual([null, true]);
  watch('a', null, false);
  expect(last()).toEqual([null, true]);
  watch('b', null, false);
  expect(last()).toEqual([null, false]);
  watch('a');
  expect(last()).toEqual([null, true]);
});

test('a view that vanishes without a word is forgotten, and does not take the others along', () => {
  watch('gone', 5);
  for (let t = 0; t < 4000; t += 1000) {
    watch('here');
    vi.advanceTimersByTime(1000);
  }
  expect(last()).toEqual([null, true]);
  vi.advanceTimersByTime(WATCH_TIMEOUT);
  expect(last()).toEqual([null, false]);
});

test('one set of frequencies is analysed, for the view that asked last, and it stays there', () => {
  watch('a', 7);
  watch('b', MIX);
  for (let i = 0; i < 3; i++) {
    watch('a', 7);
    watch('b', MIX);
  }
  // Repeating a wish does not move the analyser back and forth.
  expect(watched.slice(1).every(([of]) => of === MIX)).toBe(true);
  watch('c');
  expect(last()).toEqual([MIX, true]);
  watch('b', null);
  expect(last()).toEqual([7, true]);
  watch('a', null, false);
  expect(last()).toEqual([null, true]);
});

test('anything else on the channel is ignored', () => {
  for (const data of [
    null,
    'watch',
    { type: 'watch' },
    { type: 'levels' },
    { type: 'watch', view: 'a', watching: true, spectrum: 'x' },
  ])
    hear(data);
  expect(watched).toEqual([]);
});
