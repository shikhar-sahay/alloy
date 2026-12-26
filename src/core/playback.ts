// Repeating, frame steps, the look of a picture, and what the user asked Alloy to keep about playback.
import { PLAYBACK_RATE } from './limits.ts';
import {
  bool,
  finite,
  isRecord,
  list,
  nullable,
  object,
  oneOf,
  parseUrl,
  range,
  text,
  type Check,
  type Checked,
} from './validate.ts';

/** Shorter than this, a range would do nothing but seek. */
export const MIN_RANGE = 0.5;

/** The part between two marks. Without an end it is only a first mark, which repeats nothing. */
export const isRepeatRange = object({ start: finite, end: nullable(finite), on: bool });
export type RepeatRange = Checked<typeof isRepeatRange>;

/** Whether a range can be repeated in media that can be reached between these positions. */
export function isUsableRange(
  { start, end }: { start: number; end: number },
  seekable: readonly { start: number; end: number }[],
): boolean {
  return (
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    end - start >= MIN_RANGE &&
    // Both marks in one stretch, because playback cannot cross a gap between two.
    seekable.some((s) => start >= s.start - 0.01 && end <= s.end + 0.01)
  );
}

export const LOOK = {
  brightness: { min: 0.25, max: 1.75 },
  contrast: { min: 0.25, max: 1.75 },
  saturation: { min: 0, max: 2 },
} as const;
export const ROTATIONS = [0, 90, 180, 270] as const;

export const isLook = object({
  brightness: range(LOOK.brightness.min, LOOK.brightness.max),
  contrast: range(LOOK.contrast.min, LOOK.contrast.max),
  saturation: range(LOOK.saturation.min, LOOK.saturation.max),
  rotation: oneOf(ROTATIONS),
  mirror: bool,
});
export type Look = Checked<typeof isLook>;

export const PLAIN: Look = { brightness: 1, contrast: 1, saturation: 1, rotation: 0, mirror: false };

const LOOK_KEYS = Object.keys(PLAIN) as (keyof Look)[];
export const sameLook = (a: Look, b: Look) => LOOK_KEYS.every((k) => a[k] === b[k]);
export const isPlain = (look: Look) => sameLook(look, PLAIN);

/**
 * The CSS that shows a look on top of what the site itself does to the element. A picture on its side is made
 * smaller, so that it stays inside the room the site gave it. Null means the property is not needed.
 */
export function lookStyle(
  look: Look,
  site: { filter: string; transform: string },
  size: { width: number; height: number },
): { filter: string | null; transform: string | null } {
  const own = (value: string) => (value === '' || value === 'none' ? [] : [value]);
  const filters = [
    look.brightness !== 1 && `brightness(${look.brightness})`,
    look.contrast !== 1 && `contrast(${look.contrast})`,
    look.saturation !== 1 && `saturate(${look.saturation})`,
  ].filter((f) => f !== false);
  const { width, height } = size;
  const sideways = look.rotation % 180 !== 0 && width > 0 && height > 0;
  const fit = sideways ? Math.min(width / height, height / width) : 1;
  const moves = [
    // Mirroring comes last in the list, so it flips the picture and not the direction of the turn.
    look.rotation !== 0 && `rotate(${look.rotation}deg)`,
    fit !== 1 && `scale(${Number(fit.toFixed(5))})`,
    look.mirror && 'scaleX(-1)',
  ].filter((m) => m !== false);
  return {
    filter: filters.length > 0 ? [...own(site.filter), ...filters].join(' ') : null,
    transform: moves.length > 0 ? [...own(site.transform), ...moves].join(' ') : null,
  };
}

const rate = range(PLAYBACK_RATE.min, PLAYBACK_RATE.max);
export const MAX_SPEEDS = 8;
export const isSpeeds = list(rate, MAX_SPEEDS);
/** Two decimals are what the interface shows, so they are also what it keeps. */
export const roundRate = (value: number) => Math.round(value * 100) / 100;

/** What a site's players start with. Null leaves that part to the site. */
export const isSitePlayback = object({
  origin: text(300),
  rate: nullable(rate),
  pitch: nullable(bool),
  look: nullable(isLook),
});
export type SitePlayback = Checked<typeof isSitePlayback>;
export type PlaybackProfile = Omit<SitePlayback, 'origin'>;
export const MAX_PLAYBACK_SITES = 100;

