// What happens when something changes or breaks while Alloy is in the middle of its work. These run the real
// worker against a stand-in for Chrome. tests/browser/reliability.spec.ts repeats the important ones in Chrome.
import { beforeEach, expect, test, vi } from 'vitest';
import type { AlloyState, Outcome } from '../../src/core/model.ts';
import type { Library } from '../../src/core/sound.ts';
import { createChrome } from './fake-chrome.ts';

let fake: ReturnType<typeof createChrome>;
async function startWorker() {
  fake.endWorker();
  vi.resetModules();
  await import('../../src/background/index.ts');
}
const state = () => fake.session.data.state as AlloyState;
const session = (tabId: number) => state().sessions.find((s) => s.tabId === tabId);
const settled = (check: () => void) => vi.waitFor(check, { timeout: 1500, interval: 5 });
const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));
const playing = (tabId: number) => fake.audio()?.get(tabId);
const ducks = () => [...(fake.audio()?.values() ?? [])].map((c) => c.duck);
const sites = () => (fake.local.data.sound as Library | undefined)?.sites ?? [];

function gate() {
  let open: () => void = () => undefined;
  const closed = new Promise<void>((resolve) => (open = resolve));
  return { closed, open: () => open() };
}
async function manage(...ids: number[]) {
  for (const tabId of ids) fake.addTab(tabId, { invoked: true, audible: true });
  await fake.send('state.refresh');
  for (const tabId of ids) expect(await fake.send('capture.start', { tabId })).toMatchObject({ ok: true });
}
/** The audio page let go of a tab, for example because its processor failed, and reports it. */
function fail(...ids: number[]) {
  for (const id of ids) fake.audio()?.delete(id);
  return Promise.all(ids.map((tabId) => fake.send('audio.ended', { tabId }, 'offscreen.html')));
}

beforeEach(async () => {
  fake = createChrome();
  vi.stubGlobal('chrome', fake.chrome);
  await startWorker();
});

// Interruption

test('one interrupted tab is reported and let go, and the others stay', async () => {
  await manage(1, 2);
  expect([fake.badge(1), fake.badge(2)]).toEqual(['ON', 'ON']);
  await fail(1);
  expect(session(1)).toBeUndefined();
  expect(session(2)?.status).toBe('active');
  expect(state().tabs.find((t) => t.tabId === 1)?.notice).toBe('interrupted');
  expect(state().tabs.find((t) => t.tabId === 2)?.notice).toBeNull();
  await settled(() => expect([fake.badge(1), fake.badge(2)]).toEqual(['', 'ON']));
});

test('when all are interrupted at once, reports may repeat and overlap with a stop', async () => {
  await manage(1, 2);
  await fake.send('tab.mute', { tabId: 2, muted: true });
  await fake.send('focus.set', { tabId: 1 });
  await Promise.all([fail(1, 2), fail(1, 2), fake.send('capture.stop', { tabId: 1 })]);
  expect(state()).toMatchObject({ sessions: [], focus: null });
  expect(fake.audio()).toBeNull();
  await settled(() => expect([fake.badge(1), fake.badge(2)]).toEqual(['', '']));
  // The user's mute is Chrome's now, and still there.
  expect(fake.tab(2).mutedInfo.muted).toBe(true);
  await manageAgain(2);
  expect(playing(2)).toMatchObject({ muted: true, duck: 1 });
});
const manageAgain = async (tabId: number) =>
  expect(await fake.send('capture.start', { tabId })).toMatchObject({ ok: true });

test('late news of an old failure does not end the new session of the same tab', async () => {
  await manage(1);
  await fail(1);
  await manageAgain(1);
  await fake.send('audio.ended', { tabId: 1 }, 'offscreen.html');
  expect(session(1)?.status).toBe('active');
  expect(playing(1)).toBeDefined();
  expect(fake.badge(1)).toBe('ON');
});

test('an audio page that stops answering is closed, and nothing claims to be captured', async () => {
  await manage(1, 2);
  fake.faults.refuse['audio.list'] = 1;
  await fake.send('state.refresh');
  expect(state().sessions).toEqual([]);
  expect(fake.audio()).toBeNull();
  await settled(() => expect([fake.badge(1), fake.badge(2)]).toEqual(['', '']));
});

