// The rules for saving a file. Pure, so the page agent, the worker and the tests apply the same ones.
import type { ErrorCode } from './errors.ts';
import { bool, finite, int, isRecord, list, nullable, object, oneOf, parseUrl, text } from './validate.ts';

export const FORMATS = ['mp4', 'webm'] as const;
export type Format = (typeof FORMATS)[number];
export const MAX_FILES = 8;

/** Why a player has nothing Alloy will save. The words shown for each are in capabilities.ts. */
export const SAVE_BLOCKS = [
  'nothing',
  'audio',
  'loading',
  'live',
  'stream',
  'segmented',
  'protected',
  'format',
  'private-link',
  'site-disabled',
  'cross-origin-file',
] as const;
export type SaveBlock = (typeof SAVE_BLOCKS)[number];

/** One file a player offers. The address stays in the page until the user asks for the file. */
export const isFileOption = object({
  fileId: text(20),
  format: oneOf(FORMATS),
  /** Known only for the file the player has loaded. */
  width: nullable(int),
  height: nullable(int),
});
export const isSaving = object({ block: nullable(oneOf(SAVE_BLOCKS)), files: list(isFileOption, MAX_FILES) });

export const isStagedFile = object({
  ok: (v): v is true => v === true,
  url: text(8192),
  format: oneOf(FORMATS),
});
export const isFileProgress = object({ received: finite, total: nullable(finite) });
export const VIDEO_MIME: Record<Format, string> = { mp4: 'video/mp4', webm: 'video/webm' };
export const MAX_SAVE_BYTES = 64 * 1024 * 1024;
export const FILE_PHASE_TIMEOUT_MS = 120_000;

const SEGMENTED = /^(application|audio)\/(x-|vnd\.apple\.)?mpegurl$|^application\/dash\+xml$/;
/** Names that mark a link as signed or tied to one person. Such a link is a credential. */
const CREDENTIAL =
  /^(x-(amz|goog|ms|oss)-.*|signature|sig|sign|hmac|token|.*[_-]token|auth|authorization|jwt|key-pair-id|policy|expires?|exp|hdnts|hdnea|session(id)?|sid|api_?key|password)$/i;

const formatOfType = (type: string): Format | null =>
  type === 'video/mp4' ? 'mp4' : type === 'video/webm' ? 'webm' : null;

export type Judgement = { ok: true; url: URL; format: Format } | { ok: false; block: SaveBlock };

/** Decides from the address and any declared type. Chrome's own answer is checked again after the start. */
export function judgeFile(address: string, declared: string | null): Judgement {
  const no = (block: SaveBlock): Judgement => ({ ok: false, block });
  const url = parseUrl(address);
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return no('stream');
  const type = declared?.split(';')[0]?.trim().toLowerCase() ?? '';
  const extension = /\.([a-z0-9]{1,5})$/i.exec(url.pathname)?.[1]?.toLowerCase() ?? '';
  if (SEGMENTED.test(type) || ['m3u8', 'm3u', 'mpd', 'ism'].includes(extension)) return no('segmented');
  if (url.username || url.password || [...url.searchParams.keys()].some((k) => CREDENTIAL.test(k)))
    return no('private-link');
  const byType = formatOfType(type);
  const byName = (FORMATS as readonly string[]).includes(extension) ? (extension as Format) : null;
  if (type && !byType) return no('format');
  if (byType && byName && byType !== byName) return no('format');
  const format = byType ?? byName;
  return format ? { ok: true, url, format } : no('format');
}

/** A redirect may not leave the sites involved, and may not drop encryption. */
export function inScope(finalUrl: string, scope: readonly string[]): boolean {
  const url = parseUrl(finalUrl);
  if (!url || url.username || url.password || !scope.includes(url.origin)) return false;
  return true;
}

// Chrome refuses some of these outright. The rest are refused by Windows, or could disguise a name.
const UNSAFE = /[<>:"/\\|?*%~\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu;
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\..*)?$/i;
const MAX_NAME_BYTES = 150;

