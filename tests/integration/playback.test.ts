import { beforeEach, expect, test, vi } from 'vitest';
import type { AlloyState, ElementState } from '../../src/core/model.ts';
import { MAX_BOOKMARKS, type Bookmark, type PlaybackLibrary } from '../../src/core/playback.ts';
import { element } from '../support.ts';
import { createChrome, ID } from './fake-chrome.ts';

let fake: ReturnType<typeof createChrome>;
/** Everything the page agent was asked to do, other than to report. */
let asked: unknown[][];
let player: ElementState;

async function startWorker() {
  fake.endWorker();
  vi.resetModules();
  await import('../../src/background/index.ts');
}

const report = () => ({
  observedAt: performance.timeOrigin + performance.now(),
  title: 'Film',
  artist: null,
  artwork: null,
  elements: [player],
  tracks: { previous: false, next: false },
});

beforeEach(async () => {
  fake = createChrome();
  vi.stubGlobal('chrome', fake.chrome);
  fake.grant(['https://*/*', 'http://*/*']);
  asked = [];
  player = element({ kind: 'video', time: 12.5 });
  fake.answer((_, args) => {
    if (args.length === 0) return report();
    asked.push(args);
    return { ok: true, changed: true, report: report() };
  });
  await startWorker();
});

const kept = () => fake.local.data.playback as (PlaybackLibrary & { version: number }) | undefined;
const state = () => fake.session.data.state as AlloyState;
const target = { tabId: 1, documentId: 'D1-0', mediaId: 'm1' };
async function open(url = 'https://a.test/watch?v=1&token=secret', change = {}) {
  fake.addTab(1, { url, ...change });
  fake.setReport(1, [report()]);
  await fake.send('state.refresh');
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 20));

test('a bookmark holds what the player and the browser say at that moment, and nothing personal', async () => {
  await open();
  player = { ...player, time: 42.25 };
  expect(await fake.send('bookmark.add', { target, address: 'https://a.test/watch' })).toMatchObject({
    ok: true,
  });
  expect(kept()).toMatchObject({
    version: 2,
    bookmarks: [
      { address: 'https://a.test/watch', title: 'Film', time: 42.25, duration: 100, kind: 'video' },
    ],
  });
  expect(JSON.stringify(kept())).not.toContain('secret');
});

test('nothing is kept from Incognito, a live stream, or a page that moved on in between', async () => {
  await open(undefined, { incognito: true });
  expect(await fake.send('bookmark.add', { target, address: 'https://a.test/watch' })).toMatchObject({
    code: 'bookmark-incognito',
  });
  expect(await fake.send('playback.keep', { target, part: 'speed' })).toMatchObject({
    code: 'incognito-site',
  });
  fake.tab(1).incognito = false;
  player = { ...player, duration: null };
  expect(await fake.send('bookmark.add', { target, address: 'https://a.test/watch' })).toMatchObject({
    code: 'unsupported',
  });
  player = { ...player, duration: 100 };
  fake.answer((_, args) => {
    // The site shows its next video while Alloy looks at this one.
    fake.tab(1).url = 'https://a.test/watch?v=2';
    return args.length === 0 ? report() : null;
  });
  expect(await fake.send('bookmark.add', { target, address: 'https://a.test/watch' })).toMatchObject({
    code: 'site-changed',
  });
  expect(kept()?.bookmarks ?? []).toEqual([]);
});

test('a full list refuses, and never drops an old bookmark to make room', async () => {
  await open();
  const old: Bookmark[] = Array.from({ length: MAX_BOOKMARKS }, (_, i) => ({
    id: `b${i}`,
    address: 'https://a.test/x',
    title: 'Old',
    kind: 'video',
    time: 1,
    duration: 2,
    savedAt: 1,
  }));
  fake.local.data.playback = { version: 1, sites: [], bookmarks: old };
  expect(await fake.send('bookmark.add', { target, address: 'https://a.test/watch' })).toMatchObject({
    code: 'too-many',
  });
  expect(kept()?.bookmarks).toEqual(old);
});

test('what a newer version wrote is not overwritten', async () => {
  await open();
  const newer = { version: 3, shelves: ['mine'] };
  fake.local.data.playback = newer;
  expect(await fake.send('bookmark.add', { target, address: 'https://a.test/watch' })).toMatchObject({
    ok: false,
  });
  expect(fake.local.data.playback).toEqual(newer);
});

