import { describe, expect, test } from 'vitest';
import { bookmarkCapability, elementCapabilities } from '../../src/core/capabilities.ts';
import {
  EMPTY_PLAYBACK,
  fitsBookmark,
  isLook,
  isUsableRange,
  lookStyle,
  MAX_BOOKMARKS,
  pageAddress,
  parsePlayback,
  PLAIN,
  serializePlayback,
  type Bookmark,
} from '../../src/core/playback.ts';
import { isSettingsPatch } from '../../src/core/settings.ts';
import { positionAt } from '../../src/core/sources.ts';
import { formatMoment, parseMoment } from '../../src/ui/copy.ts';
import { element, tab } from '../support.ts';

const bookmark = (change: Partial<Bookmark> = {}): Bookmark => ({
  id: 'b1',
  address: 'https://a.test/watch',
  title: 'Film',
  kind: 'video',
  time: 12,
  duration: 100,
  savedAt: 1,
  ...change,
});

test('a range needs order, half a second, and one stretch that can be reached', () => {
  const seekable = [
    { start: 0, end: 50 },
    { start: 60, end: 100 },
  ];
  expect(isUsableRange({ start: 1, end: 1.5 }, seekable)).toBe(true);
  expect(isUsableRange({ start: 60, end: 100 }, seekable)).toBe(true);
  for (const [start, end] of [
    [1, 1.4],
    [5, 1],
    [40, 70],
    [90, 101],
    [-1, 5],
    [Number.NaN, 5],
    [1, Infinity],
  ] as const)
    expect(isUsableRange({ start, end }, seekable), `${start} to ${end}`).toBe(false);
  expect(isUsableRange({ start: 1, end: 5 }, [])).toBe(false);
});

test('the position of a repeated part goes round without a report for each time', () => {
  const e = element({ paused: false, time: 11, at: 0, rate: 2, range: { start: 10, end: 14, on: true } });
  expect(positionAt(e, 1000)).toBe(13);
  expect(positionAt(e, 2000)).toBe(11);
  // Past the end on purpose, or with the range off, playback simply goes on.
  expect(positionAt({ ...e, time: 20 }, 1000)).toBe(22);
  expect(positionAt({ ...e, range: { start: 10, end: 14, on: false } }, 2000)).toBe(15);
});

describe('the look of a picture', () => {
  const none = { filter: 'none', transform: 'none' };
  const size = { width: 640, height: 360 };

  test('changes nothing that was not asked for', () => {
    expect(lookStyle(PLAIN, { filter: 'blur(1px)', transform: 'scale(2)' }, size)).toEqual({
      filter: null,
      transform: null,
    });
    expect(lookStyle({ ...PLAIN, contrast: 1.2 }, none, size)).toEqual({
      filter: 'contrast(1.2)',
      transform: null,
    });
  });

  test('builds on the site’s own style and fits a picture on its side', () => {
    expect(
      lookStyle(
        { ...PLAIN, saturation: 0, rotation: 90, mirror: true },
        { filter: 'blur(1px)', transform: 'matrix(1, 0, 0, 1, 20, 0)' },
        size,
      ),
    ).toEqual({
      filter: 'blur(1px) saturate(0)',
      transform: 'matrix(1, 0, 0, 1, 20, 0) rotate(90deg) scale(0.5625) scaleX(-1)',
    });
    // A player with no size yet cannot be fitted, and must not disappear.
    expect(lookStyle({ ...PLAIN, rotation: 90 }, none, { width: 0, height: 0 }).transform).toBe(
      'rotate(90deg)',
    );
    expect(lookStyle({ ...PLAIN, rotation: 180 }, none, size).transform).toBe('rotate(180deg)');
  });

  test('refuses values outside its range', () => {
    expect(isLook(PLAIN)).toBe(true);
    for (const change of [{ brightness: 0 }, { contrast: 9 }, { saturation: Number.NaN }, { rotation: 45 }])
      expect(isLook({ ...PLAIN, ...change })).toBe(false);
  });
});

describe('the address kept with a bookmark', () => {
  test('says which page it is, whatever the order and the extras', () => {
    expect(pageAddress('https://a.test/watch?v=dQw4&list=PL1&t=90s&utm_source=mail&fbclid=x#at')).toBe(
      'https://a.test/watch',
    );
    expect(pageAddress('https://a.test/watch?list=PL1&v=dQw4')).toBe(
      pageAddress('https://a.test/watch?v=dQw4&list=PL1'),
    );
  });

  test('never holds a sign-in, a person or a secret', () => {
    const secrets = [
      'access_token=1',
      'X-Amz-Signature=1',
      'sessionId=1',
      'apikey=1',
      'email=me%40a.test',
      'code=1',
      'state=1',
      'password=1',
      'inviteCode=1',
      `v=${'a'.repeat(65)}`,
      'next=https%3A%2F%2Fb.test%2F%3Ftoken%3D1',
    ];
    expect(pageAddress(`https://name:secret@a.test/x?${secrets.join('&')}`)).toBe('https://a.test/x');
  });

  test('is only ever a web page', () => {
    for (const url of [
      'javascript:alert(1)',
      'chrome://settings',
      'file:///etc/passwd',
      'data:,x',
      '',
      undefined,
    ])
      expect(pageAddress(url)).toBeNull();
    expect(pageAddress(`https://a.test/${'x'.repeat(1000)}`)).toBeNull();
  });
});

