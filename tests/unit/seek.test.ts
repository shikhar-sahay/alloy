import { afterEach, expect, test, vi } from 'vitest';
import { EXACT_SEEK_CONFIRM_MS, observeSeek } from '../../src/content/seek.ts';

class DelayedMedia extends EventTarget {
  seeking = false;
  private position = 0;

  get currentTime(): number {
    return this.position;
  }

  set currentTime(position: number) {
    this.position = position;
    this.seeking = true;
  }

  land(position = this.position): void {
    this.position = position;
    this.seeking = false;
    this.dispatchEvent(new Event('seeked'));
  }
}

afterEach(() => {
  vi.useRealTimers();
});

test('exact navigation waits for the browser to settle a slow seek', async () => {
  vi.useFakeTimers();
  const media = new DelayedMedia();
  const settled = vi.fn();
  const result = observeSeek(media, 45, EXACT_SEEK_CONFIRM_MS);
  void result.then(settled);
  await vi.advanceTimersByTimeAsync(4300);
  expect(media.currentTime).toBe(45);
  expect(settled).not.toHaveBeenCalled();
  media.land();
  await expect(result).resolves.toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

test('a pending seek fails within the deadline even if the assigned time looks correct', async () => {
  vi.useFakeTimers();
  const media = new DelayedMedia();
  const result = observeSeek(media, 45, EXACT_SEEK_CONFIRM_MS);
  await vi.advanceTimersByTimeAsync(EXACT_SEEK_CONFIRM_MS);
  await expect(result).resolves.toBe(false);
  media.land();
  expect(vi.getTimerCount()).toBe(0);
});

test('source unload stops seek observation and an off-target landing fails', async () => {
  vi.useFakeTimers();
  const media = new DelayedMedia();
  const unloading = observeSeek(media, 45, EXACT_SEEK_CONFIRM_MS);
  media.dispatchEvent(new Event('emptied'));
  await expect(unloading).resolves.toBe(false);
  const offTarget = observeSeek(media, 45, EXACT_SEEK_CONFIRM_MS);
  media.land(40);
  await expect(offTarget).resolves.toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
