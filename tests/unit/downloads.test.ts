import { expect, test } from 'vitest';
import {
  HISTORY_LIMIT,
  agrees,
  factsOf,
  FORMATS,
  mimeOf,
  streamOf,
  judgeFile,
  parseHistory,
  placeInQueue,
  readItem,
  safeName,
  serializeHistory,
  type ChromeItem,
  type DownloadRecord,
} from '../../src/core/downloads.ts';

const verdict = (url: string, type: string | null = null) => {
  const j = judgeFile(url, type);
  return j.ok ? j.format : j.block;
};

test.each([
  ['https://a.test/clip.mp4', null, 'mp4'],
  ['https://a.test/clip.WEBM?v=3', null, 'webm'],
  ['https://a.test/media/123', 'video/mp4; codecs="avc1"', 'mp4'],
  ['https://a.test/media/123', null, 'format'],
  ['https://a.test/clip.mp4', 'video/webm', 'format'],
  ['https://a.test/clip.mp4', 'text/html', 'format'],
  ['https://a.test/clip.mov', null, 'mov'],
  ['https://a.test/song.mp3', 'audio/mpeg', 'mp3'],
  ['https://a.test/song.opus', null, 'ogg'],
  ['https://a.test/song.mp4', 'audio/mp4', 'm4a'],
  ['https://a.test/song.mp3', 'video/mp4', 'format'],
  ['https://a.test/clip.avi', null, 'format'],
  ['https://a.test/clip.ts', 'video/mp2t', 'format'],
  ['https://a.test/list.m3u8', null, 'segmented'],
  ['https://a.test/list', 'application/vnd.apple.mpegurl', 'segmented'],
  ['https://a.test/list.mpd', 'application/dash+xml', 'segmented'],
  ['blob:https://a.test/7f3c', null, 'stream'],
  ['data:video/mp4;base64,AAAA', null, 'stream'],
  ['file:///etc/clip.mp4', null, 'stream'],
  ['javascript:alert(1)//.mp4', null, 'stream'],
  ['', null, 'stream'],
  ['https://me:secret@a.test/clip.mp4', null, 'private-link'],
  ['https://a.test/clip.mp4?X-Amz-Signature=1f', null, 'private-link'],
  ['https://a.test/clip.mp4?Expires=9&Key-Pair-Id=K', null, 'private-link'],
  ['https://a.test/clip.mp4?access_token=1', null, 'private-link'],
  ['https://a.test/clip.mp4?design=1&tokens=2&position=4', null, 'mp4'],
])('judges %s declared as %s: %s', (url, type, expected) => {
  expect(verdict(url, type)).toBe(expected);
});

test('every format is known by its type and its first bytes, and by no other’s', () => {
  const heads: Record<string, string> = {
    mp4: '\0\0\0\x18ftypmp42\0\0\0\0',
    webm: '\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82\x84webm\x42\x87',
    mov: '\0\0\0\x14ftypqt  \0\0\0\0',
    mkv: '\x1a\x45\xdf\xa3\xa3\x42\x86\x81\x01\x42\x82\x88matroska',
    mp3: 'ID3\x03\0\0\0\0\0\0',
    m4a: '\0\0\0\x18ftypM4A \0\0\0\0',
    aac: '\xff\xf1\x4c\x80\0\0\0\0\0\0',
    ogg: 'OggS\0\x02\0\0\0\0',
    flac: 'fLaC\0\0\0\x22\0\0',
    wav: 'RIFF\0\0\0\0WAVEfmt ',
    weba: '\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82\x84webm\x42\x87',
  };
  const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  expect(Object.keys(heads).sort()).toEqual([...FORMATS].sort());
  // Families share a container, and a tag at the front of an AAC file looks like the one of an MP3.
  const alike = [
    ['mp4', 'mov', 'm4a'],
    ['webm', 'weba'],
    ['mp3', 'aac'],
  ];
  for (const [name, head] of Object.entries(heads))
    for (const format of FORMATS) {
      const expected =
        name === format || (name !== 'aac' && alike.some((a) => a.includes(name) && a.includes(format)));
      expect(factsOf(format).starts(bytes(head)), `${name} read as ${format}`).toBe(expected);
    }
  for (const format of FORMATS) {
    expect(factsOf(format).starts(bytes('<!doctype html><title>Sign in')), format).toBe(false);
    expect(factsOf(format).starts(new Uint8Array(0)), format).toBe(false);
    expect(factsOf(format).starts(new Uint8Array(64)), format).toBe(false);
    expect(factsOf(format).starts(new Uint8Array(64).fill(255)), format).toBe(false);
    expect(agrees(format, `${mimeOf(format)}; charset=x`), format).toBe(true);
    expect(agrees(format, 'text/html'), format).toBe(false);
    expect(agrees(format, 'application/octet-stream'), format).toBe(false);
    expect(agrees(format, null), format).toBe(false);
  }
  expect(factsOf('mp3').starts(bytes('\xff\xfb\x90\x64'))).toBe(true);
  expect(agrees('mp4', 'audio/mp4')).toBe(true);
  expect(agrees('mp4', 'video/webm')).toBe(false);
});