test('a loss noticed only by a new worker also clears the badge', async () => {
  await manage(1);
  fake.endWorker();
  fake.loseAudioPage();
  await startWorker();
  await fake.send('state.refresh');
  expect(state().sessions).toEqual([]);
  await settled(() => expect(fake.badge(1)).toBe(''));
});

// Mute while capture starts

const POINTS = ['audio.prepare', 'audio.attach'] as const;
const changes: [string, boolean, boolean[]][] = [
  ['muted', false, [true]],
  ['unmuted', true, [false]],
  ['muted, unmuted and muted', false, [true, false, true]],
  ['unmuted, muted and unmuted', true, [false, true, false]],
];
for (const point of POINTS)
  test.each(changes)(
    `a tab that is %s during ${point} is managed as the user left it`,
    async (_, was, steps) => {
      fake.addTab(1, { invoked: true, mutedInfo: { muted: was, reason: 'user' } });
      await fake.send('state.refresh');
      const { closed, open } = gate();
      fake.faults.hold[point] = closed;
      const start = fake.send('capture.start', { tabId: 1 });
      await settled(() => expect(session(1)?.status).toBe('starting'));
      await quiet();
      for (const muted of steps) fake.userMute(1, muted);
      await quiet();
      open();
      expect(await start).toMatchObject({ ok: true });
      const wanted = steps.at(-1);
      expect(playing(1)?.muted).toBe(wanted);
      expect(session(1)?.muted).toBe(wanted);
      expect(fake.tab(1).mutedInfo).toEqual({ muted: wanted, reason: 'user' });
    },
  );

test('Alloy’s own mute button works while capture starts', async () => {
  fake.addTab(1, { invoked: true });
  await fake.send('state.refresh');
  const { closed, open } = gate();
  fake.faults.hold['audio.prepare'] = closed;
  const start = fake.send('capture.start', { tabId: 1 });
  await settled(() => expect(session(1)?.status).toBe('starting'));
  expect(await fake.send('tab.mute', { tabId: 1, muted: true })).toMatchObject({ ok: true });
  open();
  await start;
  expect(playing(1)?.muted).toBe(true);
  expect(fake.tab(1).mutedInfo.muted).toBe(true);
});

test('a start that fails after a mute leaves the mute, and nothing else', async () => {
  fake.addTab(1, { invoked: true });
  await fake.send('state.refresh');
  const { closed, open } = gate();
  fake.faults.hold['audio.prepare'] = closed;
  fake.faults.attach = 'graph failed';
  const start = fake.send('capture.start', { tabId: 1 });
  await settled(() => expect(session(1)?.status).toBe('starting'));
  fake.userMute(1, true);
  open();
  expect(await start).toMatchObject({ code: 'capture-failed' });
  expect(state().sessions).toEqual([]);
  expect(fake.audio()).toBeNull();
  expect(fake.badge(1)).toBe('');
  expect(fake.tab(1).mutedInfo).toEqual({ muted: true, reason: 'user' });
  fake.faults.attach = null;
  await manageAgain(1);
  expect(playing(1)?.muted).toBe(true);
});

test('mutes in quick succession end where the last one says', async () => {
  await manage(1);
  for (const muted of [true, false, true, false, true]) fake.userMute(1, muted);
  await settled(() => expect(playing(1)?.muted).toBe(true));
  await quiet();
  expect(playing(1)?.muted).toBe(true);
  expect(session(1)?.muted).toBe(true);
});

test('a tab whose graph cannot be muted goes back to Chrome, where the mute works', async () => {
  await manage(1, 2);
  fake.faults.refuse['audio.mute'] = 1;
  fake.userMute(1, true);
  await settled(() => expect(session(1)).toBeUndefined());
  expect(playing(1)).toBeUndefined();
  expect(fake.tab(1).mutedInfo.muted).toBe(true);
  expect(session(2)?.status).toBe('active');
});

// Who owns a group mute

