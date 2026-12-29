// The rules for saving a file. Pure, so the page agent, the worker and the tests apply the same ones.
import type { ErrorCode } from './errors.ts';
import {
  bool,
  finite,
  int,
  isRecord,
  list,
  nullable,
  object,
  oneOf,
  parseUrl,
  text,
  type Checked,
} from './validate.ts';

interface FormatFacts {
  kind: 'video' | 'audio';
  name: string;
  /** What servers call it. The first is what Alloy writes on the file it hands to Chrome. */
  types: readonly string[];
  endings: readonly string[];
  /** Whether these first bytes of a file can be the start of this format. */
  starts: (head: Uint8Array) => boolean;
}
const ascii = (head: Uint8Array, at: number, wanted: string) =>
  wanted === String.fromCharCode(...head.subarray(at, at + wanted.length));
const isoBase = (head: Uint8Array) => ascii(head, 4, 'ftyp');
/** WebM and Matroska begin alike. The name of the type follows within the first element. */
const ebml = (docType: string) => (head: Uint8Array) =>
  [0x1a, 0x45, 0xdf, 0xa3].every((b, i) => head[i] === b) &&
  String.fromCharCode(...head.subarray(0, 64)).includes(
    `\x42\x82${String.fromCharCode(0x80 + docType.length)}${docType}`,
  );
/** The header of one MPEG audio frame: the sync bits, then the layer, 0 for AAC and 1 for MP3. */
const frame = (head: Uint8Array, layer: number) => {
  const [a = 0, b = 0, c = 0] = head;
  const usable = layer === 0 ? (c & 0x3c) >> 2 < 13 : c >> 4 < 15 && (c & 0x0c) !== 0x0c;
  return a === 0xff && (b & 0xe0) === 0xe0 && (b & 0x06) >> 1 === layer && usable;
};

/** Containers Alloy recognizes by type, name and first bytes. Playback still depends on browser codecs. */
const FACTS = {
  mp4: {
    kind: 'video',
    name: 'MP4',
    types: ['video/mp4', 'video/x-m4v'],
    endings: ['mp4', 'm4v'],
    starts: isoBase,
  },
  webm: { kind: 'video', name: 'WebM', types: ['video/webm'], endings: ['webm'], starts: ebml('webm') },
  mov: {
    kind: 'video',
    name: 'QuickTime',
    types: ['video/quicktime'],
    endings: ['mov', 'qt'],
    starts: isoBase,
  },
  mkv: {
    kind: 'video',
    name: 'Matroska',
    types: ['video/x-matroska', 'video/matroska'],
    endings: ['mkv'],
    starts: ebml('matroska'),
  },
  mp3: {
    kind: 'audio',
    name: 'MP3',
    types: ['audio/mpeg', 'audio/mp3'],
    endings: ['mp3'],
    starts: (head) => ascii(head, 0, 'ID3') || frame(head, 1),
  },
  m4a: {
    kind: 'audio',
    name: 'M4A',
    types: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'],
    endings: ['m4a'],
    starts: isoBase,
  },
  aac: {
    kind: 'audio',
    name: 'AAC',
    types: ['audio/aac', 'audio/aacp', 'audio/x-aac'],
    endings: ['aac'],
    starts: (head) => ascii(head, 0, 'ID3') || frame(head, 0),
  },
  ogg: {
    kind: 'audio',
    name: 'Ogg',
    types: ['audio/ogg', 'application/ogg', 'audio/opus'],
    endings: ['ogg', 'oga', 'opus'],
    starts: (head) => ascii(head, 0, 'OggS'),
  },
  flac: {
    kind: 'audio',
    name: 'FLAC',
    types: ['audio/flac', 'audio/x-flac'],
    endings: ['flac'],
    starts: (head) => ascii(head, 0, 'fLaC'),
  },
  wav: {
    kind: 'audio',
    name: 'WAV',
    types: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
    endings: ['wav'],
    starts: (head) => ascii(head, 0, 'RIFF') && ascii(head, 8, 'WAVE'),
  },
  weba: { kind: 'audio', name: 'WebM audio', types: ['audio/webm'], endings: ['weba'], starts: ebml('webm') },
} as const satisfies Record<string, FormatFacts>;
export type Format = keyof typeof FACTS;
export const FORMATS = Object.keys(FACTS) as readonly Format[];
export const factsOf = (format: Format): FormatFacts => FACTS[format];
/** One type per format, also in the download manager, where it is compared again. */
export const mimeOf = (format: Format): string => FACTS[format].types[0];
/** How much of a file its beginning is judged by. */
export const HEAD_BYTES = 64;
/** Pairs that share a container. A page that calls one the other is not lying. */
const FAMILY: readonly (readonly Format[])[] = [
  ['mp4', 'm4a', 'mov'],
  ['webm', 'weba', 'mkv'],
];
const related = (a: Format, b: Format) => a === b || FAMILY.some((f) => f.includes(a) && f.includes(b));

export const MAX_FILES = 8;

/** Why a player has nothing Alloy will save. The words shown for each are in capabilities.ts. */
export const SAVE_BLOCKS = [
  'nothing',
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
  /** The one the player has loaded. The page lists the others next to it. */
  current: bool,
  /** What the page calls it, such as 720p. A claim of the page, shown as one. */
  label: nullable(text(40)),
  /** Known only for the file the player has loaded. */
  width: nullable(int),
  height: nullable(int),
});
export type FileOption = Checked<typeof isFileOption>;

