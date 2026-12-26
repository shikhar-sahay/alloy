// Moves a paused video by one frame. Chrome has no command for that, but after every seek it tells which frame
// it put on the screen, with that frame's own time. So a step can be proven: the frame just before the one
// reached has to be the one the step began with.
import { SEEK_TOLERANCE } from '../core/model.ts';

export type StepResult = 'exact' | 'approximate' | 'unsupported' | 'cancelled' | 'failed' | null;

/** Longest wait for Chrome to say which frame it shows. It says nothing while the tab is hidden. */
const SHOW_WAIT = 600;
/** Less than the time between any two frames, more than the rounding of a timestamp. */
const BEFORE = 0.001;
const NUDGE = 0.0001;
/** How far to look for the next frame, from 120 frames a second to a picture that stands for two seconds. */
const REACH = [1 / 120, 1 / 60, 1 / 30, 1 / 15, 1 / 8, 1 / 4, 1 / 2, 1, 2];
const MAX_CHECKS = 24;
/** Used only when Chrome does not say what it shows. */
const USUAL_FRAME = 1 / 25;

export class FrameStepper {
  /** The frame Chrome last announced, and the position it belongs to. */
  private readonly shown = new WeakMap<HTMLVideoElement, { at: number; frame: number }>();
  /** The spacing last proven for a video, tried first. */
  private readonly spacing = new WeakMap<HTMLVideoElement, number>();

  private readonly pending = new WeakMap<HTMLVideoElement, AbortController>();

  cancel(el: HTMLVideoElement): void {
    this.pending.get(el)?.abort();
    this.shown.delete(el);
    this.spacing.delete(el);
  }

  async step(el: HTMLVideoElement, direction: 1 | -1, still: () => boolean): Promise<StepResult> {
    this.pending.get(el)?.abort();
    if (
      typeof (el.requestVideoFrameCallback as unknown) !== 'function' ||
      typeof (el.cancelVideoFrameCallback as unknown) !== 'function'
    )
      return 'unsupported';
    const operation = new AbortController();
    this.pending.set(el, operation);
    const resume = () => operation.abort();
    el.addEventListener('play', resume, { once: true });
    try {
      el.pause();
      const valid = () => !operation.signal.aborted && still();
      const result = await this.find(el, direction, valid, operation.signal);
      return valid() ? result : 'cancelled';
    } finally {
      el.removeEventListener('play', resume);
      if (this.pending.get(el) === operation) this.pending.delete(el);
    }
  }

  private async find(
    el: HTMLVideoElement,
    direction: 1 | -1,
    valid: () => boolean,
    signal: AbortSignal,
  ): Promise<StepResult> {
    const present = (time: number) => this.present(el, time, signal);
    const from = await present(el.currentTime);
    if (!valid()) return 'cancelled';
    if (from === null) return this.guess(el, direction, signal);
    if (direction < 0) {
      if (from < BEFORE) return null;
      const reached = await present(from - BEFORE);
      if (!valid()) return 'cancelled';
      return reached === null ? this.guess(el, direction, signal) : reached < from ? 'exact' : null;
    }
    const known = this.spacing.get(el);
    let checks = 0;
    for (const reach of known === undefined ? REACH : [known + BEFORE, ...REACH]) {
      const wanted = Math.min(from + reach, el.duration);
      let reached = await present(wanted);
      if (!valid()) return 'cancelled';
      if (reached === null) return 'failed';
      if (reached <= from) {
        if (wanted >= el.duration) break;
        continue;
      }
      while (checks++ < MAX_CHECKS) {
        const before = await present(reached - BEFORE);
        if (!valid()) return 'cancelled';
        if (before === null) return 'failed';
        if (before === from) {
          const final = await present(reached + BEFORE / 2);
          if (!valid()) return 'cancelled';
          if (final !== reached) return 'failed';
          this.spacing.set(el, reached - from);
          return 'exact';
        }
        if (before < from || before >= reached) return 'failed';
        reached = before;
      }
      return 'failed';
    }
    await present(from + BEFORE / 2);
    return null;
  }

  private async guess(el: HTMLVideoElement, direction: 1 | -1, signal: AbortSignal): Promise<StepResult> {
    const wanted = el.currentTime + direction * (this.spacing.get(el) ?? USUAL_FRAME);
    const ranges = el.seekable;
    if (
      !Array.from({ length: ranges.length }, (_, i) => i).some(
        (i) => wanted >= ranges.start(i) && wanted <= ranges.end(i),
      )
    )
      return null;

    let finish: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const timer = setTimeout(finish, SHOW_WAIT);
    el.addEventListener('seeked', finish, { once: true });
    signal.addEventListener('abort', finish, { once: true });
    try {
      if (signal.aborted) return 'cancelled';
      el.currentTime = wanted;
      if (el.seeking) await settled;
      return !el.seeking && Math.abs(el.currentTime - wanted) <= SEEK_TOLERANCE ? 'approximate' : 'failed';
    } finally {
      clearTimeout(timer);
      el.removeEventListener('seeked', finish);
      signal.removeEventListener('abort', finish);
    }
  }

  /** Seeks, and answers with the time of the frame Chrome then puts on the screen. */
  private async present(el: HTMLVideoElement, wanted: number, signal: AbortSignal): Promise<number | null> {
    if (signal.aborted) return null;
    const last = this.shown.get(el);
    if (el.currentTime === wanted && last?.at === wanted) return last.frame;
    // A seek to where the player already is does nothing, and then no frame is announced.
    const time = el.currentTime === wanted ? wanted + NUDGE : wanted;
    const frame = await new Promise<number | null>((resolve) => {
      const finish = (value: number | null) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        el.cancelVideoFrameCallback(id);
        resolve(value);
      };
      const cancel = () => finish(null);
      const timer = setTimeout(() => finish(null), SHOW_WAIT);
      const id = el.requestVideoFrameCallback((_, { mediaTime }) => finish(mediaTime));
      signal.addEventListener('abort', cancel, { once: true });
      el.currentTime = time;
    });
    if (this.pending.get(el)?.signal !== signal) return null;
    if (frame === null) this.shown.delete(el);
    else this.shown.set(el, { at: el.currentTime, frame });
    return frame;
  }
}
