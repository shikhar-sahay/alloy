// What Alloy can do to sound, as data. Pure, so the worker, the audio page, the views and the tests agree.
import {
  bool,
  isRecord,
  list,
  nullable,
  object,
  oneOf,
  partial,
  range,
  text,
  type Checked,
} from './validate.ts';

/** Centres of the equalizer bands in Hz, one octave apart. The shelves below cover both ends. */
export const BANDS = [63, 125, 250, 500, 1000, 2000, 4000, 8000] as const;
export const BAND_Q = 1.41;
export const BASS_HZ = 120;
export const TREBLE_HZ = 6000;
export const MAX_DB = 12;

const db = range(-MAX_DB, MAX_DB);

/** One tone curve. Bass and treble are shelves in series with the bands, and add to them. */
export const isTone = object({
  bass: db,
  treble: db,
  bands: (v: unknown): v is number[] => list(db, BANDS.length)(v) && v.length === BANDS.length,
});
export type Tone = Checked<typeof isTone>;

export const FLAT: Tone = { bass: 0, treble: 0, bands: BANDS.map(() => 0) };
export const isFlat = (t: Tone) => t.bass === 0 && t.treble === 0 && t.bands.every((b) => b === 0);
export const sameTone = (a: Tone, b: Tone) =>
  a.bass === b.bass && a.treble === b.treble && a.bands.every((x, i) => x === b.bands[i]);

export const COMPRESSOR = {
  threshold: { min: -50, max: -10 },
  ratio: { min: 1.5, max: 10 },
  knee: 6,
  attack: 0.005,
  release: 0.2,
} as const;
export const isCompressor = object({
  on: bool,
  threshold: range(COMPRESSOR.threshold.min, COMPRESSOR.threshold.max),
  ratio: range(COMPRESSOR.ratio.min, COMPRESSOR.ratio.max),
});
export type CompressorSettings = Checked<typeof isCompressor>;

const processing = {
  tone: isTone,
  /** The profile last chosen, so a later change can be saved back to it. Null for the user's own curve. */
  profile: nullable(text(40)),
  compressor: isCompressor,
  /** Turn a loud source down to the common level. */
  normalize: bool,
  /** What a preset gives back in dB after its tone and compression took loudness away. Bounded like the boost. */
  lift: range(0, 18),
  /** -1 is left only, 1 is right only. */
  balance: range(-1, 1),
  mono: bool,
  /** Hear the source without any of the above. Volume, mute, focus and protection stay. */
  bypass: bool,
};
export const isProcessing = object(processing);
export const isProcessingPatch = partial(processing);
export type Processing = Checked<typeof isProcessing>;

export const NEUTRAL: Processing = {
  tone: FLAT,
  profile: 'flat',
  compressor: { on: false, threshold: -30, ratio: 3 },
  normalize: false,
  lift: 0,
  balance: 0,
  mono: false,
  bypass: false,
};

/** True if this changes the sound at all. */
export const isActiveSound = (p: Processing) =>
  !p.bypass &&
  (!isFlat(p.tone) || p.compressor.on || p.normalize || p.lift !== 0 || p.balance !== 0 || p.mono);

/**
 * One number for the level of a tab. Up to 1 it is an ordinary volume. Above 1 it is a boost: the most that
 * quiet sound may be multiplied by. How much really happens depends on the sound, see BOOST.
 */
export const MAX_LEVEL = 6;
export const isLevel = range(0, MAX_LEVEL);
/** The boost a level asks for, in dB. */
export const boostDb = (level: number) => (level > 1 ? toDb(level) : 0);

/**
 * What keeps a boost responsible. The boost stops where the sound has reached this loudness, so it brings quiet
 * programmes up and leaves loud ones alone. Peaks it raises are turned down by a compressor of its own before
 * the limiter, which would distort if it had to do that work.
 */
export const BOOST = {
  /** LUFS over three seconds. A little under the level of a mastered record. */
  loudest: -11,
  /** How far above that a moment of 400 ms, and one of 100 ms, may rise. */
  moment: 4,
  instant: 8,
  /** The boost may not raise an individual strip sample above this dBFS level. */
  peak: -3,
  tame: { on: true, threshold: -7, ratio: 5 },
} as const;