test('streaming is named only by a type or an address that says so', () => {
  expect(streamOf('https://a.test/live.m3u8?x=1', null)).toBe('hls');
  expect(streamOf('https://a.test/x', 'application/vnd.apple.mpegurl')).toBe('hls');
  expect(streamOf('https://a.test/film.mpd', null)).toBe('dash');
  expect(streamOf('https://a.test/x', 'application/dash+xml; x')).toBe('dash');
  expect(streamOf('blob:https://a.test/1', null)).toBeNull();
  expect(streamOf('https://a.test/clip.mp4', 'video/mp4')).toBeNull();
});

test.each([
  ['Harbour film', 'Harbour film.mp4'],
  ['Harbour film.mp4', 'Harbour film.mp4'],
  ['clip.exe', 'clip.exe.mp4'],
  ['../../etc/passwd', 'etc passwd.mp4'],
  ['C:\\Windows\\system32', 'C Windows system32.mp4'],
  ['/abs/path', 'abs path.mp4'],
  ['CON', 'Video CON.mp4'],
  ['nul.txt', 'Video nul.txt.mp4'],
  ['com1', 'Video com1.mp4'],
  ['Conference', 'Conference.mp4'],
  ['.hidden', 'hidden.mp4'],
  ['trailing. . ', 'trailing.mp4'],
  ['~temp %PATH%', 'temp PATH.mp4'],
  ['a\u202Egpj.exe', 'a gpj.exe.mp4'],
  ['line\nbreak\u0000', 'line break.mp4'],
  ['<img src=x onerror=1>', 'img src=x onerror=1.mp4'],
  ['Watch https://a.test/v?token=abc now', 'Watch now.mp4'],
  ['Café 東京', 'Café 東京.mp4'],
  ['...', 'Video.mp4'],
  ['', 'Video.mp4'],
  [null, 'Video.mp4'],
  ['\uD800', 'Video.mp4'],
])('names %j as %s', (wanted, expected) => {
  expect(safeName(wanted, 'mp4')).toBe(expected);
});

test('long names are cut between characters, and a plain name exists for any title', () => {
  for (const wanted of ['a'.repeat(999), '東'.repeat(300), '😀'.repeat(300), 'é '.repeat(300)]) {
    const name = safeName(wanted, 'webm');
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(155);
    expect(name).not.toMatch(/\p{Cs}/u);
    expect(safeName(name, 'webm')).toBe(name);
  }
  expect(safeName('Café 東京 live', 'mp4', true)).toBe('Cafe live.mp4');
  expect(safeName('東京', 'mp4', true)).toBe('Video.mp4');
});

const item = (change: Partial<ChromeItem> = {}): ChromeItem => ({
  state: 'in_progress',
  paused: false,
  danger: 'safe',
  canResume: false,
  filename: '',
  bytesReceived: 10,
  totalBytes: -1,
  startTime: 'then',
  ...change,
});

