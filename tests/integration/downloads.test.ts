import { beforeEach, expect, test, vi } from 'vitest';
import type { AlloyState } from '../../src/core/model.ts';
import { element } from '../support.ts';
import { createChrome, type FakeItem } from './fake-chrome.ts';

let fake: ReturnType<typeof createChrome>;
let file: unknown;
let confirm: boolean;

async function startWorker() {
  fake.resetWorkerListeners();
  fake.endWorker();
  vi.resetModules();
  await import('../../src/background/index.ts');
}
const state = () => fake.session.data.state as AlloyState;
const records = () => state().downloads;
const only = () => {
  const [record, ...rest] = records();
  expect(rest).toEqual([]);
  if (!record) throw new Error('No record');
  return record;
};
const settled = (check: () => void | Promise<void>) => vi.waitFor(check, { timeout: 1000, interval: 5 });
const target = { tabId: 1, documentId: 'D1-0', mediaId: 'm1' };
const start = (name: string | null = 'Film', change = {}) =>
  fake.send('download.start', { target: { ...target, ...change }, fileId: 'f1', name, part: 'whole' });
const DONE: Partial<FakeItem> = {
  state: 'complete',
  bytesReceived: 1000,
  endTime: '2026-01-01T00:01:00.000Z',
};

beforeEach(async () => {
  fake = createChrome();
  vi.stubGlobal('chrome', fake.chrome);
  file = { ok: true, format: 'mp4' };
  confirm = true;
  fake.grant(['https://*/*', 'http://*/*']);
  fake.answer((_, args) => (args.length === 4 ? file : args.length === 3 ? confirm : null));
  fake.addTab(1);
  fake.setReport(1, [
    {
      observedAt: 0,
      title: 'Film',
      artist: null,
      artwork: null,
      elements: [element({ kind: 'video' })],
      tracks: { previous: false, next: false },
    },
  ]);
  fake.allowDownloads(true);
  await startWorker();
  await fake.send('state.refresh');
});

test('without the permission nothing is asked of Chrome', async () => {
  fake.allowDownloads(false);
  expect(await start()).toMatchObject({ ok: false, code: 'downloads-off' });
  await fake.send('state.refresh');
  expect(state().canDownload).toBe(false);
  expect(fake.items).toEqual([]);
});

test('Chrome decides when a file is saved', async () => {
  expect(await start()).toMatchObject({ ok: true });
  expect(fake.downloads.download).toHaveBeenCalledWith({
    url: expect.stringMatching(/^blob:chrome-extension:\/\/alloytest\/[\w-]{36}$/) as string,
    filename: 'Film.mp4',
    conflictAction: 'uniquify',
  });
  expect(only()).toMatchObject({ chromeId: 1, status: 'in-progress', received: 0, total: 1000 });
  fake.progress(1, { bytesReceived: 400, filename: '/home/user/Downloads/Film (1).mp4' });
  await settled(() => expect(only()).toMatchObject({ received: 400, name: 'Film.mp4' }));
  fake.progress(1, { paused: true });
  await settled(() => expect(only().status).toBe('paused'));
  fake.progress(1, { paused: false, ...DONE });
  await settled(() =>
    expect(only()).toMatchObject({ status: 'completed', received: 1000, name: 'Film (1).mp4' }),
  );
});

test('no address reaches shared state or disk', async () => {
  await fake.send('settings.update', { keepDownloads: true });
  await start();
  fake.progress(1, DONE);
  await settled(() => expect(only().status).toBe('completed'));
  expect(JSON.stringify([state(), fake.local.data])).not.toMatch(/clip\.mp4|blob:/);
  expect(JSON.stringify(fake.local.data)).not.toContain('site1');
});

test('repeated clicks start one download, and a finished file may be saved again', async () => {
  const replies = await Promise.all([start(), start(), start()]);
  expect(replies.filter((r) => r.ok)).toHaveLength(1);
  expect(replies.filter((r) => r.code === 'already-saving')).toHaveLength(2);
  expect(fake.items).toHaveLength(1);
  fake.progress(1, DONE);
  await settled(() => expect(only().status).toBe('completed'));
  expect(await start()).toMatchObject({ ok: true });
  expect(records()).toHaveLength(2);
});