export const isMasterSound = object({ tone: isTone, profile: nullable(text(40)), bypass: bool });
export type MasterSound = Checked<typeof isMasterSound>;
export const NEUTRAL_MASTER: MasterSound = { tone: FLAT, profile: 'flat', bypass: false };

/** Loudness in LUFS that "Even out loudness" aims for: the level broadcasters agreed on in EBU R 128. */
export const LOUDNESS = { target: -23, maxCut: 18, gate: -60 } as const;
/** No sample leaves Alloy above this. In dBFS. */
export const CEILING_DB = -0.3;
export const FADES = [0.05, 0.3, 1] as const;

export const toGain = (decibels: number) => 10 ** (decibels / 20);
export const toDb = (gain: number) => (gain > 1e-6 ? 20 * Math.log10(gain) : -120);

/** The three filter shapes, as Web Audio defines them. One place, so the graph drawn is the filter heard. */
type Filter = { type: 'peaking' | 'lowshelf' | 'highshelf'; frequency: number; gain: number };
export function filtersOf(tone: Tone): Filter[] {
  return [
    { type: 'lowshelf', frequency: BASS_HZ, gain: tone.bass },
    ...BANDS.map((frequency, i): Filter => ({ type: 'peaking', frequency, gain: tone.bands[i] ?? 0 })),
    { type: 'highshelf', frequency: TREBLE_HZ, gain: tone.treble },
  ];
}

function filterDb({ type, frequency, gain }: Filter, at: number, rate: number): number {
  if (gain === 0) return 0;
  const a = 10 ** (gain / 40);
  const w0 = (2 * Math.PI * frequency) / rate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  let b: [number, number, number];
  let c: [number, number, number];
  if (type === 'peaking') {
    const alpha = sin / (2 * BAND_Q);
    b = [1 + alpha * a, -2 * cos, 1 - alpha * a];
    c = [1 + alpha / a, -2 * cos, 1 - alpha / a];
  } else {
    const s = type === 'lowshelf' ? 1 : -1;
    const slope = 2 * (sin / Math.SQRT2) * Math.sqrt(a);
    b = [
      a * (a + 1 - s * (a - 1) * cos + slope),
      2 * s * a * (a - 1 - s * (a + 1) * cos),
      a * (a + 1 - s * (a - 1) * cos - slope),
    ];
    c = [
      a + 1 + s * (a - 1) * cos + slope,
      -2 * s * (a - 1 + s * (a + 1) * cos),
      a + 1 + s * (a - 1) * cos - slope,
    ];
  }
  const w = (2 * Math.PI * at) / rate;
  const power = ([x, y, z]: [number, number, number]) =>
    (x + y * Math.cos(w) + z * Math.cos(2 * w)) ** 2 + (y * Math.sin(w) + z * Math.sin(2 * w)) ** 2;
  return 10 * Math.log10(power(b) / power(c));
}

/** What a tone curve does at one frequency, in dB, without the headroom. */
export const responseDb = (tone: Tone, at: number, rate = 48_000) =>
  filtersOf(tone).reduce((sum, f) => sum + filterDb(f, at, rate), 0);

/** Frequencies spread evenly to the ear. */
export const logSpace = (from: number, to: number, count: number) =>
  Array.from({ length: count }, (_, i) => from * (to / from) ** (i / (count - 1)));
const GRID = logSpace(20, 20_000, 160);

/**
 * How far a curve has to be turned down so that no frequency ends up louder than it came in. This is why
 * boosting the bass does not raise the volume, and why it cannot push a steady full-scale tone into the limiter.
 */
export function headroomDb(tone: Tone, rate = 48_000): number {
  if (isFlat(tone)) return 0;
  return -Math.max(0, ...GRID.filter((f) => f < rate / 2).map((f) => responseDb(tone, f, rate)));
}

export interface Profile {
  id: string;
  name: string;
  tone: Tone;
}