/** The part before the ending, valid on Windows, macOS and Linux. Never a path. */
export function baseName(wanted: string | null, fallback: string, asciiOnly = false): string {
  const trim = (s: string) => s.replace(/^[\s.]+|[\s.]+$/g, '');
  let base = (wanted ?? '').normalize('NFC').replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ');
  if (asciiOnly) base = base.normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
  base = trim(base.replace(UNSAFE, ' ').replace(/\s+/g, ' '));
  base = trim(base.replace(/\.(mp4|webm|m4v|mov|mkv)$/i, ''));
  const size = new TextEncoder();
  while (size.encode(base).length > MAX_NAME_BYTES) base = base.replace(/.$/su, '');
  base = trim(base);
  if (RESERVED.test(base)) base = `${fallback} ${base}`;
  return base || fallback;
}

export const safeName = (wanted: string | null, format: Format, asciiOnly = false) =>
  `${baseName(wanted, 'Video', asciiOnly)}.${format}`;

export const DOWNLOAD_STATUSES = [
  /** Waiting for its turn. Nothing has been read yet. */
  'queued',
  'preparing',
  'starting',
  'in-progress',
  'paused',
  'attention',
  'completed',
  'cancelled',
  'interrupted',
  'failed',
  'unknown',
] as const;
export type DownloadStatus = (typeof DOWNLOAD_STATUSES)[number];

const ACTIVE: readonly DownloadStatus[] = [
  'queued',
  'preparing',
  'starting',
  'in-progress',
  'paused',
  'attention',
];
export const isActive = (d: { status: DownloadStatus }) => ACTIVE.includes(d.status);

/** Files that may wait at once. */
export const MAX_QUEUED = 25;
/** Place in the queue, by the order the files were asked for. The first to wait is 1. */
export function placeInQueue(
  records: readonly { key: string; status: DownloadStatus }[],
  key: string,
): number | null {
  // Newest first in the list, oldest first in the queue.
  const waiting = records.filter((d) => d.status === 'queued').reverse();
  const at = waiting.findIndex((d) => d.key === key);
  return at < 0 ? null : at + 1;
}

/** What may be kept after Chrome closes, and only if the user asks. No address, no site. */
const kept = {
  key: text(64),
  chromeId: nullable(int),
  /** Chrome's start time. With the id, it proves that a record found later is the same download. */
  chromeStart: nullable(text(40)),
  name: text(400),
  format: oneOf(FORMATS),
  status: oneOf(DOWNLOAD_STATUSES),
  total: nullable(finite),
  startedAt: finite,
  endedAt: nullable(finite),
};
const isKeptDownload = object(kept);

export interface DownloadRecord {
  key: string;
  chromeId: number | null;
  chromeStart: string | null;
  name: string;
  format: Format;
  status: DownloadStatus;
  error: ErrorCode | null;
  received: number;
  /** Null when the server did not say. */
  total: number | null;
  startedAt: number;
  endedAt: number | null;
  /** The player and file it came from. Null once Chrome has restarted. */
  source: string | null;
  /** Sites the file may come from, or null when that was already checked. */
  scope: string[] | null;
}

export const HISTORY_KEY = 'downloads';
export const HISTORY_VERSION = 1;
export const HISTORY_LIMIT = 100;
export const HISTORY_DAYS = 30;

/** Active downloads always stay. Finished ones go by age, then by number. */
export function trimHistory<T extends { status: DownloadStatus; startedAt: number }>(
  records: readonly T[],
  now: number,
): T[] {
  const oldest = now - HISTORY_DAYS * 24 * 3600 * 1000;
  const sorted = [...records].sort((a, b) => b.startedAt - a.startedAt);
  return sorted.filter((d, i) => isActive(d) || (d.startedAt >= oldest && i < HISTORY_LIMIT));
}