test('the page is asked again when saving starts, and its answer is judged again', async () => {
  for (const [answer, code] of [
    [null, 'stale-target'],
    [{ url: 'https://site1.test/clip.mp4' }, 'stale-target'],
    [{ ok: true, url: 'https://site1.test/clip.mp4', format: 'mp4' }, 'stale-target'],
    [{ ok: true, format: 'exe' }, 'stale-target'],
    [{ ok: false, code: 'not-eligible' }, 'not-eligible'],
  ] as const) {
    file = answer;
    expect(await start()).toMatchObject({ ok: false, code });
  }
  expect(await start('Film', { tabId: 7 })).toMatchObject({ ok: false, code: 'stale-target' });
  expect(fake.items).toEqual([]);
  expect(records()).toEqual([]);
});

test('nothing is saved from an Incognito tab', async () => {
  fake.tab(1).incognito = true;
  expect(await start()).toMatchObject({ ok: false, code: 'incognito' });
  expect(fake.items).toEqual([]);
});

test('a changed target after the read never reaches Chrome', async () => {
  confirm = false;
  expect(await start()).toMatchObject({ code: 'stale-target' });
  expect(fake.downloads.download).not.toHaveBeenCalled();
  expect(records()).toEqual([]);
});

test.each([
  ['another address than the one handed over', { finalUrl: 'https://elsewhere.test/clip.mp4' }, 'left-scope'],
  ['a file a page made', { finalUrl: 'blob:https://site1.test/1' }, 'left-scope'],
  ['a page in place of a video', { mime: 'text/html', filename: '/d/Film.html' }, 'wrong-type'],
])('%s is stopped', async (_, next, code) => {
  fake.downloadFaults.next = next;
  await start();
  expect(only()).toMatchObject({ status: 'failed', error: code });
  expect(fake.items[0]).toMatchObject({ state: 'interrupted', error: 'USER_CANCELED' });
  expect(fake.downloads.removeFile).not.toHaveBeenCalled();
});

test('a wrong file that finished before it could be stopped is removed', async () => {
  fake.downloadFaults.next = { mime: 'text/html', state: 'complete', filename: '/d/Film.html' };
  await start();
  expect(only()).toMatchObject({ status: 'failed', error: 'wrong-type' });
  expect(fake.downloads.removeFile).toHaveBeenCalledWith(1);
});

test('a refused request is reported as refused, not as the wrong type', async () => {
  // Chrome names the file only once it has read the whole answer.
  fake.downloadFaults.next = { mime: 'text/plain', totalBytes: 0, filename: '' };
  await start();
  expect(only().status).toBe('starting');
  fake.progress(1, { state: 'interrupted', error: 'SERVER_BAD_CONTENT', mime: 'video/mp4' });
  await settled(() => expect(only()).toMatchObject({ status: 'failed', error: 'file-unavailable' }));
});

test('cancelling works at every moment, including before Chrome has answered', async () => {
  await start();
  await fake.send('download.cancel', { key: only().key });
  expect(only().status).toBe('cancelled');
  await fake.send('download.clear', { keys: null });

  let release: () => void = () => undefined;
  fake.downloadFaults.hold = new Promise((resolve) => (release = resolve));
  const pending = start();
  await settled(() => expect(only().status).toBe('starting'));
  await fake.send('download.cancel', { key: only().key });
  release();
  await pending;
  expect(only().status).toBe('cancelled');
  expect(fake.items[1]).toMatchObject({ error: 'USER_CANCELED' });
});

test('cancelling a file that has just finished reports it as saved', async () => {
  await start();
  Object.assign(fake.items[0] ?? {}, DONE);
  await fake.send('download.cancel', { key: only().key });
  expect(only().status).toBe('completed');
});

