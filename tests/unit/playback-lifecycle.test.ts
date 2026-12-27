import { afterEach, expect, test, vi } from 'vitest';
import { FrameStepper } from '../../src/content/frames.ts';
import { Repeater } from '../../src/content/repeat.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function video(frames: readonly (number | null)[]) {
  let time = 1;
  const seen = [...frames];
  let requested: VideoFrameRequestCallback | undefined;
  return Object.assign(new EventTarget(), {
    duration: 5,
    pause: vi.fn(),
    requestVideoFrameCallback: (callback: VideoFrameRequestCallback) => {
      requested = callback;
      return 1;
    },
    cancelVideoFrameCallback: vi.fn(),
    position: {
      get time() {
        return time;
      },
      set time(value: number) {
        time = value;
        const frame = seen.shift();
        if (typeof frame === 'number') {
          const callback = requested;
          queueMicrotask(() => callback?.(0, { mediaTime: frame } as VideoFrameCallbackMetadata));
        }
      },
    },
  });
}

test('an intermediate adjacent frame cannot prove the final exact result', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const mock = video([1, 1.04, 1, null]);
  Object.defineProperty(mock, 'currentTime', {
    get: () => mock.position.time,
    set: (value: number) => {
      mock.position.time = value;
    },
  });
  const step = new FrameStepper().step(mock as unknown as HTMLVideoElement, 1, () => true);
  await vi.runAllTimersAsync();
  await expect(step).resolves.toBe('failed');
});

test('superseding a frame step cancels its pending callback and timer', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const mock = video([null, null]);
  Object.defineProperty(mock, 'currentTime', {
    get: () => mock.position.time,
    set: (value: number) => {
      mock.position.time = value;
    },
  });
  const el = mock as unknown as HTMLVideoElement;
  const stepper = new FrameStepper();
  const old = stepper.step(el, 1, () => true);
  const next = stepper.step(el, 1, () => true);
  await expect(old).resolves.toBe('cancelled');
  stepper.cancel(el);
  await expect(next).resolves.toBe('cancelled');
  expect(mock.cancelVideoFrameCallback).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

class Media extends EventTarget {
  currentTime = 1.999;
  duration = 5;
  paused = false;
  seeking = false;
  ended = false;
  loop = false;
  playbackRate = 1;
  seekable = { length: 1, start: () => 0, end: () => this.duration };
}
const bounds = [{ start: 0, end: 5 }];

test('a repeat stops scheduling at a stalled clock and releases every timer on cancellation', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('HTMLMediaElement', Media);
  const media = new Media();
  const el = media as unknown as HTMLMediaElement;
  const repeats = new Repeater(vi.fn());
  expect(repeats.set(el, { start: 1, end: 2, on: true }, bounds)).toBe(true);
  await vi.advanceTimersByTimeAsync(20);
  expect(vi.getTimerCount()).toBe(0);
  media.currentTime = 2;
  media.dispatchEvent(new Event('timeupdate'));
  expect(media.currentTime).toBe(1);
  expect(vi.getTimerCount()).toBe(1);
  repeats.clear(el);
  expect(vi.getTimerCount()).toBe(0);
  media.dispatchEvent(new Event('seeked'));
  expect(vi.getTimerCount()).toBe(0);
});

test('a position that moves late after a change of speed is waited for, and only for a moment', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('HTMLMediaElement', Media);
  const media = new Media();
  const repeats = new Repeater(vi.fn());
  repeats.set(media as unknown as HTMLMediaElement, { start: 1, end: 2, on: true }, bounds);
  // Seen in Chrome 159: “playing” comes about 25 ms before the position moves, and timeupdate much later.
  media.dispatchEvent(new Event('playing'));
  await vi.advanceTimersByTimeAsync(30);
  media.currentTime = 2.01;
  await vi.advanceTimersByTimeAsync(5);
  expect(media.currentTime).toBe(1);
  media.dispatchEvent(new Event('seeked'));
  media.currentTime = 1.999;
  media.dispatchEvent(new Event('playing'));
  await vi.advanceTimersByTimeAsync(500);
  expect(vi.getTimerCount()).toBe(0);
});

test('a clamped seek before A cannot count as a successful landing', () => {
  vi.useFakeTimers();
  vi.stubGlobal('HTMLMediaElement', Media);
  const media = new Media();
  media.currentTime = 3;
  const el = media as unknown as HTMLMediaElement;
  const changed = vi.fn();
  const repeats = new Repeater(changed);
  repeats.set(el, { start: 1, end: 2, on: true }, bounds);
  for (let attempt = 0; attempt < 3; attempt++) {
    media.currentTime = 0.5;
    media.dispatchEvent(new Event('seeked'));
  }
  expect(repeats.get(el)?.on).toBe(false);
  expect(changed).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
