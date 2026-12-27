import { expect, test } from 'vitest';
import type { ElementState } from '../../src/core/model.ts';
import { listResources, matches } from '../../src/core/resources.ts';
import { listSources } from '../../src/core/sources.ts';
import type { TrackInfo } from '../../src/core/timedtext.ts';
import { element, frame, state, tab } from '../support.ts';

const file = (change: object = {}) => ({
  fileId: 'f1',
  format: 'mp4' as const,
  current: true,
  label: null,
  width: 320,
  height: 180,
  ...change,
});
const track = (change: Partial<TrackInfo> = {}): TrackInfo => ({
  trackId: 't1',
  kind: 'subtitles',
  language: 'en',
  label: null,
  showing: false,
  state: 'ready',
  cues: 3,
  origin: 'page',
  ...change,
});
const list = (elements: Partial<ElementState>[], change: object = {}) =>
  listResources(
    listSources(
      state({
        tabs: [
          tab(1, {
            title: 'Bay',
            frames: [frame(elements.map((e, i) => element({ mediaId: `m${i}`, hasSource: true, ...e })))],
            ...change,
          }),
        ],
      }),
    ),
  );
const saving = (files: ReturnType<typeof file>[], change: object = {}) => ({
  saving: { block: null, stream: null, files, ...change } as ElementState['saving'],
});

test('each thing a player reports is listed once, in the category it belongs to', () => {
  const found = list([
    { kind: 'video', ...saving([file()]), textTracks: [track(), track({ trackId: 't2', kind: 'metadata' })] },
    { kind: 'audio', ...saving([file({ format: 'mp3' })]) },
    { kind: 'video', ...saving([file({ format: 'mp3' })]) },
    { kind: 'video', ...saving([], { block: 'stream', stream: 'dash' }) },
    { kind: 'video', ...saving([], { block: 'protected' }) },
    { kind: 'video', ...saving([], { block: 'nothing' }) },
  ]);
  expect(found.map((r) => r.category).sort()).toEqual(['audio', 'audio', 'stream', 'text', 'video', 'video']);
  expect(new Set(found.map((r) => r.key)).size).toBe(found.length);
  expect(found.find((r) => r.category === 'stream')?.can.reason).toMatch(/DASH/);
  // Being listed is not being allowed.
  expect(found.filter((r) => r.can.status === 'supported')).toHaveLength(4);
});

test('text follows the rules for text, and a file the user opened is not a find', () => {
  const [, text] = list([
    { kind: 'video', ...saving([file()]), textTracks: [track()], textBlock: 'protected' },
  ]);
  expect(text?.can.reason).toMatch(/protected/);
  expect(
    list([{ kind: 'video', textTracks: [track({ origin: 'file' })] }]).filter((r) => r.category === 'text'),
  ).toEqual([]);
  const empty = list([{ kind: 'video', textTracks: [track({ cues: 0 })] }]).find(
    (r) => r.category === 'text',
  );
  expect(empty?.can.reason).toMatch(/empty/);
  expect(
    list([{ kind: 'video', ...saving([file()]), textTracks: [track()] }], { incognito: true }).map(
      (r) => r.can.status,
    ),
  ).toEqual(['unsupported', 'unsupported']);
});

test('search needs every word, in any order, and the filters narrow it', () => {
  const [r] = list([{ kind: 'video', ...saving([file(), file({ fileId: 'f2', label: '720p' })]) }]);
  if (!r) throw new Error('nothing listed');
  const all = { words: '', only: 'all', tabId: null } as const;
  for (const words of ['', '  ', 'bay', 'BAY mp4', 'mp4 bay', '720p', 'ba'])
    expect(matches(r, { ...all, words }), words).toBe(true);
  for (const words of ['bays', 'bay webm']) expect(matches(r, { ...all, words }), words).toBe(false);
  expect(matches(r, { ...all, words: 'german' }, 'German')).toBe(true);
  expect(matches(r, { ...all, only: 'tab', tabId: 1 })).toBe(true);
  expect(matches(r, { ...all, only: 'tab', tabId: 2 })).toBe(false);
  expect(matches({ ...r, can: { status: 'unsupported', reason: '' } }, { ...all, only: 'ready' })).toBe(
    false,
  );
});