test('a name the system cannot store falls back to a plain one', async () => {
  await start('Café 東京');
  expect(fake.items[0]?.filename).toBe('/home/user/Downloads/Cafe.mp4');
});

test('a restarted worker picks up where Chrome is, and lost requests are not called finished', async () => {
  await start();
  await startWorker();
  fake.progress(1, { bytesReceived: 700 });
  await settled(() => expect(only().received).toBe(700));
  // The worker died between asking Chrome and noting the answer.
  fake.session.data.state = {
    ...state(),
    downloads: [{ ...only(), chromeId: null, chromeStart: null, status: 'starting' }],
  };
  await startWorker();
  await fake.send('download.refresh');
  expect(only()).toMatchObject({ chromeId: null, status: 'unknown' });
  // And once more, but Chrome has no such download either.
  fake.items.length = 0;
  await fake.send('download.refresh');
  expect(only().status).toBe('unknown');
});

test('a running download with no matching internal receipt is not reattached after reload', async () => {
  await start();
  Object.assign(fake.items[0] ?? {}, { filename: '/home/user/Downloads/Film.mp4' });
  delete fake.session.data.state;
  await startWorker();
  await fake.send('state.refresh');
  expect(records()).toEqual([]);
  expect(fake.downloads.cancel).not.toHaveBeenCalled();
});

test('other downloads in the browser are never recorded', async () => {
  await start();
  fake.items.push(
    { ...(fake.items[0] as FakeItem), id: 2, byExtensionId: 'another' },
    { ...(fake.items[0] as FakeItem), id: 3, byExtensionId: undefined },
  );
  fake.progress(2, { bytesReceived: 5 });
  fake.progress(3, { bytesReceived: 5 });
  await fake.send('state.refresh');
  expect(only().chromeId).toBe(1);
});

test('a reused number does not turn someone else’s download into ours', async () => {
  await start();
  Object.assign(fake.items[0] ?? {}, { startTime: '2027-01-01T00:00:00.000Z', byExtensionId: 'another' });
  await fake.send('download.refresh');
  expect(only().status).toBe('unknown');
});

test('losing the permission stops the claims, and getting it back restores control', async () => {
  await start();
  fake.allowDownloads(false);
  await settled(() => expect(state().canDownload).toBe(false));
  expect(only()).toMatchObject({ status: 'unknown', error: 'downloads-off' });
  expect(await fake.send('download.cancel', { key: only().key })).toMatchObject({ code: 'downloads-off' });
  fake.allowDownloads(true);
  await settled(() => expect(state().canDownload).toBe(true));
  await settled(() => expect(only()).toMatchObject({ status: 'in-progress', error: null }));
});

test('the list is kept only on request, and clearing it touches neither files nor Chrome', async () => {
  await start();
  fake.progress(1, DONE);
  await settled(() => expect(only().status).toBe('completed'));
  expect(fake.local.data).not.toHaveProperty('downloads');

  await fake.send('settings.update', { keepDownloads: true });
  expect(fake.local.data.downloads).toMatchObject({ version: 1, items: [{ name: 'Film.mp4' }] });
  // Chrome restarted.
  delete fake.session.data.state;
  await startWorker();
  await fake.send('state.refresh');
  expect(only()).toMatchObject({ name: 'Film.mp4', status: 'completed' });

  await fake.send('download.clear', { keys: [only().key] });
  expect(records()).toEqual([]);
  expect(fake.local.data.downloads).toMatchObject({ items: [] });
  await fake.send('state.refresh');
  expect(records()).toEqual([]);
  expect(fake.items[0]?.exists).toBe(true);
  expect(fake.downloads.removeFile).not.toHaveBeenCalled();
  expect(fake.downloads.erase).not.toHaveBeenCalled();
});

test('turning the kept list off, or resetting settings, deletes it at once', async () => {
  for (const [type, params] of [
    ['settings.update', { keepDownloads: false }],
    ['settings.reset', {}],
  ] as const) {
    await fake.send('settings.update', { keepDownloads: true });
    expect(fake.local.data).toHaveProperty('downloads');
    await fake.send(type, params);
    expect(fake.local.data).not.toHaveProperty('downloads');
  }
});