test("Chrome's record is restated, never improved", () => {
  expect(readItem(item())).toMatchObject({ status: 'in-progress', total: null, received: 10 });
  expect(readItem(item({ filename: '/d/address-part.mp4' }))).not.toHaveProperty('name');
  expect(readItem(item({ paused: true })).status).toBe('paused');
  expect(readItem(item({ danger: 'uncommon' })).status).toBe('attention');
  expect(readItem(item({ state: 'complete', filename: 'C:\\Users\\me\\Film (1).mp4' }))).toMatchObject({
    status: 'completed',
    name: 'Film (1).mp4',
  });
  const stopped = (error: string, canResume = false) =>
    readItem(item({ state: 'interrupted', error: error as ChromeItem['error'], canResume }));
  expect(stopped('USER_CANCELED')).toMatchObject({ status: 'cancelled', error: null });
  expect(stopped('NETWORK_FAILED', true)).toMatchObject({ status: 'interrupted', error: 'file-network' });
  expect(stopped('SERVER_BAD_CONTENT')).toMatchObject({ status: 'failed', error: 'file-unavailable' });
  expect(stopped('SERVER_CONTENT_LENGTH_MISMATCH', true).error).toBe('file-network');
  expect(stopped('SERVER_FORBIDDEN').error).toBe('file-refused');
  expect(stopped('FILE_NO_SPACE').error).toBe('file-disk');
});

const record = (key: string, change: Partial<DownloadRecord> = {}): DownloadRecord => ({
  key,
  chromeId: 1,
  chromeStart: 'then',
  name: `${key}.mp4`,
  format: 'mp4',
  status: 'completed',
  error: null,
  received: 5,
  total: 5,
  startedAt: 1_000_000_000_000,
  endedAt: null,
  source: 'https://private.test',
  ...change,
});
const DAY = 24 * 3600 * 1000;

test('history keeps no address or site, and is bounded by age and number', () => {
  const now = 1_000_000_000_000;
  const stored = serializeHistory([record('a')], now);
  expect(JSON.stringify(stored)).not.toMatch(/private|source/);
  expect(parseHistory(stored, now)).toMatchObject([{ key: 'a', source: null }]);
  expect(parseHistory(stored, now + 31 * DAY)).toEqual([]);
  const many = Array.from({ length: 150 }, (_, i) => record(`k${i}`, { startedAt: now - i }));
  expect(parseHistory(serializeHistory(many, now), now)).toHaveLength(HISTORY_LIMIT);
  const running = record('old', { status: 'in-progress', startedAt: now - 40 * DAY });
  expect(serializeHistory([running], now).items).toHaveLength(0);
  const boundary = record('boundary', { status: 'in-progress', startedAt: now - 30 * DAY });
  expect(serializeHistory([boundary], now).items).toHaveLength(1);
  expect(serializeHistory([boundary], now + 1).items).toHaveLength(0);
  expect(
    serializeHistory(
      many.map((d) => ({ ...d, status: 'in-progress' })),
      now,
    ).items,
  ).toHaveLength(HISTORY_LIMIT);
});

test('damaged or foreign history is dropped, entry by entry', () => {
  const good = serializeHistory([record('a')], 1_000_000_000_000);
  const damaged = { ...good, items: [...good.items, { key: 1 }, null, { ...good.items[0], url: 'x' }] };
  expect(parseHistory(damaged, 1_000_000_000_000)).toHaveLength(1);
  for (const raw of [undefined, null, 'x', {}, { version: 99, items: good.items }, { version: 1, items: 5 }])
    expect(parseHistory(raw, 0)).toEqual([]);
});

test('the queue is first come first served, and a file that waits is never written to disk', () => {
  const at = (key: string, status: DownloadRecord['status'], startedAt: number) =>
    ({
      key,
      chromeId: null,
      chromeStart: null,
      name: `${key}.mp4`,
      format: 'mp4',
      status,
      error: null,
      received: 0,
      total: null,
      startedAt,
      endedAt: null,
      source: null,
    }) satisfies DownloadRecord;
  const records = [
    at('c', 'queued', 4),
    at('b', 'queued', 3),
    at('a', 'preparing', 2),
    at('z', 'completed', 1),
  ];
  expect(['a', 'b', 'c', 'z'].map((key) => placeInQueue(records, key))).toEqual([null, 1, 2, null]);
  expect(serializeHistory(records, 10).items.map((i) => i.key)).toEqual(['a', 'z']);
});