const groupMute = async (tabIds: number[], muted: boolean) =>
  (await fake.send('group.mute', { tabIds, muted })).value as Outcome[];

test('a group mute outlives the start and the end of volume control', async () => {
  fake.addTab(1, { invoked: true });
  await fake.send('state.refresh');
  await groupMute([1], true);
  await manageAgain(1);
  expect(playing(1)?.muted).toBe(true);
  expect(state().mutedTogether).toEqual([1]);
  await fake.send('capture.stop', { tabId: 1 });
  expect(fake.tab(1).mutedInfo.muted).toBe(true);
  expect(await groupMute([1], false)).toMatchObject([{ changed: true }]);
  expect(fake.tab(1).mutedInfo.muted).toBe(false);
});

test('a group mute survives a new worker, and only its own tabs come back', async () => {
  await manage(1, 2);
  fake.userMute(1, true);
  await settled(() => expect(playing(1)?.muted).toBe(true));
  await groupMute([1, 2], true);
  await startWorker();
  await fake.send('state.refresh');
  expect(state().mutedTogether).toEqual([2]);
  expect(await groupMute([1, 2], false)).toMatchObject([{ changed: false }, { changed: true }]);
  expect([playing(1)?.muted, playing(2)?.muted]).toEqual([true, false]);
});

test('a mute the user made after the group’s belongs to the user', async () => {
  await manage(1, 2);
  await groupMute([1, 2], true);
  fake.userMute(1, false);
  fake.userMute(1, true);
  await settled(() => expect(state().mutedTogether).toEqual([2]));
  expect(await groupMute([1, 2], false)).toMatchObject([{ changed: false }, { changed: true }]);
  expect(fake.tab(1).mutedInfo).toEqual({ muted: true, reason: 'user' });
  expect(playing(1)?.muted).toBe(true);
});

test('ownership goes even if the audio page refuses the change that ended it', async () => {
  await manage(1, 2);
  await groupMute([1, 2], true);
  fake.faults.refuse['audio.mute'] = 1;
  fake.userMute(1, false);
  await settled(() => expect(state().mutedTogether).toEqual([2]));
});

test('a stale record cannot unmute: closed tabs, and tabs the user muted while the worker slept', async () => {
  await manage(1, 2, 3);
  await groupMute([1, 2, 3], true);
  fake.endWorker();
  fake.closeTab(1);
  fake.tab(2).mutedInfo = { muted: true, reason: 'user' };
  await startWorker();
  // Without a refresh first, the record is still there. The browser's own word decides.
  expect(state().mutedTogether).toEqual([1, 2, 3]);
  expect(await groupMute([1, 2, 3], false)).toMatchObject([
    { ok: false, code: 'stale-target' },
    { changed: false },
    { changed: true },
  ]);
  expect(fake.tab(2).mutedInfo.muted).toBe(true);
  await fake.send('state.refresh');
  expect(state().mutedTogether).toEqual([]);
});

test('leaving a site ends volume control and keeps the group mute', async () => {
  await manage(1);
  await groupMute([1], true);
  fake.navigate(1, 'https://elsewhere.test/');
  await settled(() => expect(session(1)).toBeUndefined());
  expect(state().mutedTogether).toEqual([1]);
  expect(await groupMute([1], false)).toMatchObject([{ changed: true }]);
});

test('after an update Alloy owns no mute and changes none (simulated update)', async () => {
  await manage(1, 2, 3);
  fake.userMute(1, true);
  await settled(() => expect(playing(1)?.muted).toBe(true));
  await groupMute([1, 2], true);
  await quiet();
  fake.endWorker();
  fake.update();
  // The user muted this one after the group did, while no Alloy was running.
  fake.tab(3).mutedInfo = { muted: true, reason: 'user' };
  await startWorker();
  await fake.send('state.refresh');
  expect(state()).toMatchObject({ mutedTogether: [], sessions: [], focus: null });
  expect((await groupMute([1, 2, 3], false)).map((o) => o.changed)).toEqual([false, false, false]);
  expect([1, 2, 3].map((id) => fake.tab(id).mutedInfo.muted)).toEqual([true, false, true]);
  await manageAgain(1);
  expect(playing(1)?.muted).toBe(true);
});