test('clearing leaves a running download in the list', async () => {
  await start();
  await fake.send('download.clear', { keys: null });
  await fake.send('download.clear', { keys: [only().key] });
  expect(only().status).toBe('in-progress');
});

test('a file is on disk only while it is being saved, and the hidden page goes with it', async () => {
  await start();
  expect([...fake.shelf]).toEqual([only().key]);
  expect(fake.audio()).not.toBeNull();
  fake.progress(1, DONE);
  await settled(() => expect(only().status).toBe('completed'));
  await settled(() => expect(fake.audio()).toBeNull());

  // The same after a failure, after giving up, and for a worker that finds Chrome done.
  confirm = false;
  await start();
  await settled(() => expect(fake.audio()).toBeNull());
  confirm = true;
  await start();
  await fake.send('download.cancel', { key: records()[0]?.key });
  await settled(() => expect(fake.audio()).toBeNull());
  await start();
  await startWorker();
  Object.assign(fake.items[2] ?? {}, DONE);
  await fake.send('state.refresh');
  expect(records()[0]?.status).toBe('completed');
  await settled(() => expect(fake.audio()).toBeNull());
});

test('saving and volume control share the hidden page without closing it on each other', async () => {
  fake.addTab(2, { invoked: true });
  expect(await fake.send('capture.start', { tabId: 2 })).toMatchObject({ ok: true });
  await start();
  await fake.send('capture.stop', { tabId: 2 });
  expect(fake.shelf.size).toBe(1);
  await fake.send('capture.start', { tabId: 2 });
  fake.progress(1, DONE);
  await settled(() => expect(fake.shelf.size).toBe(0));
  expect(fake.audio()?.has(2)).toBe(true);
  await fake.send('capture.stop', { tabId: 2 });
  await settled(() => expect(fake.audio()).toBeNull());
});

test('only the sound, as a job of its own next to the whole film', async () => {
  await start();
  const reply = await fake.send('download.start', { target, fileId: 'f1', name: 'Film', part: 'sound' });
  expect(reply).toMatchObject({ ok: true });
  expect(records()[0]).toMatchObject({ name: 'Film.m4a', format: 'm4a', status: 'in-progress' });
  expect(records()).toHaveLength(2);
  // A second try is for the sound as well.
  file = { ok: false, code: 'file-network' };
  await fake.send('download.cancel', { key: records()[0]?.key });
  await fake.send('download.start', { target, fileId: 'f1', name: 'Film', part: 'sound' });
  expect(records()[0]).toMatchObject({ status: 'failed', format: 'm4a' });
  file = { ok: true, format: 'mp4' };
  expect(await fake.send('download.retry', { key: records()[0]?.key })).toMatchObject({ ok: true });
  expect(records()[0]).toMatchObject({ name: 'Film.m4a', format: 'm4a', status: 'in-progress' });
});

test('a lost hidden page ends the read, instead of waiting for ever', async () => {
  let answer: (value: unknown) => void = () => undefined;
  file = new Promise((resolve) => (answer = resolve));
  const reply = start();
  await settled(() => expect(only().status).toBe('preparing'));
  fake.loseAudioPage();
  answer({ ok: true, format: 'mp4' });
  await settled(async () => {
    await fake.send('download.refresh');
    expect(only()).toMatchObject({ status: 'failed', error: 'file-network' });
  });
  expect(await reply).toMatchObject({ ok: true });
  expect(fake.items).toEqual([]);
});

test('news about files comes from the hidden page alone', async () => {
  for (const from of ['popup.html', 'sidepanel.html'])
    expect(await fake.send('file.arrived', { key: 'x', code: null }, from)).toMatchObject({
      code: 'not-allowed',
    });
  expect(await fake.send('file.arrived', { key: 'x', code: 'nonsense' }, 'offscreen.html')).toMatchObject({
    code: 'invalid-message',
  });
});