/** How media that is not one file reaches the player, as far as the page says so. */
export const STREAMS = ['hls', 'dash', 'live', 'pieces', 'device'] as const;
export type Stream = (typeof STREAMS)[number];
export const isSaving = object({
  block: nullable(oneOf(SAVE_BLOCKS)),
  stream: nullable(oneOf(STREAMS)),
  files: list(isFileOption, MAX_FILES),
});

/** What the page agent answers once a site has begun to send the file. The bytes take another way. */
export const isStagedFile = object({ ok: (v): v is true => v === true, format: oneOf(FORMATS) });
/** Where the extension keeps a file while it is being saved, in storage of its own. */
export const FILE_FOLDER = 'saving';
export const isFileProgress = object({ received: finite, total: nullable(finite) });
/** A whole file in the extension's hands, ready for Chrome. */
export const isReadyFile = object({ url: text(300), format: oneOf(FORMATS) });
/** What a player and one careful question to the site tell about a file, for the person who asked. */
export const isFileFacts = object({ size: nullable(finite), frameRate: nullable(finite) });
export type FileFacts = Checked<typeof isFileFacts>;
export const isPicture = nullable(text(60_000));

/** The whole file, or only its sound in a file of its own. */
export const PARTS = ['whole', 'sound'] as const;
export type Part = (typeof PARTS)[number];
/** Formats whose sound can be taken out without changing it. */
export const hasSoundPart = (format: Format) => format === 'mp4' || format === 'mov';

/** Names one part of one file of one player. */
export const sourceOf = (
  { tabId, documentId, mediaId }: { tabId: number; documentId: string; mediaId: string },
  fileId: string,
  part: Part,
) => [tabId, documentId, mediaId, fileId, ...(part === 'sound' ? [part] : [])].join(':');

export const MAX_SAVE_BYTES = 2 * 1024 ** 3;
/** Each piece waits for a disk write before the next is sent. */
export const FILE_PIECE_BYTES = 1024 ** 2;
/** A site that sends nothing for this long has stopped sending. */
export const FILE_SILENCE_MS = 60_000;

const SEGMENTED = /^(application|audio)\/(x-|vnd\.apple\.)?mpegurl$|^application\/dash\+xml$/;
/** Names that mark a link as signed or tied to one person. Such a link is a credential. */
const CREDENTIAL =
  /^(x-(amz|goog|ms|oss)-.*|signature|sig|sign|hmac|token|.*[_-]token|auth|authorization|jwt|key-pair-id|policy|expires?|exp|hdnts|hdnea|session(id)?|sid|api_?key|password)$/i;

const formatOfType = (type: string): Format | null =>
  FORMATS.find((f) => factsOf(f).types.includes(type)) ?? null;
const formatOfName = (ending: string): Format | null =>
  FORMATS.find((f) => factsOf(f).endings.includes(ending)) ?? null;
/** What the server says it is sending has to be the format that was offered, or its close relative. */
export function agrees(format: Format, contentType: string | null): boolean {
  const type = formatOfType(contentType?.split(';')[0]?.trim().toLowerCase() ?? '');
  return type !== null && related(type, format);
}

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
  const byName = formatOfName(extension);
  if (type && !byType) return no('format');
  if (byType && byName && !related(byType, byName)) return no('format');
  const format = byType ?? byName;
  return format ? { ok: true, url, format } : no('format');
}

/** Which kind of streaming an address or a declared type names, or null. */
export function streamOf(address: string, declared: string | null): 'hls' | 'dash' | null {
  const type = declared?.split(';')[0]?.trim().toLowerCase() ?? '';
  const path = parseUrl(address)?.pathname.toLowerCase() ?? '';
  if (type === 'application/dash+xml' || path.endsWith('.mpd')) return 'dash';
  return SEGMENTED.test(type) || /\.m3u8?$/.test(path) ? 'hls' : null;
}

// Chrome refuses some of these outright. The rest are refused by Windows, or could disguise a name.
const UNSAFE = /[<>:"/\\|?*%~\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu;
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\..*)?$/i;
const MAX_NAME_BYTES = 150;
/** Added again from what the file is, so a name cannot say otherwise. */
const ENDING = new RegExp(`\\.(${FORMATS.flatMap((f) => factsOf(f).endings).join('|')})$`, 'i');

/** The part before the ending, valid on Windows, macOS and Linux. Never a path. */
export function baseName(wanted: string | null, fallback: string, asciiOnly = false): string {
  const trim = (s: string) => s.replace(/^[\s.]+|[\s.]+$/g, '');
  let base = (wanted ?? '').normalize('NFC').replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ');
  if (asciiOnly) base = base.normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
  base = trim(base.replace(UNSAFE, ' ').replace(/\s+/g, ' '));
  base = trim(base.replace(ENDING, ''));
  const size = new TextEncoder();
  while (size.encode(base).length > MAX_NAME_BYTES) base = base.replace(/.$/su, '');
  base = trim(base);
  if (RESERVED.test(base)) base = `${fallback} ${base}`;
  return base || fallback;
}

export const safeName = (wanted: string | null, format: Format, asciiOnly = false) =>
  `${baseName(wanted, factsOf(format).kind === 'audio' ? 'Audio' : 'Video', asciiOnly)}.${format}`;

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
  /** The player, file and part it came from. Null once Chrome has restarted. */
  source: string | null;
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