test('a player can be offered for selection when its kind and seekable range fit', () => {
  const e = { kind: 'video' as const, duration: 100, seekable: [{ start: 0, end: 100 }] };
  expect(fitsBookmark(bookmark(), { ...e, duration: 100.9 })).toBe(true);
  expect(fitsBookmark(bookmark(), { ...e, duration: 101.1 })).toBe(true);
  expect(fitsBookmark(bookmark(), { ...e, duration: null })).toBe(false);
  expect(fitsBookmark(bookmark(), { ...e, kind: 'audio' })).toBe(false);
  expect(fitsBookmark(bookmark(), { ...e, seekable: [{ start: 20, end: 100 }] })).toBe(false);
});

test('stored playback keeps whole records, drops the rest, and stays within its limits', () => {
  const site = { origin: 'https://a.test', rate: 1.5, pitch: true, look: null };
  const whole = { sites: [site], bookmarks: [bookmark()] };
  expect(parsePlayback(JSON.parse(JSON.stringify(serializePlayback(whole))))).toEqual(whole);
  for (const raw of [null, 'x', [], {}, { version: 3, ...whole }])
    expect(parsePlayback(raw)).toEqual(EMPTY_PLAYBACK);
  const damaged = parsePlayback({
    version: 1,
    sites: [
      site,
      site,
      { ...site, origin: 'https://b.test', rate: 99 },
      { ...site, origin: 'https://c.test', rate: null },
    ],
    bookmarks: [
      bookmark(),
      bookmark(),
      bookmark({ id: 'late', time: 101 }),
      bookmark({ id: 'script', address: 'javascript:alert(1)' }),
      bookmark({ id: 'secret', address: 'https://a.test/?token=1' }),
      { ...bookmark({ id: 'extra' }), history: true },
    ],
  });
  expect(damaged).toEqual({
    ...whole,
    bookmarks: [...whole.bookmarks, bookmark({ id: 'secret', address: 'https://a.test/' })],
  });
  const many = Array.from({ length: MAX_BOOKMARKS + 5 }, (_, i) => bookmark({ id: `b${i}` }));
  expect(parsePlayback({ version: 1, sites: [], bookmarks: many }).bookmarks).toHaveLength(MAX_BOOKMARKS);
});

test('what an audio player, a live stream and an Incognito tab cannot do has a reason', () => {
  const audio = elementCapabilities(element({ kind: 'audio' }));
  expect([audio.frame.status, audio.look.status, audio.range.status]).toEqual([
    'unsupported',
    'unsupported',
    'supported',
  ]);
  const live = element({ kind: 'video', duration: null, seekable: [{ start: 100, end: 160 }] });
  expect(elementCapabilities(live)).toMatchObject({
    loop: { status: 'unsupported' },
    range: { status: 'supported' },
  });
  expect(bookmarkCapability(live, tab(1)).reason).toMatch(/live/);
  expect(bookmarkCapability(element(), tab(1)).status).toBe('supported');
  expect(bookmarkCapability(element(), tab(1, { incognito: true })).reason).toMatch(/Incognito/);
});

test('times are read as they are written', () => {
  for (const [text, seconds] of [
    ['1:02:03.4', 3723.4],
    ['0:59.9', 59.9],
    ['90', 90],
    ['90,5', 90.5],
  ] as const)
    expect(parseMoment(text)).toBeCloseTo(seconds, 5);
  for (const text of ['', '1:60', '1:75:00', '-1', 'abc', '1:2:3:4']) expect(parseMoment(text)).toBeNull();
  expect(formatMoment(59.96)).toBe('1:00.0');
  expect(formatMoment(3723.4)).toBe('1:02:03.4');
  expect(formatMoment(1.0417, 3)).toBe('0:01.042');
});

test('saved speeds are few and within range', () => {
  expect(isSettingsPatch({ speeds: [1.35, 16] })).toBe(true);
  expect(isSettingsPatch({ speeds: [0.05] })).toBe(false);
  expect(isSettingsPatch({ speeds: Array.from({ length: 9 }, () => 1.1) })).toBe(false);
});
