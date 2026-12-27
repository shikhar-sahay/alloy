// User preferences. Stored locally, versioned, and never trusted when read back.
import { isSpeeds } from './playback.ts';
import { DEFAULT_CAPTION_STYLE, isCaptionStyle } from './timedtext.ts';
import { DEFAULT_SPEED_OVERLAY, isSpeedOverlay } from './speed.ts';
import { FADES, isMasterSound, NEUTRAL_MASTER } from './sound.ts';
import { bool, isRecord, oneOf, partial, range, type Check, type Checked } from './validate.ts';

export const SETTINGS_VERSION = 2;
export const SETTINGS_KEY = 'settings';

const shape = {
  theme: oneOf(['dark', 'light', 'system']),
  /** Volume a tab starts at when the user turns on volume control. */
  startVolume: range(0, 1),
  /** Applies to every tab under volume control, on top of its own level. */
  masterVolume: range(0, 1),
  skipSeconds: oneOf([5, 10, 15, 30]),
  /** Speeds the user added to the list. */
  speeds: isSpeeds,
  /** Single keys control playback while an Alloy view has the keyboard. */
  playbackKeys: bool,
  /** How captions look that Alloy shows itself. */
  captions: isCaptionStyle,
  /** The speed control on videos, and the keys that work on pages. */
  speedOverlay: isSpeedOverlay,
  /** Show eligible artwork from the media's site. */
  loadArtwork: bool,
  /** Add the script that notices a site's own previous and next commands. */
  trackButtons: bool,
  /** Let the user pick the folder and name for every file. */
  askWhere: bool,
  /** Keep the list of saved files after Chrome closes. */
  keepDownloads: bool,
  /** Tone for the whole managed mix, after each tab's own. */
  masterSound: isMasterSound,
  /** How loud the other managed tabs stay while one has focus. */
  duckLevel: range(0, 1),
  /** Seconds that mute, focus and their release take. */
  fadeSeconds: oneOf(FADES),
};

export const isSettingsPatch = partial(shape);
export type SettingsPatch = Checked<typeof isSettingsPatch>;
export type Settings = Required<SettingsPatch>;

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  startVolume: 1,
  masterVolume: 1,
  skipSeconds: 10,
  speeds: [],
  playbackKeys: true,
  captions: DEFAULT_CAPTION_STYLE,
  speedOverlay: DEFAULT_SPEED_OVERLAY,
  loadArtwork: true,
  trackButtons: false,
  askWhere: false,
  keepDownloads: false,
  masterSound: NEUTRAL_MASTER,
  duckLevel: 0.2,
  fadeSeconds: 0.3,
};

type Stored = Record<string, unknown>;
/** migrations[n] turns a version n record into version n + 1. */
export type Migrations = Record<number, (stored: Stored) => Stored>;
const migrations: Migrations = {
  // V1 stored the old default alongside actual preferences. Preserve false when intent is ambiguous.
  1: (stored) => ({ ...stored, loadArtwork: bool(stored.loadArtwork) ? stored.loadArtwork : true }),
};

export function migrate(stored: Stored, steps: Migrations = migrations, to = SETTINGS_VERSION): Stored {
  let version = typeof stored.version === 'number' && Number.isInteger(stored.version) ? stored.version : to;
  let record = stored;
  for (; version < to; version++) {
    const step = steps[version];
    if (!step) break;
    record = step(record);
  }
  return { ...record, version: to };
}

/** Keeps every valid field and replaces only what is missing or damaged. */
export function parseSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return DEFAULT_SETTINGS;
  const stored = migrate(raw);
  const valid = Object.entries(shape as Record<string, Check<unknown>>).filter(([key, check]) =>
    check(stored[key]),
  );
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(valid.map(([key]) => [key, stored[key]])) };
}

export function serializeSettings(settings: Settings): Stored {
  return { version: SETTINGS_VERSION, ...settings };
}