test('requests made at once are all kept', async () => {
  await open();
  await Promise.all([
    fake.send('bookmark.add', { target, address: 'https://a.test/watch' }),
    fake.send('playback.keep', { target, part: 'speed' }),
    fake.send('bookmark.add', { target, address: 'https://a.test/watch' }),
    fake.send('settings.update', { theme: 'light' }),
  ]);
  expect(kept()?.bookmarks).toHaveLength(2);
  expect(kept()?.sites).toEqual([{ origin: 'https://a.test', rate: 1, pitch: true, look: null }]);
  expect(fake.local.data.settings).toMatchObject({ theme: 'light' });
});

test('speed and picture of a site are kept and forgotten apart', async () => {
  await open();
  player = {
    ...player,
    rate: 1.75,
    look: { brightness: 1.2, contrast: 1, saturation: 1, rotation: 0, mirror: false },
  };
  await fake.send('playback.keep', { target, part: 'speed' });
  expect(kept()?.sites[0]).toMatchObject({ rate: 1.75, look: null });
  await fake.send('playback.keep', { target, part: 'look' });
  expect(kept()?.sites[0]).toMatchObject({ rate: 1.75, look: { brightness: 1.2 } });
  await fake.send('playback.forget', { origin: 'https://a.test', part: 'speed' });
  expect(kept()?.sites[0]).toMatchObject({ rate: null, look: { brightness: 1.2 } });
  await fake.send('playback.forget', { origin: 'https://a.test', part: 'look' });
  expect(kept()?.sites).toEqual([]);
});

test('reset forgets sites and leaves bookmarks, which are the user’s own work', async () => {
  await open();
  await fake.send('bookmark.add', { target, address: 'https://a.test/watch' });
  await fake.send('playback.keep', { target, part: 'speed' });
  await fake.send('settings.reset');
  expect(kept()).toMatchObject({ sites: [], bookmarks: [{ title: 'Film' }] });
});

test('a new player gets its site’s settings once, also across a restart of the worker', async () => {
  fake.local.data.playback = {
    version: 1,
    sites: [{ origin: 'https://a.test', rate: 1.5, pitch: true, look: null }],
    bookmarks: [],
  };
  await open();
  const profile = [
    'm1',
    { action: 'profile', profile: { rate: 1.5, pitch: true, look: null } },
    'https://a.test',
  ];
  await vi.waitFor(() => expect(asked).toEqual([profile]));
  await fake.send('state.refresh');
  await startWorker();
  await fake.send('state.refresh');
  await quiet();
  expect(asked).toHaveLength(1);
  // The next video in the same page is a new player.
  player = { ...player, mediaId: 'm2' };
  fake.setReport(1, [report()]);
  await fake.send('state.refresh');
  await vi.waitFor(() => expect(asked).toHaveLength(2));
});

test('a page that lost its access is told to put everything back, and no other is', async () => {
  await open();
  fake.addTab(2, { audible: true });
  await fake.send('state.refresh');
  fake.revoke();
  await vi.waitFor(() =>
    expect(fake.chrome.tabs.sendMessage).toHaveBeenCalledWith(1, { to: 'agent', type: 'release' }),
  );
  expect(fake.chrome.tabs.sendMessage).toHaveBeenCalledTimes(1);
});

test('there is one floating window, however often it is asked for', async () => {
  await open();
  fake.addTab(2);
  await Promise.all([fake.send('floating.open', { tabId: 1 }), fake.send('floating.open', { tabId: 1 })]);
  await startWorker();
  await fake.send('floating.open', { tabId: 2 });
  expect(fake.chrome.windows.create).toHaveBeenCalledTimes(1);
  expect(fake.pages.map((p) => p.documentUrl)).toEqual([`chrome-extension://${ID}/floating.html?tab=2`]);
  expect(await fake.send('floating.open', { tabId: 9 })).toMatchObject({ code: 'stale-target' });
});

test('of two bookmarks opened quickly, the late answer of the first does not replace the second', async () => {
  await open('https://a.test/x');
  fake.local.data.playback = {
    version: 1,
    sites: [],
    bookmarks: ['b1', 'b2'].map((id) => ({
      id,
      address: 'https://a.test/x',
      title: id,
      kind: 'video',
      time: 5,
      duration: 100,
      savedAt: 1,
    })),
  };
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let first = true;
  const execute = fake.chrome.scripting.executeScript;
  vi.spyOn(fake.chrome.scripting, 'executeScript').mockImplementation(async (request) => {
    if (first && !request.files && !request.target.documentIds) {
      first = false;
      await held;
    }
    return execute(request);
  });
  const slow = fake.send('bookmark.open', { id: 'b1' });
  await vi.waitFor(() => expect(first).toBe(false));
  await quiet();
  await fake.send('bookmark.open', { id: 'b2' });
  release();
  await slow;
  expect(state().jump).toMatchObject({ bookmarkId: 'b2', status: 'choose' });
});