export const PROFILE_PARTS = ['speed', 'look'] as const;
export type ProfilePart = (typeof PROFILE_PARTS)[number];

const MAX_ADDRESS = 1000;
/** A moment the user chose to keep. The address is where the page was, without anything personal in it. */
export const isBookmark = object({
  id: text(40),
  address: text(MAX_ADDRESS),
  title: text(300),
  kind: oneOf(['audio', 'video']),
  time: range(0, 1e7),
  duration: range(0, 1e7),
  savedAt: finite,
});
export type Bookmark = Checked<typeof isBookmark>;
export const MAX_BOOKMARKS = 200;

/** Names that carry sign-ins, people or tracking rather than say which page this is. */
const PRIVATE_NAME =
  /(token|secret|passw|pwd|auth|session|signature|credential|api_?key|e-?mail|phone|otp|nonce|invite)|^(sig|sign|hmac|jwt|sid|ssid|key|code|state|ticket|user|user_?id|uid|login|policy|expires?|exp|key-pair-id|x-(amz|goog|ms|oss)-.*|hdnts|hdnea|utm_.*|fbclid|gclid|dclid|msclkid|yclid|igshid|mc_[ce]id|si|ref|referrer|t|start|time_continue)$/i;
const PLAIN_VALUE = /^[\w.~-]{1,64}$/;

/** The address of a page, cut down to what says which page it is. Null for anything but a web page. */
export function pageAddress(value: string | undefined): string | null {
  const url = value ? parseUrl(value) : null;
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
  const kept = [...url.searchParams].filter(([k, v]) => !PRIVATE_NAME.test(k) && PLAIN_VALUE.test(v));
  // The order of parameters says nothing, so it must not make two addresses out of one page.
  kept.sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : 1));
  const query = new URLSearchParams(kept).toString();
  const address = url.origin + url.pathname + (query && `?${query}`);
  return address.length <= MAX_ADDRESS ? address : null;
}

/** Lengths a second apart are the same video: a site may serve it in another format on the next visit. */
export const LENGTH_TOLERANCE = 1;

/** Whether a player on the bookmark's page is the one it was made in, as far as that can be told. */
export const fitsBookmark = (
  b: Bookmark,
  e: {
    kind: 'audio' | 'video';
    duration: number | null;
    seekable: readonly { start: number; end: number }[];
  },
) =>
  e.kind === b.kind &&
  e.duration !== null &&
  Math.abs(e.duration - b.duration) <= LENGTH_TOLERANCE &&
  e.seekable.some((s) => b.time >= s.start - 0.01 && b.time <= s.end + 0.01);

export const PLAYBACK_KEY = 'playback';
export const PLAYBACK_VERSION = 1;
export interface PlaybackLibrary {
  sites: SitePlayback[];
  bookmarks: Bookmark[];
}
export const EMPTY_PLAYBACK: PlaybackLibrary = { sites: [], bookmarks: [] };

function unique<T>(raw: unknown, check: Check<T>, key: (item: T) => string, max: number): T[] {
  const kept = new Map<string, T>();
  if (Array.isArray(raw))
    for (const item of raw) if (check(item) && !kept.has(key(item))) kept.set(key(item), item);
  return [...kept.values()].slice(0, max);
}

export const isNewerPlayback = (raw: unknown) =>
  isRecord(raw) && typeof raw.version === 'number' && raw.version > PLAYBACK_VERSION;

/** Keeps every record that is whole, and only those. */
export function parsePlayback(raw: unknown): PlaybackLibrary {
  if (!isRecord(raw) || raw.version !== PLAYBACK_VERSION) return EMPTY_PLAYBACK;
  return {
    sites: unique(raw.sites, isSitePlayback, (s) => s.origin, MAX_PLAYBACK_SITES).filter(
      (s) => s.rate !== null || s.look !== null,
    ),
    // An address that would not be written today, because a rule became stricter, is not read either.
    bookmarks: unique(raw.bookmarks, isBookmark, (b) => b.id, MAX_BOOKMARKS).filter(
      (b) => pageAddress(b.address) === b.address && b.time <= b.duration,
    ),
  };
}

export const serializePlayback = (library: PlaybackLibrary) => ({ version: PLAYBACK_VERSION, ...library });