export function parseHistory(raw: unknown, now: number): DownloadRecord[] {
  if (!isRecord(raw) || raw.version !== HISTORY_VERSION || !Array.isArray(raw.items)) return [];
  const items = (raw.items as unknown[]).filter((x) => isKeptDownload(x));
  return boundedHistory(items, now).map((d) => ({
    ...d,
    chromeId: d.chromeStart === null ? null : d.chromeId,
    error: null,
    received: d.status === 'completed' ? (d.total ?? 0) : 0,
    source: null,
    scope: null,
  }));
}

export function serializeHistory(records: readonly DownloadRecord[], now: number) {
  const items = boundedHistory(records, now).map((d) =>
    Object.fromEntries(Object.keys(kept).map((k) => [k, d[k as keyof typeof kept]])),
  );
  return { version: HISTORY_VERSION, items };
}

function boundedHistory<T extends { startedAt: number; status: DownloadStatus }>(
  records: readonly T[],
  now: number,
): T[] {
  const oldest = now - HISTORY_DAYS * 24 * 3600 * 1000;
  return (
    records
      // A file that waits is a wish of this moment. After a restart nothing may act on it, so it is not kept.
      .filter((d) => d.status !== 'queued' && d.startedAt >= oldest && d.startedAt <= now)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, HISTORY_LIMIT)
  );
}

/** Chrome's reasons, grouped by what the user can do about them. */
function explainFailure(error: string | undefined): ErrorCode {
  if (error === 'SERVER_UNAUTHORIZED' || error === 'SERVER_FORBIDDEN') return 'file-refused';
  // These three are what Chrome says when an answer breaks off, however the server would explain it.
  const broken = ['SERVER_CONTENT_LENGTH_MISMATCH', 'SERVER_UNREACHABLE', 'SERVER_NO_RANGE'];
  if (error?.startsWith('NETWORK_') || broken.includes(error ?? '')) return 'file-network';
  if (error?.startsWith('SERVER_')) return 'file-unavailable';
  if (error?.startsWith('FILE_')) return 'file-disk';
  return 'download-failed';
}

export type ChromeItem = Pick<
  chrome.downloads.DownloadItem,
  | 'state'
  | 'paused'
  | 'danger'
  | 'error'
  | 'canResume'
  | 'filename'
  | 'bytesReceived'
  | 'totalBytes'
  | 'startTime'
  | 'endTime'
>;

/** The last part of the path, without the folders, which are nobody's business. */
export const fileNameOf = (item: ChromeItem) => item.filename.split(/[\\/]/).at(-1)?.slice(0, 400);

/** Restates Chrome's record. Nothing here is estimated. */
export function readItem(item: ChromeItem): Pick<
  DownloadRecord,
  'status' | 'error' | 'received' | 'total' | 'chromeStart' | 'endedAt'
> & {
  name?: string;
} {
  const cancelled = item.error === 'USER_CANCELED';
  const status: DownloadStatus =
    item.state === 'complete'
      ? 'completed'
      : item.state === 'interrupted'
        ? cancelled
          ? 'cancelled'
          : item.canResume
            ? 'interrupted'
            : 'failed'
        : !['safe', 'accepted'].includes(item.danger)
          ? 'attention'
          : item.paused
            ? 'paused'
            : 'in-progress';
  // Until the file is whole Chrome may show a stand-in taken from the address.
  const name = item.state === 'complete' ? fileNameOf(item) : null;
  const ended = item.endTime ? Date.parse(item.endTime) : Number.NaN;
  return {
    status,
    error: item.state === 'interrupted' && !cancelled ? explainFailure(item.error) : null,
    received: item.bytesReceived,
    total: item.totalBytes > 0 ? item.totalBytes : null,
    chromeStart: item.startTime,
    endedAt: Number.isFinite(ended) ? ended : null,
    ...(name && { name }),
  };
}

export const isTracks = object({ previous: bool, next: bool });
