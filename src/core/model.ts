// The shapes shared by every context. The worker owns AlloyState; everything else reads it.
import { isSaving, isTracks, type DownloadRecord } from './downloads.ts';
import { ERROR_CODES, type ErrorCode } from './errors.ts';
import type { Processing } from './sound.ts';
import {
  bool,
  finite,
  int,
  list,
  nullable,
  object,
  oneOf,
  parseUrl,
  text,
  type Checked,
} from './validate.ts';

export const LIMITS = { text: 300, url: 2048, elements: 50, group: 200 } as const;
export const PLAYBACK_RATE = { min: 0.1, max: 16 } as const;
export const SEEK_TOLERANCE = 0.35;
export const MAX_SEEK_RANGES = 16;
const isSeekRange = object({ start: finite, end: finite });
export type SeekRange = Checked<typeof isSeekRange>;

/** What the page agent reports about one media element. Page data: untrusted. */
export const isElementState = object({
  mediaId: text(20),
  kind: oneOf(['audio', 'video']),
  hasSource: bool,
  errorCode: nullable(int),
  ready: bool,
  paused: bool,
  ended: bool,
  muted: bool,
  rate: finite,
  visible: bool,
  activeAt: finite,
  advancing: bool,
  /** Position in seconds, and the wall-clock time it was read, so a view can extrapolate. */
  time: finite,
  at: finite,
  /** Null when unknown or endless, as in a live stream. */
  duration: nullable(finite),
  seekable: list(isSeekRange, MAX_SEEK_RANGES),
  pip: oneOf(['none', 'available', 'active', 'disabled']),
  textTracks: int,
  /** Which files the player offers for saving, or why there are none. */
  saving: isSaving,
});
export type ElementState = Checked<typeof isElementState>;

export const isFrameReport = object({
  observedAt: finite,
  title: nullable(text(LIMITS.text)),
  artist: nullable(text(LIMITS.text)),
  artwork: nullable(text(LIMITS.url)),
  elements: list(isElementState, LIMITS.elements),
  /** Track commands the site registered with Chrome's Media Session. */
  tracks: isTracks,
});
export type FrameReport = Checked<typeof isFrameReport>;

export interface FrameState extends FrameReport {
  frameId: number;
  documentId: string;
}

export interface TabState {
  tabId: number;
  windowId: number;
  /** Null unless Chrome lets Alloy see the tab, by invocation or site access. */
  origin: string | null;
  title: string | null;
  incognito: boolean;
  audible: boolean;
  muted: boolean;
  /** When playback last started here. Orders the source list. */
  activeAt: number;
  frames: FrameState[];
  /** Why the last capture attempt or session ended, until the user acts again. */
  notice: ErrorCode | null;
}

export interface CaptureSession {
  tabId: number;
  /** The site the user agreed to. Capture ends when the tab leaves it. */
  origin: string;
  status: 'starting' | 'active';
  volume: number;
  muted: boolean;
  /** Attenuation while another tab has focus, 1 for none. Owned by focus. Never a mute. */
  duck: number;
  processing: Processing;
}

export interface AlloyState {
  tabs: TabState[];
  sessions: CaptureSession[];
  /** The managed tab the user put in front of the others. */
  focus: number | null;
  /** Origin patterns the user has granted, such as https://example.com/* */
  siteAccess: string[];
  /** Players the last group pause stopped and that have not played since. */
  pausedTogether: MediaTarget[];
  /** Tabs a group mute silenced. Tabs that were already muted are never listed. */
  mutedTogether: number[];
  /** The user has allowed Chrome's download manager. */
  canDownload: boolean;
  /** Files saved through Alloy, newest first. */
  downloads: DownloadRecord[];
}

export const EMPTY_STATE: AlloyState = {
  tabs: [],
  sessions: [],
  focus: null,
  siteAccess: [],
  pausedTogether: [],
  mutedTogether: [],
  canDownload: false,
  downloads: [],
};

export const isMediaTarget = object({ tabId: int, documentId: text(64), mediaId: text(20) });
export type MediaTarget = Checked<typeof isMediaTarget>;

export const sameTarget = (a: MediaTarget, b: MediaTarget) =>
  a.tabId === b.tabId && a.documentId === b.documentId && a.mediaId === b.mediaId;

export const MEDIA_ACTIONS = ['play', 'pause', 'seek', 'skip', 'rate', 'pip', 'previous', 'next'] as const;
export type MediaAction = (typeof MEDIA_ACTIONS)[number];

/** What happened to one tab or player in a group action. */
export const isOutcomes = list(
  object({ tabId: int, ok: bool, changed: bool, code: nullable(oneOf(ERROR_CODES)) }),
  LIMITS.group,
);
export type Outcome = Checked<typeof isOutcomes>[number];

/** Alloy works on ordinary web pages only. */
export function webOrigin(url: string | undefined): string | null {
  const parsed = url ? parseUrl(url) : null;
  if (!parsed) return null;
  const { protocol, origin } = parsed;
  return protocol === 'https:' || protocol === 'http:' ? origin : null;
}

/** The default image request is limited to HTTPS art advertised by the media's own site. */
export function artworkUrl(value: string | null | undefined, origin: string | null): string | null {
  if (!origin || !value || value.length > LIMITS.url) return null;
  const url = parseUrl(value, origin);
  if (!url || url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) return null;
  return url.href.length <= LIMITS.url ? url.href : null;
}

export const ALL_SITES = ['http://*/*', 'https://*/*'];

export function hasAllSites(siteAccess: readonly string[]): boolean {
  return ALL_SITES.every((p) => siteAccess.includes(p)) || siteAccess.includes('*://*/*');
}
