// The speed control Alloy shows on a video, and the keys that work on the page. Pure, so the page agent, the
// settings and the tests agree.
import { PLAYBACK_RATE } from './limits.ts';
import { roundRate } from './playback.ts';
import { bool, isRecord, object, oneOf, range, type Check, type Checked } from './validate.ts';

export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type Corner = (typeof CORNERS)[number];
export const SPEED_STEPS = [0.05, 0.1, 0.25, 0.5] as const;
export const SPEED_ACTIONS = ['slower', 'faster', 'reset', 'toggle'] as const;
export type SpeedAction = (typeof SPEED_ACTIONS)[number];
export type SpeedKeys = Record<SpeedAction, string | null>;

/** One key that types one character, without a modifier. Space and the like belong to the page. */
export const isKeyName = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-z0-9,.;'[\]\\/=-]$/.test(v);

/** Every action has a key of its own or none. */
const isSpeedKeys: Check<SpeedKeys> = (v): v is SpeedKeys => {
  if (!isRecord(v) || Object.keys(v).length !== SPEED_ACTIONS.length) return false;
  const keys = SPEED_ACTIONS.map((a) => v[a]);
  const used = keys.filter((k) => k !== null);
  return used.every(isKeyName) && new Set(used).size === used.length && keys.every((k) => k !== undefined);
};

export const isSpeedOverlay = object({
  on: bool,
  corner: oneOf(CORNERS),
  /** Goes away while the pointer rests, instead of staying dim. */
  hides: bool,
  /** While nobody uses it. */
  opacity: range(0.2, 1),
  /** For the buttons and the keys. */
  step: oneOf(SPEED_STEPS),
  /** Whether single keys work on pages at all. */
  keysOn: bool,
  keys: isSpeedKeys,
});
export type SpeedOverlay = Checked<typeof isSpeedOverlay>;

export const DEFAULT_SPEED_OVERLAY: SpeedOverlay = {
  on: true,
  corner: 'top-left',
  hides: false,
  opacity: 0.6,
  step: 0.1,
  keysOn: true,
  keys: { slower: 's', faster: 'd', reset: 'r', toggle: 'v' },
};

/** The speeds on the panel. */
export const QUICK_SPEEDS = [0.5, 1, 1.25, 1.5, 2, 3] as const;

export const formatSpeed = (rate: number) => `${rate.toFixed(2)}×`;

/** The speed one step away, kept inside what Alloy offers. */
export const stepRate = (rate: number, by: number) =>
  Math.min(PLAYBACK_RATE.max, Math.max(PLAYBACK_RATE.min, roundRate(rate + by)));

/** A speed as someone types it, or null. */
export function readSpeed(typed: string): number | null {
  const value = Number(typed.trim().replace(',', '.').replace(/[x×]$/i, '') || Number.NaN);
  return Number.isFinite(value) && value >= PLAYBACK_RATE.min && value <= PLAYBACK_RATE.max
    ? roundRate(value)
    : null;
}

/** The character on the key, also where the layout types other letters than Latin ones. */
export function keyName({ key, code }: { key: string; code: string }): string {
  if (/^[\x21-\x7e]$/.test(key)) return key.toLowerCase();
  return /^(?:Key|Digit)([A-Z0-9])$/.exec(code)?.[1]?.toLowerCase() ?? '';
}

export const actionFor = (overlay: SpeedOverlay, name: string): SpeedAction | undefined =>
  overlay.keysOn && name !== '' ? SPEED_ACTIONS.find((a) => overlay.keys[a] === name) : undefined;