// Focus

test('a tab in focus at 0% holds nobody down, and does again once it is turned up', async () => {
  await manage(1, 2, 3, 4);
  fake.userMute(3, true);
  await groupMute([4], true);
  await settled(() => expect(playing(3)?.muted).toBe(true));
  await fake.send('focus.set', { tabId: 1 });
  expect(ducks()).toEqual([1, 0.2, 0.2, 0.2]);
  await fake.send('tab.volume', { tabId: 1, volume: 0 });
  await settled(() => expect(ducks()).toEqual([1, 1, 1, 1]));
  expect(state().focus).toBe(1);
  // Neither the user's mute nor the group's came off with it.
  expect([2, 3, 4].map((id) => playing(id)?.muted)).toEqual([false, true, true]);
  await fake.send('tab.volume', { tabId: 1, volume: 0.01 });
  await settled(() => expect(ducks()).toEqual([1, 0.2, 0.2, 0.2]));
  // Two reasons for silence: taking one away is not enough.
  await fake.send('tab.volume', { tabId: 1, volume: 0 });
  await fake.send('tab.mute', { tabId: 1, muted: true });
  await fake.send('tab.volume', { tabId: 1, volume: 1 });
  await settled(() => expect(ducks()).toEqual([1, 1, 1, 1]));
  await fake.send('tab.mute', { tabId: 1, muted: false });
  await settled(() => expect(ducks()).toEqual([1, 0.2, 0.2, 0.2]));
});

test('a group mute of the tab in focus lets the others return', async () => {
  await manage(1, 2);
  await fake.send('focus.set', { tabId: 1 });
  await groupMute([1], true);
  await settled(() => expect(ducks()).toEqual([1, 1]));
  await groupMute([1], false);
  await settled(() => expect(ducks()).toEqual([1, 0.2]));
});

test('focus at 0% is read back correctly by a new worker', async () => {
  await manage(1, 2);
  await fake.send('tab.volume', { tabId: 1, volume: 0 });
  await fake.send('focus.set', { tabId: 1 });
  expect(ducks()).toEqual([1, 1]);
  await startWorker();
  await fake.send('state.refresh');
  await quiet();
  expect(ducks()).toEqual([1, 1]);
  await fake.send('tab.volume', { tabId: 1, volume: 0.5 });
  await settled(() => expect(ducks()).toEqual([1, 0.2]));
});

test.each([1, 3])('a release that fails %i time(s) is made good', async (fails) => {
  await manage(1, 2);
  await fake.send('focus.set', { tabId: 1 });
  fake.faults.refuse['audio.duck'] = fails;
  await fake.send('focus.set', { tabId: null });
  await settled(() => expect(ducks()).toEqual([1, 1]));
  expect(session(2)?.duck).toBe(1);
});

test('a repeated try follows the newest wish, not the one that failed', async () => {
  await manage(1, 2, 3);
  await fake.send('focus.set', { tabId: 1 });
  fake.faults.refuse['audio.duck'] = 2;
  await fake.send('focus.set', { tabId: null });
  await fake.send('focus.set', { tabId: 2 });
  await quiet();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(ducks()).toEqual([0.2, 1, 0.2]);
});

test('a page that never accepts a level is asked a few times, not forever', async () => {
  await manage(1, 2);
  await fake.send('focus.set', { tabId: 1 });
  fake.faults.refuse['audio.duck'] = 1000;
  const before = fake.log.filter((t) => t === 'audio.duck').length;
  await fake.send('focus.set', { tabId: null });
  const notice = () => state().tabs.find((t) => t.tabId === 2)?.notice;
  await vi.waitFor(() => expect(notice()).toBe('level-failed'), { timeout: 4000 });
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(fake.log.filter((t) => t === 'audio.duck').length - before).toBeLessThanOrEqual(6);
  // The state says what is really playing.
  expect(session(2)?.duck).toBe(0.2);
  // Once the page accepts levels again, the next change puts everything right.
  fake.faults.refuse['audio.duck'] = 0;
  await fake.send('focus.set', { tabId: 1 });
  await fake.send('focus.set', { tabId: null });
  await settled(() => expect(ducks()).toEqual([1, 1]));
  expect(notice()).toBeNull();
});

