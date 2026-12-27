import { expect, test } from 'vitest';
import { activity, groupScope, listSources } from '../../src/core/sources.ts';
import type { AlloyState, ElementState } from '../../src/core/model.ts';
import { element, frame, state, tab } from '../support.ts';

const playing = (id = 'm1') => element({ mediaId: id, paused: false });
const scopeOf = (s: AlloyState) => groupScope(s, listSources(s));

test('pausing reaches every playing player, playing reaches one per silent tab', () => {
  const s = state({
    tabs: [
      tab(1, { frames: [frame([playing('a'), playing('b'), element({ mediaId: 'c' })])] }),
      tab(2, { frames: [frame([element({ mediaId: 'd', activeAt: 5 }), element({ mediaId: 'e' })])] }),
      tab(3, { audible: true, origin: null, title: null }),
      tab(4, { frames: [frame([element({ errorCode: 4 })])] }),
    ],
  });
  const scope = scopeOf(s);
  expect(scope.pause.map((t) => t.mediaId).sort()).toEqual(['a', 'b']);
  expect(scope.play.map((t) => t.mediaId)).toEqual(['d']);
  expect(scope.unreachable.map((x) => x.tabId)).toEqual([3]);
});

test('only players the group paused, and that are still paused, are offered for resuming', () => {
  const target = (tabId: number, mediaId: string, documentId = 'D1') => ({ tabId, documentId, mediaId });
  const s = state({
    tabs: [
      tab(1, { frames: [frame([element({ mediaId: 'a' })])] }),
      tab(2, { frames: [frame([playing('b')])] }),
      tab(3, { frames: [frame([element({ mediaId: 'c' })])] }),
    ],
    pausedTogether: [target(1, 'a'), target(2, 'b'), target(3, 'c', 'old document')],
  });
  expect(scopeOf(s).resume).toEqual([target(1, 'a')]);
});

test('unmuting is offered only for tabs the group muted', () => {
  const s = state({
    tabs: [
      tab(1, { audible: true, muted: true }),
      tab(2, { audible: true, muted: true }),
      tab(3, { audible: true }),
    ],
    mutedTogether: [2],
  });
  expect(scopeOf(s)).toMatchObject({ mute: [3], unmute: [2] });
});

test('activity is the reported state, in one word', () => {
  const of = (change: Partial<ElementState>) => {
    const [source] = listSources(state({ tabs: [tab(1, { frames: [frame([element(change)])] })] }));
    return source && activity(source);
  };
  expect(of({ paused: false })).toBe('playing');
  expect(of({ paused: false, advancing: false })).toBe('loading');
  expect(of({ ready: false })).toBe('loading');
  expect(of({})).toBe('paused');
  expect(of({ paused: false, ended: true })).toBe('ended');
  expect(of({ errorCode: 2 })).toBe('error');
  const bare = (change: object) => {
    const [source] = listSources(state({ tabs: [tab(1, { audible: true, ...change })] }));
    return source && activity(source);
  };
  expect(bare({})).toBe('audible');
  expect(bare({ origin: null })).toBe('hidden');
});

test('saving is refused in Incognito, and otherwise explained by what the page reported', () => {
  const files = [{ fileId: 'f1', format: 'mp4' as const, current: true, label: null, width: 2, height: 2 }];
  const can = (change: Partial<ElementState>, incognito = false) =>
    listSources(state({ tabs: [tab(1, { incognito, frames: [frame([element(change)])] })] }))[0]?.players[0]
      ?.can.save;
  expect(can({ saving: { block: null, stream: null, files } })?.status).toBe('supported');
  expect(can({ saving: { block: null, stream: null, files } }, true)?.reason).toMatch(/Incognito/);
  expect(can({ saving: { block: 'protected', stream: null, files: [] } })?.reason).toMatch(/protected/);
  expect(can({ saving: { block: null, stream: null, files: [] } })?.status).toBe('unavailable');
  expect(can({ saving: { block: 'stream', stream: 'hls', files: [] } })?.reason).toMatch(/HLS/);
});
