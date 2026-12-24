import { beforeEach, expect, test, vi } from 'vitest';
import type { AlloyState, Outcome } from '../../src/core/model.ts';
import { element } from '../support.ts';
import { createChrome } from './fake-chrome.ts';

let fake: ReturnType<typeof createChrome>;
/** What each tab's page does when it is told to play or pause. */
type Page = { playing: boolean; refuses?: string; undoes?: boolean; closes?: boolean };
let pages: Map<number, Page>;

async function startWorker() {
  fake.resetWorkerListeners();
  fake.endWorker();
  vi.resetModules();
  await import('../../src/background/index.ts');
}
const state = () => fake.session.data.state as AlloyState;
let clock = 0;
const report = (tabId: number) => ({
  observedAt: performance.timeOrigin + performance.now() + clock++ / 1000,
  title: `Song ${tabId}`,
  artist: null,
  artwork: null,
  elements: [element({ paused: !pages.get(tabId)?.playing })],
  tracks: { previous: false, next: false },
});
const target = (tabId: number, documentId = `D${tabId}-0`) => ({ tabId, documentId, mediaId: 'm1' });

beforeEach(async () => {
  fake = createChrome();
  pages = new Map();
  vi.stubGlobal('chrome', fake.chrome);
  fake.grant(['http://*/*', 'https://*/*']);
  fake.answer((tabId, [, action]) => {
    const page = pages.get(tabId);
    if (!page) return null;
    if (!action) return report(tabId);
    if (page.refuses) return { ok: false, code: page.refuses, report: report(tabId) };
    const changed = page.playing !== (action === 'play');
    page.playing = action === 'play';
    const reply = { ok: true, changed, report: report(tabId) };
    if (page.closes) setTimeout(() => fake.closeTab(tabId), 20);
    if (page.undoes) {
      page.playing = !page.playing;
      const late = { ...report(tabId), observedAt: performance.timeOrigin + performance.now() + 1000 };
      setTimeout(
        () =>
          fake.events.onMessage.emit(
            { to: 'worker', type: 'agent.report', params: late },
            {
              id: 'alloytest',
              url: `https://site${tabId}.test/`,
              tab: { id: tabId, url: `https://site${tabId}.test/`, windowId: 1 },
              frameId: 0,
              documentId: `D${tabId}-0`,
            },
            () => undefined,
          ),
        20,
      );
    }
    return reply;
  });
  await startWorker();
});

async function open(tabId: number, page: Page) {
  pages.set(tabId, page);
  fake.addTab(tabId, { audible: page.playing });
  fake.setReport(tabId, [report(tabId)]);
  await fake.send('state.refresh');
}
const group = async (type: 'group.playback' | 'group.mute', params: object) =>
  (await fake.send(type, params)).value as Outcome[];

test('each player gets its own outcome, and one failure does not stop the others', async () => {
  await open(1, { playing: true });
  await open(2, { playing: true, refuses: 'unsupported' });
  await open(3, { playing: true, undoes: true });
  const outcomes = await group('group.playback', {
    action: 'pause',
    targets: [target(1), target(2), target(3), target(4), target(1)],
  });
  expect(outcomes.map((o) => [o.tabId, o.ok, o.code])).toEqual([
    [1, true, null],
    [2, false, 'unsupported'],
    [3, false, 'not-kept'],
    [4, false, 'stale-target'],
  ]);
  expect(state().pausedTogether).toEqual([target(1)]);
});

test('only named players are touched, and resuming forgets them', async () => {
  await open(1, { playing: true });
  await open(2, { playing: true });
  await group('group.playback', { action: 'pause', targets: [target(1)] });
  expect(pages.get(2)?.playing).toBe(true);
  expect(state().pausedTogether).toEqual([target(1)]);
  await group('group.playback', { action: 'play', targets: [target(1)] });
  expect(pages.get(1)?.playing).toBe(true);
  expect(state().pausedTogether).toEqual([]);
});

test('Pause claims only a player it stopped that survives settling', async () => {
  await open(1, { playing: false });
  await open(2, { playing: true, closes: true });
  await open(3, { playing: true });
  const outcomes = await group('group.playback', {
    action: 'pause',
    targets: [target(1), target(2), target(3)],
  });
  expect(outcomes.map((o) => [o.ok, o.changed, o.code])).toEqual([
    [true, false, null],
    [false, false, 'stale-target'],
    [true, true, null],
  ]);
  expect(state().pausedTogether).toEqual([target(3)]);
});

