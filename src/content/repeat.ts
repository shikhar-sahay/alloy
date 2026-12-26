// Repeats the part between two marks. It runs next to the player it repeats: one timer aimed at the end of the
// range, corrected by the player's own events. Nothing here polls, and the service worker is not involved.
import { isUsableRange, type RepeatRange } from '../core/playback.ts';

type Marks = RepeatRange & { end: number };
const complete = (range: RepeatRange | null): range is Marks => range !== null && range.end !== null;

interface Repeat {
  range: RepeatRange;
  /** False after someone moved past the end on purpose. Playback then goes on until it is back in the range. */
  inside: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** A move back to the start that Alloy made and the player has not finished. */
  jumping: boolean;
  landedAt: number;
  /** Moves in a row that did not arrive. */
  misses: number;
  last: number;
}

/** The player's own signs that the time left until the end has changed. timeupdate also covers late timers. */
const EVENTS = [
  'play',
  'playing',
  'pause',
  'waiting',
  'seeking',
  'ratechange',
  'seeked',
  'timeupdate',
  'ended',
];
const LAST_CHANCE = 0.08;
const MAX_MISSES = 3;
const AFTERMATH = 300;
const MAX_WAIT = 60_000;

export class Repeater {
  private readonly active = new Map<HTMLMediaElement, Repeat>();
  private readonly changed: () => void;
  /** Called when a range ends without being asked to. */
  constructor(changed: () => void) {
    this.changed = changed;
  }

  get busy(): boolean {
    return this.active.size > 0;
  }

  get(el: HTMLMediaElement): RepeatRange | null {
    return this.active.get(el)?.range ?? null;
  }

  /** Whether the seeking going on right now is Alloy's own and therefore not news. */
  isJumping(el: HTMLMediaElement): boolean {
    const repeat = this.active.get(el);
    // The player says that it plays again only after it said that it arrived.
    // Someone who leaves the range in that moment is news all the same.
    return (
      repeat !== undefined &&
      repeat.inside &&
      (repeat.jumping || performance.now() - repeat.landedAt < AFTERMATH)
    );
  }

  /** Returns false, and changes nothing, for marks that cannot be repeated in this media. */
  set(
    el: HTMLMediaElement,
    range: RepeatRange,
    seekable: readonly { start: number; end: number }[],
  ): boolean {
    if (
      range.end === null
        ? range.on || !(range.start >= 0)
        : !isUsableRange({ ...range, end: range.end }, seekable)
    )
      return false;
    this.clear(el);
    const repeat: Repeat = {
      range,
      inside: true,
      timer: undefined,
      jumping: false,
      landedAt: -Infinity,
      misses: 0,
      last: el.currentTime,
    };
    this.active.set(el, repeat);
    if (!range.on || !complete(range)) return true;
    for (const type of EVENTS) el.addEventListener(type, this.onEvent);
    // Turning it on while the player is somewhere else means: play this part.
    if (el.currentTime < range.start - LAST_CHANCE || el.currentTime >= range.end) this.jump(el, repeat);
    else this.aim(el, repeat);
    return true;
  }

  clear(el: HTMLMediaElement): void {
    const repeat = this.active.get(el);
    if (!repeat) return;
    clearTimeout(repeat.timer);
    for (const type of EVENTS) el.removeEventListener(type, this.onEvent);
    this.active.delete(el);
  }

  /** Lets go of players that left the page or now hold something else. */
  sweep(keep: (el: HTMLMediaElement) => boolean): void {
    for (const el of [...this.active.keys()]) if (!keep(el)) this.clear(el);
  }

  clearAll(): void {
    this.sweep(() => false);
  }

  private readonly onEvent = (event: Event): void => {
    const el = event.currentTarget;
    if (!(el instanceof HTMLMediaElement)) return;
    const repeat = this.active.get(el);
    if (!repeat || !complete(repeat.range)) return;
    if (repeat.jumping) {
      if (event.type === 'seeked') this.landed(el, repeat);
      return;
    }
    // Moving past the end is a wish to leave the range. Moving anywhere before it is not. This has to be known
    // before the move is done, because the player reports the new time before it reports the end of the move.
    if (event.type === 'seeking') repeat.inside = el.currentTime < repeat.range.end;
    this.check(el, repeat);
  };

  private check(el: HTMLMediaElement, repeat: Repeat): void {
    const { range } = repeat;
    if (!complete(range) || repeat.jumping || el.seeking) return;
    const now = el.currentTime;
    // At high speed, media that also repeats as a whole can start over before the end mark is noticed.
    const wrapped =
      el.loop && now < range.start && repeat.last > Math.max(range.start, el.duration - el.playbackRate);
    repeat.last = now;
    if (!repeat.inside) {
      if (now >= range.end) return;
      repeat.inside = true;
    }
    if (now >= this.limit(el, range) || el.ended || wrapped) this.jump(el, repeat);
    else this.aim(el, repeat);
  }

  /** The end mark, or just before the end of the media, where a player would stop by itself. */
  private limit(el: HTMLMediaElement, range: Marks): number {
    return Math.min(range.end, el.duration - LAST_CHANCE);
  }

  private aim(el: HTMLMediaElement, repeat: Repeat): void {
    clearTimeout(repeat.timer);
    repeat.timer = undefined;
    if (el.paused || el.seeking || !complete(repeat.range) || !(el.playbackRate > 0)) return;
    const left = ((this.limit(el, repeat.range) - el.currentTime) / el.playbackRate) * 1000;
    repeat.timer = setTimeout(() => this.check(el, repeat), Math.min(MAX_WAIT, Math.max(4, left)));
  }

  private jump(el: HTMLMediaElement, repeat: Repeat): void {
    clearTimeout(repeat.timer);
    const resume = el.ended;
    repeat.jumping = true;
    repeat.inside = true;
    el.currentTime = repeat.range.start;
    if (resume) void el.play().catch(() => undefined);
    // A player that refuses may never say so.
    repeat.timer = setTimeout(() => this.landed(el, repeat), 1500);
  }

  private landed(el: HTMLMediaElement, repeat: Repeat): void {
    if (this.active.get(el) !== repeat || !complete(repeat.range)) return;
    clearTimeout(repeat.timer);
    repeat.jumping = false;
    repeat.landedAt = performance.now();
    repeat.last = el.currentTime;
    if (el.currentTime < repeat.range.end) {
      repeat.misses = 0;
      this.aim(el, repeat);
      return;
    }
    if (++repeat.misses < MAX_MISSES) {
      this.jump(el, repeat);
      return;
    }
    // The site keeps moving it away. Stop trying, keep the marks, and say so.
    const { range } = repeat;
    this.clear(el);
    this.active.set(el, { ...repeat, range: { ...range, on: false }, timer: undefined });
    this.changed();
  }
}