const curve = (...bands: number[]): Tone => ({ bass: 0, treble: 0, bands });
/** Starting points, not corrections. None of them claims to be right for every ear or speaker. */
export const PRESETS: readonly Profile[] = [
  { id: 'flat', name: 'Flat', tone: FLAT },
  { id: 'vocal', name: 'Vocal', tone: curve(-6, -4, -2, 1, 3, 4, 2, -1) },
  { id: 'classical', name: 'Classical', tone: curve(3, 2, 0, -1, -2, 0, 2, 3) },
  { id: 'warm', name: 'Warm', tone: curve(3, 4, 3, 1, 0, -2, -3, -4) },
];

/** What a preset sets. Balance and mono are about the listener and the room, so presets leave them alone. */
export type PresetSound = Pick<
  Processing,
  'tone' | 'profile' | 'compressor' | 'normalize' | 'lift' | 'bypass'
>;
export interface SoundPreset {
  id: string;
  name: string;
  /** What it does, in words a listener would use. */
  about: string;
  sound: PresetSound;
}
const preset = (
  id: string,
  name: string,
  about: string,
  tone: Tone,
  lift: number,
  squeeze: [threshold: number, ratio: number] | null = null,
): SoundPreset => ({
  id,
  name,
  about,
  sound: {
    tone,
    profile: isFlat(tone) ? 'flat' : id,
    compressor: squeeze ? { on: true, threshold: squeeze[0], ratio: squeeze[1] } : NEUTRAL.compressor,
    normalize: false,
    lift,
    bypass: false,
  },
});

/**
 * Chosen by measurement, see docs/findings/ALLOY-M6.5.md. A tone curve alone always makes the sound quieter,
 * because it needs headroom, and quieter sounds worse to everyone. So each preset gives back what it took: the
 * lift, which the boost holds under the same loudness limit as the slider.
 */
export const DEFAULT_PRESET = preset('default', 'Default', 'The original sound.', FLAT, 0);
export const VOICE_BOOST = preset(
  'voice-boost',
  'Voice Boost',
  'Less rumble, clearer speech, and quiet words closer to loud ones.',
  { bass: -3, treble: 0, bands: [-9, -6, -2, 0, 1, 3, 3, 1] },
  14,
  [-32, 2.5],
);
export const BASS_BOOST = preset(
  'bass-boost',
  'Bass Boost',
  'Fuller low notes, placed where small speakers can still play them.',
  { bass: 3, treble: 0, bands: [1, 4, 3, 0, -1, 0, 0, 0] },
  4.5,
);
export const QUICK_PRESETS = [DEFAULT_PRESET, VOICE_BOOST, BASS_BOOST] as const;
export const SOUND_PRESETS: readonly SoundPreset[] = [
  ...QUICK_PRESETS,
  preset('balanced', 'Balanced', 'Gently evens out loud and quiet, and keeps the tone.', FLAT, 6, [-24, 2]),
  preset('warm', 'Warm', 'Softer highs and a little more body.', findTone('warm'), 3),
  preset(
    'night',
    'Night listening',
    'Little bass, and little difference between loud and quiet.',
    { bass: -3, treble: 0, bands: [-6, -4, -1, 0, 0, 1, 1, 0] },
    16,
    [-42, 4],
  ),
  preset('quiet', 'Quiet content', 'Lifts recordings that were made too quiet.', FLAT, 13, [-28, 2]),
];
function findTone(id: string): Tone {
  return PRESETS.find((p) => p.id === id)?.tone ?? FLAT;
}

/** The preset a sound is set to, or undefined if the user has made it their own. */
export function presetOf(p: Processing): SoundPreset | undefined {
  if (!isActiveSound(p)) return p.bypass ? undefined : DEFAULT_PRESET;
  return SOUND_PRESETS.find(
    ({ sound: s }) =>
      sameTone(s.tone, p.tone) &&
      s.lift === p.lift &&
      s.normalize === p.normalize &&
      s.bypass === p.bypass &&
      s.compressor.on === p.compressor.on &&
      (!s.compressor.on ||
        (s.compressor.threshold === p.compressor.threshold && s.compressor.ratio === p.compressor.ratio)),
  );
}

