// User preferences. Stored locally, versioned, and never trusted when read back.
import { bool, isRecord, oneOf, partial, range, type Check, type Checked } from './validate.ts';

export const SETTINGS_VERSION = 1;
export const SETTINGS_KEY = 'settings';

const shape = {
  theme: oneOf(['dark', 'light', 'system']),
  /** Volume a tab starts at when the user turns on volume control. */
  startVolume: range(0, 1),
  /** Applies to every tab under volume control, on top of its own level. */
  masterVolume: range(0, 1),
  skipSeconds: oneOf([5, 10, 15, 30]),
  /** Off by default: artwork is loaded from the site that supplied it. */
  loadArtwork: bool,
};

export const isSettingsPatch = partial(shape);
export type SettingsPatch = Checked<typeof isSettingsPatch>;
export type Settings = Required<SettingsPatch>;

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  startVolume: 1,
  masterVolume: 1,
  skipSeconds: 10,
  loadArtwork: false,
};

type Stored = Record<string, unknown>;
/** migrations[n] turns a version n record into version n + 1. */
export type Migrations = Record<number, (stored: Stored) => Stored>;
const migrations: Migrations = {};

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
