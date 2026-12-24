import { beforeEach, expect, test, vi } from 'vitest';
import type { AlloyState } from '../../src/core/model.ts';
import { SETTINGS_VERSION } from '../../src/core/settings.ts';
import { element } from '../support.ts';
import { createChrome, ID } from './fake-chrome.ts';

let fake: ReturnType<typeof createChrome>;

/** Loads a fresh copy of the worker, as Chrome does after suspending it. */
async function startWorker() {
  fake.endWorker();
  vi.resetModules();
  await import('../../src/background/index.ts');
}

beforeEach(async () => {
  fake = createChrome();
  vi.stubGlobal('chrome', fake.chrome);
  await startWorker();
});

const state = () => fake.session.data.state as AlloyState;
const session = (tabId: number) => state().sessions.find((s) => s.tabId === tabId);
const notice = (tabId: number) => state().tabs.find((t) => t.tabId === tabId)?.notice;
const settled = (check: () => void) => vi.waitFor(check, { timeout: 1000, interval: 5 });
const report = (elements = [element()]) => ({
  observedAt: 0,
  title: 'Song',
  artist: null,
  artwork: null,
  elements,
  tracks: { previous: false, next: false },
});

async function captured(tabId: number, change = {}) {
  fake.addTab(tabId, { invoked: true, ...change });
  await fake.send('state.refresh');
  expect(await fake.send('capture.start', { tabId })).toMatchObject({ ok: true });
}

test('capture needs an invocation, and the refusal is explained and harmless', async () => {
  fake.addTab(1);
  await fake.send('state.refresh');
  expect(await fake.send('capture.start', { tabId: 1 })).toMatchObject({
    ok: false,
    code: 'activation-required',
  });
  expect(notice(1)).toBe('activation-required');
  expect(session(1)).toBeUndefined();
  expect(fake.audio()).toBeNull();
});

test('site access alone does not allow capture', async () => {
  fake.grant(['http://*/*', 'https://*/*']);
  fake.addTab(1);
  await fake.send('state.refresh');
  expect(await fake.send('capture.start', { tabId: 1 })).toMatchObject({
    ok: false,
    code: 'activation-required',
  });
  expect(fake.audio()).toBeNull();
});

test('sessions are independent and share one audio page', async () => {
  await captured(1);
  await captured(2);
  await fake.send('tab.volume', { tabId: 1, volume: 0.25 });
  await fake.send('tab.mute', { tabId: 2, muted: true });
  expect(session(1)).toMatchObject({ status: 'active', volume: 0.25, muted: false });
  expect(session(2)).toMatchObject({ status: 'active', volume: 1, muted: true });
  expect(fake.audio()?.size).toBe(2);
});

test('the output is ready before the tab audio is taken', async () => {
  await captured(1);
  expect(fake.log.indexOf('audio.prepare')).toBeLessThan(fake.log.indexOf('audio.attach'));
});

test('stopping releases the stream, and the last one closes the audio page', async () => {
  await captured(1);
  await captured(2);
  await fake.send('capture.stop', { tabId: 1 });
  expect([...(fake.audio()?.keys() ?? [])]).toEqual([2]);
  await fake.send('capture.stop', { tabId: 2 });
  expect(fake.audio()).toBeNull();
  expect(state().sessions).toEqual([]);
});

test('three starts at once produce one session', async () => {
  fake.addTab(1, { invoked: true });
  await fake.send('state.refresh');
  const replies = await Promise.all([1, 2, 3].map(() => fake.send('capture.start', { tabId: 1 })));
  expect(replies.map((r) => r.ok)).toEqual([true, false, false]);
  expect(state().sessions).toHaveLength(1);
});

test('one mute covers both mechanisms', async () => {
  fake.addTab(1, { invoked: true });
  await fake.send('state.refresh');
  await fake.send('tab.mute', { tabId: 1, muted: true });
  expect(fake.tab(1).mutedInfo.muted).toBe(true);
  // A muted tab must not burst into sound when control starts.
  await fake.send('capture.start', { tabId: 1 });
  expect(fake.audio()?.get(1)?.muted).toBe(true);
  await fake.send('tab.mute', { tabId: 1, muted: false });
  expect(fake.audio()?.get(1)?.muted).toBe(false);
  expect(fake.tab(1).mutedInfo.muted).toBe(false);
});

test('muting from the Chrome tab menu reaches the captured audio', async () => {
  await captured(1);
  await fake.chrome.tabs.update(1, { muted: true });
  await settled(() => expect(fake.audio()?.get(1)?.muted).toBe(true));
  await settled(() => expect(session(1)?.muted).toBe(true));
});

test('moving to another site ends capture, and staying does not', async () => {
  await captured(1);
  fake.navigate(1, 'https://site1.test/next');
  await fake.send('state.refresh');
  expect(session(1)).toBeDefined();
  fake.navigate(1, 'https://elsewhere.test/');
  await settled(() => expect(session(1)).toBeUndefined());
  expect(notice(1)).toBe('left-site');
  expect(fake.audio()).toBeNull();
});

test('moving to another site ends capture even when that site is granted', async () => {
  fake.grant(['http://*/*', 'https://*/*']);
  await captured(1);
  fake.navigate(1, 'https://elsewhere.test/');
  await settled(() => expect(notice(1)).toBe('left-site'));
  expect(fake.audio()).toBeNull();
});

test('closing a tab clears it and leaves the others alone', async () => {
  await captured(1);
  await captured(2);
  fake.closeTab(1);
  await settled(() => expect(state().tabs.map((t) => t.tabId)).toEqual([2]));
  expect(state().sessions.map((s) => s.tabId)).toEqual([2]);
});