test('track commands issued by a stale view respect the current opt-in', async () => {
  await open(1, { playing: true });
  const command = { target: target(1), action: 'next', value: null };
  expect(await fake.send('media.command', command)).toMatchObject({ ok: false, code: 'unsupported' });
  expect(await fake.send('settings.update', { trackButtons: true })).toMatchObject({ ok: true });
  expect(await fake.send('media.command', command)).toMatchObject({ ok: true });
  await fake.send('settings.update', { trackButtons: false });
  expect(await fake.send('media.command', command)).toMatchObject({ ok: false, code: 'unsupported' });
});

test('a paused group survives a worker restart and loses tabs that close', async () => {
  await open(1, { playing: true });
  await open(2, { playing: true });
  await group('group.playback', { action: 'pause', targets: [target(1), target(2)] });
  await startWorker();
  fake.closeTab(1);
  await vi.waitFor(() => expect(state().pausedTogether).toEqual([target(2)]));
});

test('a group mute leaves earlier mutes alone, however often it is repeated', async () => {
  for (const id of [1, 2, 3]) await open(id, { playing: true });
  await fake.send('tab.mute', { tabId: 1, muted: true });
  const all = { tabIds: [1, 2, 3] };
  expect((await group('group.mute', { ...all, muted: true })).map((o) => [o.ok, o.changed])).toEqual([
    [true, false],
    [true, true],
    [true, true],
  ]);
  await group('group.mute', { ...all, muted: true });
  expect(state().mutedTogether.sort()).toEqual([2, 3]);
  await startWorker();
  await group('group.mute', { ...all, muted: false });
  expect([1, 2, 3].map((id) => fake.tab(id).mutedInfo.muted)).toEqual([true, false, false]);
  await group('group.mute', { ...all, muted: false });
  expect(fake.tab(1).mutedInfo.muted).toBe(true);
  expect(state().mutedTogether).toEqual([]);
});

test('a tab the user unmutes and mutes again belongs to the user', async () => {
  await open(1, { playing: true });
  await open(2, { playing: true });
  await group('group.mute', { tabIds: [1, 2], muted: true });
  // Once from Alloy's own button, once from Chrome's tab menu.
  await fake.send('tab.mute', { tabId: 1, muted: false });
  await fake.send('tab.mute', { tabId: 1, muted: true });
  await fake.chrome.tabs.update(2, { muted: false });
  await fake.chrome.tabs.update(2, { muted: true });
  await vi.waitFor(() => expect(state().mutedTogether).toEqual([]));
  await group('group.mute', { tabIds: [1, 2], muted: false });
  expect([1, 2].map((id) => fake.tab(id).mutedInfo.muted)).toEqual([true, true]);
});

test('a mute change made while the worker slept is noticed', async () => {
  await open(1, { playing: true });
  await group('group.mute', { tabIds: [1], muted: true });
  fake.tab(1).mutedInfo = { muted: false };
  await startWorker();
  await fake.send('state.refresh');
  expect(state().mutedTogether).toEqual([]);
});

test('a manual mute observed during refresh is never undone by the group', async () => {
  await open(1, { playing: true });
  await group('group.mute', { tabIds: [1], muted: true });
  fake.tab(1).mutedInfo = { muted: true, reason: 'user' };
  await startWorker();
  const outcomes = await group('group.mute', { tabIds: [1], muted: false });
  expect(outcomes).toEqual([{ tabId: 1, ok: true, changed: false, code: null }]);
  expect(fake.tab(1).mutedInfo).toEqual({ muted: true, reason: 'user' });
  expect(state().mutedTogether).toEqual([]);
});

test('group mute reaches the audio graph of a captured tab, and reports a closed one', async () => {
  await open(1, { playing: true });
  fake.tab(1).invoked = true;
  await fake.send('capture.start', { tabId: 1 });
  const outcomes = await group('group.mute', { tabIds: [1, 9], muted: true });
  expect(outcomes.map((o) => o.code)).toEqual([null, 'stale-target']);
  expect(fake.audio()?.get(1)?.muted).toBe(true);
  expect(fake.tab(1).mutedInfo.muted).toBe(true);
  // The mute stays when volume control ends, and the group can still undo it.
  await fake.send('capture.stop', { tabId: 1 });
  expect(fake.tab(1).mutedInfo.muted).toBe(true);
  await group('group.mute', { tabIds: [1], muted: false });
  expect(fake.tab(1).mutedInfo.muted).toBe(false);
  expect(fake.audio()).toBeNull();
});

test('a page cannot ask for a group action or a download', async () => {
  for (const type of [
    'group.playback',
    'group.mute',
    'download.start',
    'download.clear',
    'download.cancel',
  ]) {
    const reply = await fake.send(type, {}, 'offscreen.html');
    expect(reply).toMatchObject({ ok: false, code: 'not-allowed' });
  }
});