test('stopping a tab while focus is changing it leaves nothing behind', async () => {
  await manage(1, 2, 3);
  const { closed, open } = gate();
  fake.faults.hold['audio.duck'] = closed;
  const focusing = fake.send('focus.set', { tabId: 1 });
  await quiet();
  const stopping = fake.send('capture.stop', { tabId: 2 });
  await stopping;
  open();
  await focusing;
  expect(session(2)).toBeUndefined();
  expect(ducks()).toEqual([1, 0.2]);
  await manageAgain(2);
  await fake.send('focus.set', { tabId: null });
  expect(ducks()).toEqual([1, 1, 1]);
});

test('focus moved back and forth never adds up', async () => {
  await manage(1, 2, 3);
  for (let i = 0; i < 6; i++) await fake.send('focus.set', { tabId: 1 + (i % 3) });
  expect(ducks()).toEqual([0.2, 0.2, 1]);
  await fake.send('focus.set', { tabId: null });
  expect(ducks()).toEqual([1, 1, 1]);
});

// Remembered sites

const save = () => fake.send('site.save', { tabId: 1 });

test('an ordinary tab that still shows the site is remembered', async () => {
  await manage(1);
  await fake.send('tab.volume', { tabId: 1, volume: 0.4 });
  expect(await save()).toMatchObject({ ok: true });
  expect(sites()).toMatchObject([{ origin: 'https://site1.test', volume: 0.4 }]);
});

test.each<[string, string, () => unknown]>([
  ['is in Incognito and missing from Alloy’s record', 'incognito-site', () => forget(true)],
  [
    'does not say whether it is Incognito',
    'incognito-site',
    () => (fake.tab(1).incognito = undefined as never),
  ],
  ['shows another site', 'site-changed', () => (fake.tab(1).url = 'https://elsewhere.test/')],
  ['hides its address', 'site-changed', () => (fake.tab(1).invoked = false)],
  ['shows a page Alloy does not work on', 'site-changed', () => (fake.tab(1).url = 'file:///home/a.html')],
])('a tab that %s is not remembered', async (_, code, change) => {
  await manage(1);
  await change();
  expect(await save()).toMatchObject({ ok: false, code });
  expect(sites()).toEqual([]);
});
/** Takes the tab out of the worker's own record, as if it had never been seen. */
function forget(incognito: boolean) {
  fake.tab(1).incognito = incognito;
  const { tabs, ...rest } = state();
  fake.session.data.state = { ...rest, tabs: tabs.filter((t) => t.tabId !== 1) };
  return startWorker();
}

test('a tab that is gone, or was never managed, is not remembered', async () => {
  await manage(1);
  vi.spyOn(fake.chrome.tabs, 'get').mockRejectedValue(new Error('No tab with id: 1.'));
  expect(await save()).toMatchObject({ code: 'site-changed' });
  vi.restoreAllMocks();
  fake.addTab(5);
  expect(await fake.send('site.save', { tabId: 5 })).toMatchObject({ code: 'not-captured' });
  expect(sites()).toEqual([]);
});

test.each<[string, () => unknown]>([
  ['closes', () => fake.closeTab(1)],
  ['goes elsewhere', () => fake.navigate(1, 'https://elsewhere.test/')],
])('a tab that %s while the save waits its turn is not remembered', async (_, leave) => {
  await manage(1);
  // Another write is in progress, so the save has to wait.
  const { closed, open } = gate();
  const real = fake.local.set;
  const set = vi.spyOn(fake.local, 'set').mockImplementationOnce(async (v) => {
    await closed;
    return real(v);
  });
  const first = fake.send('profile.save', {
    id: null,
    name: 'Mine',
    tone: { bass: 0, treble: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0] },
  });
  await settled(() => expect(set).toHaveBeenCalled());
  const saving = save();
  await leave();
  open();
  expect(await first).toMatchObject({ ok: true });
  expect(await saving).toMatchObject({ ok: false });
  expect(sites()).toEqual([]);
});
