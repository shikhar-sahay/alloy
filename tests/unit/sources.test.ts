import { describe, expect, test } from 'vitest';
import { elementCapabilities, tabCapabilities } from '../../src/core/capabilities.ts';
import { ALL_SITES, artworkUrl, webOrigin } from '../../src/core/model.ts';
import { listSources, nowPlaying, positionAt, seekPosition } from '../../src/core/sources.ts';
import { element, frame, state, tab } from '../support.ts';

test('seek targets use real ranges, including a moving window and a gap', () => {
  const ranges = [
    { start: 100, end: 120 },
    { start: 130, end: 180 },
  ];
  expect(seekPosition(ranges, 50)).toBe(100);
  expect(seekPosition(ranges, 100.1)).toBe(100.1);
  expect(seekPosition(ranges, 127)).toBe(130);
  expect(seekPosition(ranges, 200)).toBe(180);
  expect(seekPosition([], 5)).toBeNull();
});

test('artwork restricts the initial URL to HTTPS without credentials on the media origin', () => {
  expect(artworkUrl('/cover.png', 'https://a.test')).toBe('https://a.test/cover.png');
  for (const url of [
    'https://b.test/cover.png',
    'https://name:secret@a.test/cover.png',
    'http://a.test/cover.png',
    'data:image/png,cover',
  ]) {
    expect(artworkUrl(url, 'https://a.test')).toBeNull();
  }
  expect(artworkUrl('/cover.png', null)).toBeNull();
});

describe('element capabilities', () => {
  const status = (e: Parameters<typeof element>[0]) => {
    const can = elementCapabilities(element(e));
    return Object.fromEntries(Object.entries(can).map(([k, v]) => [k, v.status]));
  };

  test('an ordinary video supports everything but missing subtitles', () => {
    expect(status({ kind: 'video', pip: 'available' })).toEqual({
      play: 'supported',
      pause: 'supported',
      seek: 'supported',
      rate: 'supported',
      pip: 'supported',
      subtitles: 'unsupported',
    });
  });

  test('a live stream plays but cannot be seeked', () => {
    expect(status({ duration: null, seekable: [] })).toMatchObject({
      play: 'supported',
      seek: 'unsupported',
    });
  });

  test('loading, empty and broken players are told apart', () => {
    expect(status({ ready: false, duration: null, seekable: [] }).seek).toBe('unavailable');
    expect(status({ hasSource: false }).play).toBe('unavailable');
    expect(status({ errorCode: 4 }).play).toBe('error');
  });

  test('a site can switch Picture-in-Picture off', () => {
    expect(status({ kind: 'video', pip: 'disabled' }).pip).toBe('unsupported');
  });

  test('every limit comes with a reason', () => {
    for (const e of [
      element({ errorCode: 4 }),
      element({ hasSource: false }),
      element({ duration: null, seekable: [] }),
    ]) {
      for (const c of Object.values(elementCapabilities(e)))
        if (c.status !== 'supported') expect(c.reason).toBeTruthy();
    }
  });
});

describe('tab capabilities', () => {
  const session = { tabId: 1, origin: 'https://a.test', status: 'active', volume: 1, muted: false } as const;

  test('capture needs the user, then unlocks processing', () => {
    expect(tabCapabilities(tab(1), undefined, []).capture.status).toBe('activation-required');
    expect(tabCapabilities(tab(1), undefined, ALL_SITES).capture.status).toBe('activation-required');
    expect(tabCapabilities(tab(1), session, [])).toMatchObject({
      capture: { status: 'supported' },
      processing: { status: 'supported' },
    });
  });

  test('a hidden tab needs permission, unless all sites are already allowed', () => {
    const hidden = tab(1, { origin: null });
    expect(tabCapabilities(hidden, undefined, []).discovery.status).toBe('permission-required');
    expect(tabCapabilities(hidden, undefined, ALL_SITES).discovery.status).toBe('unsupported');
  });
});

describe('source list', () => {
  test('audio without a player can be captured but not played or paused', () => {
    const [source] = listSources(state({ tabs: [tab(1, { audible: true })] }));
    expect(source).toMatchObject({ playing: true, players: [] });
    expect(source?.can.capture.status).toBe('activation-required');
  });

  test('playing sources come first, then managed ones, then the most recent', () => {
    const s = state({
      tabs: [
        tab(1, { activeAt: 5, frames: [frame([element({ paused: true })])] }),
        tab(2, { activeAt: 9, frames: [frame([element({ paused: true })])] }),
        tab(3, { frames: [frame([element({ paused: true })])] }),
        tab(4, { frames: [frame([element({ paused: false })])] }),
      ],
      sessions: [{ tabId: 3, origin: 'https://a.test', status: 'active', volume: 1, muted: false }],
    });
    expect(listSources(s).map((x) => x.tabId)).toEqual([4, 3, 2, 1]);
  });

  test('silent tabs without media are left out', () => {
    expect(
      listSources(state({ tabs: [tab(1), tab(2, { frames: [frame([element({ hasSource: false })])] })] })),
    ).toEqual([]);
  });

  test('the main player is the one playing out loud', () => {
    const frames = [
      frame([
        element({ mediaId: 'm1', paused: true }),
        element({ mediaId: 'm2', paused: false, muted: true }),
        element({ mediaId: 'm3', paused: false }),
      ]),
    ];
    const [source] = listSources(state({ tabs: [tab(1, { frames })] }));
    expect(source?.players.map((p) => p.target.mediaId)).toEqual(['m3', 'm2', 'm1']);
  });

  test('now playing prefers something it can control', () => {
    const sources = listSources(
      state({ tabs: [tab(1, { audible: true }), tab(2, { frames: [frame([element({ paused: true })])] })] }),
    );
    expect(nowPlaying(sources)?.tabId).toBe(2);
    expect(nowPlaying([])).toBeNull();
  });

  test('a managed tab reports the mute that is really in effect', () => {
    const s = state({
      tabs: [tab(1, { audible: true, muted: false })],
      sessions: [{ tabId: 1, origin: 'https://a.test', status: 'active', volume: 1, muted: true }],
    });
    expect(listSources(s)[0]?.muted).toBe(true);
  });
});

test('position advances with the rate while playing and stops at the end', () => {
  const e = element({ paused: false, time: 10, at: 1000, rate: 2, duration: 20 });
  expect(positionAt(e, 3000)).toBe(14);
  expect(positionAt(e, 60_000)).toBe(20);
  expect(positionAt({ ...e, paused: true }, 3000)).toBe(10);
  expect(positionAt(e, 0)).toBe(10);
});

test.each([
  ['https://a.test/x?y', 'https://a.test'],
  ['http://localhost:81/', 'http://localhost:81'],
  ['chrome://version', null],
  ['file:///etc/hosts', null],
  ['nonsense', null],
  [undefined, null],
])('web origin of %s', (url, expected) => {
  expect(webOrigin(url)).toBe(expected);
});