test('a replacement with the same duration requires selection, and a stale choice cannot seek', async () => {
  await open();
  const address = 'https://a.test/watch';
  await fake.send('bookmark.add', { target, address });
  const id = kept()?.bookmarks[0]?.id;
  if (!id) throw new Error('Bookmark was not saved');
  player = { ...player, mediaId: 'm2' };
  fake.setReport(1, [report()]);
  await fake.send('bookmark.open', { id });
  const jump = state().jump;
  expect(jump).toMatchObject({ status: 'choose', choices: [{ ...target, mediaId: 'm2' }] });
  expect(asked.filter((args) => args.includes('seek-exact'))).toHaveLength(0);
  const choice = jump?.choices?.[0];
  if (!jump || !choice) throw new Error('Replacement was not offered for selection');
  expect(await fake.send('bookmark.select', { operation: 'obsolete', target: choice })).toMatchObject({
    code: 'cancelled',
  });
  expect(await fake.send('bookmark.select', { operation: jump.operation, target: choice })).toMatchObject({
    ok: true,
  });
  expect(asked.filter((args) => args.includes('seek-exact'))).toHaveLength(1);
});

test('timestamp navigation discards a request superseded while sampling the player', async () => {
  await open();
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let sampled = false;
  fake.answer(async (_, args) => {
    if (!args.length) {
      if (!sampled) {
        sampled = true;
        await delayed;
      }
      return report();
    }
    asked.push(args);
    return { ok: true, changed: true, report: report() };
  });
  const earlier = fake.send('media.command', { target, action: 'seek-exact', value: 3 });
  await vi.waitFor(() => expect(sampled).toBe(true));
  try {
    expect(await fake.send('media.command', { target, action: 'seek-exact', value: 5 })).toMatchObject({
      ok: true,
    });
  } finally {
    release();
  }
  expect(await earlier).toMatchObject({ code: 'cancelled' });
  expect(asked).toEqual([['m1', 'seek-exact', 5]]);
});

test('reset invalidates a remembered profile while its storage read is delayed', async () => {
  fake.local.data.playback = {
    version: 2,
    sites: [{ origin: 'https://a.test', rate: 1.5, pitch: true, look: null }],
    bookmarks: [],
  };
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reading = false;
  const get = fake.local.get;
  vi.spyOn(fake.local, 'get').mockImplementation(async (key) => {
    const snapshot = await get(key);
    if (key === 'playback' && !reading) {
      reading = true;
      await delayed;
    }
    return snapshot;
  });
  await open();
  await vi.waitFor(() => expect(reading).toBe(true));
  try {
    expect(await fake.send('settings.reset')).toMatchObject({ ok: true });
  } finally {
    release();
  }
  await quiet();
  expect(kept()?.sites).toEqual([]);
  expect(asked).toEqual([]);
});

test('installation migration rewrites legacy addresses without dropping useful records', async () => {
  fake.local.data.playback = {
    version: 1,
    sites: [],
    bookmarks: [
      {
        id: 'legacy',
        address: 'https://name:secret@a.test/private/record?grant=old&grant=next%40mail#private',
        title: 'Keep this title',
        kind: 'video',
        time: 2,
        duration: 4,
        savedAt: 1,
      },
    ],
  };
  fake.chrome.runtime.onInstalled.emit();
  await vi.waitFor(() =>
    expect(kept()).toMatchObject({
      version: 2,
      bookmarks: [
        { id: 'legacy', address: 'https://a.test/private/record', title: 'Keep this title', time: 2 },
      ],
    }),
  );
  expect(JSON.stringify(kept())).not.toMatch(/grant|secret|#private/);
});

test('malformed and foreign requests reach neither the page nor the store', async () => {
  await open();
  for (const [type, params] of [
    ['media.range', { target, range: { start: 1, end: 'x', on: true } }],
    [
      'media.look',
      { target, look: { brightness: 99, contrast: 1, saturation: 1, rotation: 0, mirror: false } },
    ],
    ['media.command', { target, action: 'mark-start', value: Infinity }],
    ['playback.keep', { target, part: 'everything' }],
    ['bookmark.add', { target, time: 5 }],
  ] as const)
    expect(await fake.send(type, params), type).toMatchObject({ code: 'invalid-message' });
  for (const type of ['bookmark.add', 'media.look', 'floating.open'])
    expect(await fake.send(type, { target }, 'offscreen.html'), type).toMatchObject({ code: 'not-allowed' });
  expect(asked).toEqual([]);
  expect(kept()).toBeUndefined();
});