export const findProfile = (profiles: readonly Profile[], id: string | null) =>
  [...PRESETS, ...profiles].find((p) => p.id === id) ??
  SOUND_PRESETS.filter((p) => p.id === id).map(({ sound, name }) => ({ id, name, tone: sound.tone }))[0];

export const LIBRARY_KEY = 'sound';
export const LIBRARY_VERSION = 1;
export const MAX_PROFILES = 50;
export const MAX_SITES = 100;
export const MAX_NAME = 40;

/** A name as it will be kept, or null if nothing readable is left of it. */
export function cleanName(name: string): string | null {
  const clean = name
    .normalize('NFC')
    .replace(/[\p{C}\s]+/gu, ' ')
    .trim();
  return clean && clean.length <= MAX_NAME ? clean : null;
}
const isName = (v: unknown): v is string => typeof v === 'string' && cleanName(v) === v;
export const sameName = (a: string, b: string) => a.toLocaleLowerCase('en') === b.toLocaleLowerCase('en');

const isProfile = object({ id: text(40), name: isName, tone: isTone });
/** Only what the user chose to keep for a site. Applied when they turn on volume control there, never before. */
const isSiteSound = object({ origin: text(300), volume: isLevel, processing: isProcessing });
export type SiteSound = Checked<typeof isSiteSound>;

export interface Library {
  profiles: Profile[];
  sites: SiteSound[];
}
export const EMPTY_LIBRARY: Library = { profiles: [], sites: [] };

/** Drops damaged entries one by one, so a single bad record cannot take the others with it. */
export function parseLibrary(raw: unknown): Library {
  if (!isRecord(raw) || raw.version !== LIBRARY_VERSION) return EMPTY_LIBRARY;
  const items = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
  const profiles: Profile[] = [];
  for (const p of items(raw.profiles)) {
    if (!isProfile(p) || [...PRESETS, ...profiles].some((x) => x.id === p.id || sameName(x.name, p.name)))
      continue;
    profiles.push(p);
  }
  const sites: SiteSound[] = [];
  // Records from before 0.6.1 say nothing about a lift, because there was none.
  const old = (s: unknown) =>
    isRecord(s) && isRecord(s.processing) && !('lift' in s.processing)
      ? { ...s, processing: { ...s.processing, lift: 0 } }
      : s;
  for (const s of items(raw.sites).map(old))
    if (isSiteSound(s) && !sites.some((x) => x.origin === s.origin)) sites.push(s);
  return { profiles: profiles.slice(0, MAX_PROFILES), sites: sites.slice(0, MAX_SITES) };
}
export const serializeLibrary = (library: Library) => ({ version: LIBRARY_VERSION, ...library });

/** The name, or the name with the first free number after it. */
export function freeName(wanted: string, taken: readonly string[]): string {
  const free = (n: string) => !taken.some((t) => sameName(t, n));
  if (free(wanted)) return wanted;
  for (let i = 2; ; i++) {
    const suffix = ` (${i})`;
    const name = wanted.slice(0, MAX_NAME - suffix.length).trimEnd() + suffix;
    if (free(name)) return name;
  }
}

/** A profile as it travels in a file. */
export const isSharedProfile = object({ name: isName, tone: isTone });
export type SharedProfile = Checked<typeof isSharedProfile>;
export const MAX_FILE_CHARS = 64 * 1024;
const FILE_KIND = 'alloy-sound-profiles';
const isFile = object({ kind: oneOf([FILE_KIND]), version: oneOf([1]), profiles: Array.isArray as never });

export const writeProfileFile = (profiles: readonly Profile[]) =>
  JSON.stringify(
    { kind: FILE_KIND, version: 1, profiles: profiles.map(({ name, tone }) => ({ name, tone })) },
    null,
    2,
  );

/** Null if this is not a profile file at all. Otherwise its usable profiles, and how many were not. */
export function readProfileFile(content: string): { profiles: SharedProfile[]; rejected: number } | null {
  if (content.length > MAX_FILE_CHARS) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return null;
  }
  if (!isFile(raw)) return null;
  const all = (raw as { profiles: unknown[] }).profiles;
  const profiles = all.filter((p) => isSharedProfile(p)).slice(0, MAX_PROFILES);
  return { profiles, rejected: all.length - profiles.length };
}
