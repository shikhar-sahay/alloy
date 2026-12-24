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
const settled = (check: () => void) => vi.waitFor(check, { timeout: 1000, interval: 5 });
const target = { tabId: 1, documentId: 'D1-0', mediaId: 'm1' };
const start = (name: string | null = 'Film', change = {}) =>
  fake.send('download.start', { target: { ...target, ...change }, fileId: 'f1', name });
const DONE: Partial<FakeItem> = {
  state: 'complete',
  bytesReceived: 1000,
  endTime: '2026-01-01T00:01:00.000Z',
};

beforeEach(async () => {
  fake = createChrome();
  vi.stubGlobal('chrome', fake.chrome);
  file = { ok: true, url: 'blob:https://site1.test/owned-fixture', format: 'mp4' };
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
    url: 'blob:https://site1.test/owned-fixture',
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
  expect(JSON.stringify([state(), fake.local.data])).not.toMatch(/owned-fixture|blob:/);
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
    [{ ok: true, url: 'blob:https://unrelated.test/1', format: 'mp4' }, 'not-eligible'],
    [{ ok: true, url: 'file:///media/sample.mp4', format: 'mp4' }, 'not-eligible'],
    [{ ok: true, url: 'https://site1.test/clip.mp4', format: 'mp4' }, 'not-eligible'],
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
  ['a redirect to another site', { finalUrl: 'https://elsewhere.test/clip.mp4' }, 'left-scope'],
  ['a redirect that drops encryption', { finalUrl: 'http://site1.test/clip.mp4' }, 'left-scope'],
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
  await fake.send('download.clear', { key: null });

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

  await fake.send('download.clear', { key: only().key });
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
  await fake.send('download.clear', { key: null });
  await fake.send('download.clear', { key: only().key });
  expect(only().status).toBe('in-progress');
});
