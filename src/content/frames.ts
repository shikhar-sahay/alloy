// Moves a paused video by one frame. Chrome has no command for that, but after every seek it tells which frame
// it put on the screen, with that frame's own time. So a step can be proven: the frame just before the one
// reached has to be the one the step began with.
import { SEEK_TOLERANCE } from '../core/model.ts';

export type StepResult = 'exact' | 'approximate' | null;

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

  /** Null if there is no further frame. The video may not be replaced or resumed meanwhile. */
  async step(el: HTMLVideoElement, direction: 1 | -1, still: () => boolean): Promise<StepResult> {
    el.pause();
    const from = await this.present(el, el.currentTime);
    if (from === null) return this.guess(el, direction);
    if (direction < 0) {
      if (from < BEFORE) return null;
      // Whatever is shown just before this frame begins is the previous one, at any frame rate.
      const reached = await this.present(el, from - BEFORE);
      return reached === null ? this.guess(el, direction) : reached < from ? 'exact' : null;
    }
    const known = this.spacing.get(el);
    let checks = 0;
    for (const reach of known === undefined ? REACH : [known + BEFORE, ...REACH]) {
      const wanted = Math.min(from + reach, el.duration);
      let reached = await this.present(el, wanted);
      if (reached === null || !still()) return null;
      if (reached <= from) {
        if (wanted >= el.duration) break;
        continue;
      }
      // Walk back until the frame before the one reached is the one this began with.
      while (checks++ < MAX_CHECKS) {
        const before = await this.present(el, reached - BEFORE);
        if (before === null || !still()) return null;
        if (before <= from) {
          this.spacing.set(el, reached - from);
          await this.present(el, reached + BEFORE / 2);
          return 'exact';
        }
        reached = before;
      }
      return 'approximate';
    }
    // Nothing further. Go back to the frame that was showing.
    await this.present(el, from + BEFORE / 2);
    return null;
  }

  private guess(el: HTMLVideoElement, direction: 1 | -1): StepResult {
    const wanted = el.currentTime + direction * (this.spacing.get(el) ?? USUAL_FRAME);
    if (wanted < 0 || wanted > el.duration) return null;
    el.currentTime = wanted;
    return Math.abs(el.currentTime - wanted) <= SEEK_TOLERANCE ? 'approximate' : null;
  }

  /** Seeks, and answers with the time of the frame Chrome then puts on the screen. */
  private async present(el: HTMLVideoElement, wanted: number): Promise<number | null> {
    const last = this.shown.get(el);
    if (el.currentTime === wanted && last?.at === wanted) return last.frame;
    // A seek to where the player already is does nothing, and then no frame is announced.
    const time = el.currentTime === wanted ? wanted + NUDGE : wanted;
    const frame = await new Promise<number | null>((resolve) => {
      const finish = (value: number | null) => {
        clearTimeout(timer);
        el.cancelVideoFrameCallback(id);
        resolve(value);
      };
      const timer = setTimeout(() => finish(null), SHOW_WAIT);
      const id = el.requestVideoFrameCallback((_, { mediaTime }) => finish(mediaTime));
      el.currentTime = time;
    });
    if (frame === null) this.shown.delete(el);
    else this.shown.set(el, { at: el.currentTime, frame });
    return frame;
  }
}
