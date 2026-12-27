import { SEEK_TOLERANCE } from '../core/model.ts';

const SEEK_CONFIRM_MS = 1500;
/** Cold range requests in a real WebM player took 3.1-4.3 s from seeking to seeked. */
export const EXACT_SEEK_CONFIRM_MS = 5000;

interface SeekableMedia extends EventTarget {
  currentTime: number;
  readonly seeking: boolean;
}

/** Confirm that the player has finished seeking and reached the requested position. */
export async function observeSeek(
  el: SeekableMedia,
  target: number,
  confirmMs = SEEK_CONFIRM_MS,
): Promise<boolean> {
  const settled = () => !el.seeking && Math.abs(el.currentTime - target) <= SEEK_TOLERANCE;
  if (!el.seeking && Math.abs(el.currentTime - target) < 0.001) return true;
  let finish: (interrupted: boolean) => void = () => undefined;
  const event = new Promise<boolean>((resolve) => (finish = resolve));
  const completed = () => finish(false);
  const interrupted = () => finish(true);
  const timer = setTimeout(completed, confirmMs);
  el.addEventListener('seeked', completed, { once: true });
  el.addEventListener('emptied', interrupted, { once: true });
  try {
    el.currentTime = target;
    if (el.seeking && (await event)) return false;
    return settled();
  } finally {
    clearTimeout(timer);
    el.removeEventListener('seeked', completed);
    el.removeEventListener('emptied', interrupted);
  }
}