test('a failure after Chrome grants the stream leaves nothing behind', async () => {
  fake.addTab(1, { invoked: true });
  await fake.send('state.refresh');
  fake.faults.attach = 'graph failed';
  expect(await fake.send('capture.start', { tabId: 1 })).toMatchObject({ ok: false, code: 'capture-failed' });
  expect(notice(1)).toBe('capture-failed');
  expect(fake.audio()).toBeNull();
  fake.faults.attach = null;
  expect(await fake.send('capture.start', { tabId: 1 })).toMatchObject({ ok: true });
  expect(notice(1)).toBeNull();
});

test('a restarted worker finds its sessions again', async () => {
  await captured(1);
  await fake.send('tab.volume', { tabId: 1, volume: 0.4 });
  await startWorker();
  await fake.send('state.refresh');
  expect(session(1)).toMatchObject({ status: 'active', volume: 0.4 });
});

test('a session whose audio page vanished is reported, not shown as active', async () => {
  await captured(1);
  fake.loseAudioPage();
  fake.events.onStatusChanged.emit({ status: 'stopped', tabId: 1 });
  await settled(() => expect(session(1)).toBeUndefined());
  expect(notice(1)).toBe('interrupted');
});

test('a volume change after stop does not revive the session', async () => {
  await captured(1);
  await Promise.all([
    fake.send('tab.volume', { tabId: 1, volume: 0.2 }),
    fake.send('capture.stop', { tabId: 1 }),
    fake.send('tab.volume', { tabId: 1, volume: 0.9 }),
  ]);
  expect(state().sessions).toEqual([]);
});

test('discovery follows the grant', async () => {
  fake.addTab(1, { invoked: true, audible: false });
  fake.addTab(2, { audible: true });
  fake.addTab(3, { audible: false });
  fake.setReport(1, [report()]);
  fake.setReport(2, [report()]);
  await fake.send('state.refresh');
  expect(state().tabs.map((t) => [t.tabId, t.origin, t.frames.length])).toEqual([
    [1, 'https://site1.test', 1],
    [2, null, 0],
  ]);
  fake.grant(['http://*/*', 'https://*/*']);
  await fake.send('state.refresh');
  expect(state().tabs.map((t) => [t.tabId, t.frames.length])).toEqual([
    [1, 1],
    [2, 1],
  ]);
});

test('malformed page reports are dropped', async () => {
  fake.addTab(1, { invoked: true, audible: true });
  fake.setReport(1, [report(), { ...report(), title: 'x'.repeat(5000) }, { elements: 'no' }]);
  await fake.send('state.refresh');
  expect(state().tabs[0]?.frames).toHaveLength(1);
});

test('granting and revoking access updates where the page agent runs', async () => {
  fake.grant(['https://a.test/*']);
  fake.events.onAdded.emit();
  await settled(() =>
    expect(fake.chrome.scripting.registerContentScripts).toHaveBeenCalledWith([
      expect.objectContaining({ matches: ['https://a.test/*'] }),
    ]),
  );
  fake.chrome.scripting.getRegisteredContentScripts.mockResolvedValue([{}]);
  fake.chrome.scripting.registerContentScripts.mockClear();
  fake.grant([]);
  fake.events.onPermissionRemoved.emit();
  await settled(() => expect(state().siteAccess).toEqual([]));
  expect(fake.chrome.scripting.unregisterContentScripts).toHaveBeenCalled();
  expect(fake.chrome.scripting.registerContentScripts).not.toHaveBeenCalled();
});

test('a delayed agent report cannot repopulate a tab after Chrome hides its address', async () => {
  fake.addTab(1);
  await fake.send('state.refresh');
  await new Promise((resolve) =>
    fake.events.onMessage.emit(
      { to: 'worker', type: 'agent.report', params: report() },
      {
        id: ID,
        url: 'https://site1.test/',
        tab: { id: 1, audible: true, windowId: 1 },
        frameId: 0,
        documentId: 'old',
      },
      resolve,
    ),
  );
  expect(state().tabs[0]).toMatchObject({ origin: null, frames: [] });
});

test('settings persist, merge and reach the running audio', async () => {
  await captured(1);
  await Promise.all([
    fake.send('settings.update', { theme: 'light' }),
    fake.send('settings.update', { masterVolume: 0.5 }),
    fake.send('settings.update', { startVolume: 0.3 }),
  ]);
  expect(fake.local.data.settings).toMatchObject({
    version: SETTINGS_VERSION,
    theme: 'light',
    masterVolume: 0.5,
    startVolume: 0.3,
  });
  expect(fake.log).toContain('audio.master');
  await captured(2);
  expect(fake.audio()?.get(2)?.volume).toBe(0.3);
});

test('nothing about pages is written to permanent storage', async () => {
  await captured(1);
  fake.setReport(1, [report()]);
  await fake.send('state.refresh');
  await fake.send('settings.update', { theme: 'dark' });
  expect(Object.keys(fake.local.data)).toEqual(['settings']);
  expect(JSON.stringify(fake.local.data)).not.toContain('site1');
});

test('a late or repeated audible signal does not reorder tabs whose player is known', async () => {
  fake.grant(['http://*/*', 'https://*/*']);
  fake.addTab(1, { audible: false });
  fake.setReport(1, [report([element({ paused: false })])]);
  await fake.send('state.refresh');
  const started = state().tabs[0]?.activeAt ?? 0;
  expect(started).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 15));
  fake.tab(1).audible = true;
  fake.events.onUpdated.emit(1, { audible: true }, await fake.chrome.tabs.get(1));
  await settled(() => expect(state().tabs[0]?.audible).toBe(true));
  expect(state().tabs[0]?.activeAt).toBe(started);
});
