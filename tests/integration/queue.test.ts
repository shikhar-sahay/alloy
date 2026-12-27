import { beforeEach, expect, test, vi } from 'vitest';
import { MAX_QUEUED } from '../../src/core/downloads.ts';
import type { AlloyState } from '../../src/core/model.ts';
import { element } from '../support.ts';
import { createChrome } from './fake-chrome.ts';

let fake: ReturnType<typeof createChrome>;
/** Reads that a page is doing, in the order they began, each with the way to end it. */
let reads: { mediaId: string; finish: (answer?: unknown) => void }[];
let released: string[];

async function startWorker() {
  fake.resetWorkerListeners();
  vi.resetModules();
  await import('../../src/background/index.ts');
}
const state = () => fake.session.data.state as AlloyState;
/** Oldest first, as the queue sees them. */
const statuses = () => [...state().downloads].reverse().map((d) => `${d.name} ${d.status}`);
const settled = (check: () => void) => vi.waitFor(check, { timeout: 1000, interval: 5 });
const target = (n: number) => ({ tabId: 1, documentId: 'D1-0', mediaId: `m${n}` });
const ask = (n: number) =>
  fake.send('download.start', { target: target(n), fileId: 'f1', name: `Film ${n}` });
const file = { ok: true, url: 'blob:https://site1.test/file', format: 'mp4' };
const finish = async (n: number, answer: unknown = file) => {
  await settled(() => expect(reads.length).toBeGreaterThanOrEqual(n));
  reads[n - 1]?.finish(answer);
};
const report = (ids: number[]) => ({
  observedAt: 0,
  title: 'Film',
  artist: null,
  artwork: null,
  elements: ids.map((n) => element({ mediaId: `m${n}`, kind: 'video' })),
  tracks: { previous: false, next: false },
});

beforeEach(async () => {
  fake = createChrome();
  vi.stubGlobal('chrome', fake.chrome);
  reads = [];
  released = [];
  fake.grant(['https://*/*', 'http://*/*']);
  fake.answer((_, args) => {
    if (args.length === 4)
      return new Promise((resolve) => reads.push({ mediaId: String(args[0]), finish: resolve }));
    if (args.length === 3) return true;
    if (args.length === 1) released.push(String(args[0]));
    return null;
  });
  fake.addTab(1);
  fake.setReport(1, [report([1, 2, 3, 4])]);
  fake.allowDownloads(true);
  await startWorker();
  await fake.send('state.refresh');
});

test('files are read one at a time, in the order they were asked for', async () => {
  const first = ask(1);
  await settled(() => expect(reads).toHaveLength(1));
  // Who has to wait gets an answer right away.
  expect(await ask(2)).toMatchObject({ ok: true });
  expect(await ask(3)).toMatchObject({ ok: true });
  expect(statuses()).toEqual(['Film 1.mp4 preparing', 'Film 2.mp4 queued', 'Film 3.mp4 queued']);
  await finish(1);
  await first;
  await settled(() => expect(reads.map((r) => r.mediaId)).toEqual(['m1', 'm2']));
  expect(statuses()[2]).toBe('Film 3.mp4 queued');
  await finish(2);
  await finish(3);
  await settled(() => expect(fake.items).toHaveLength(3));
  expect(fake.items.map((i) => i.filename.split('/').at(-1))).toEqual([
    'Film 1.mp4',
    'Film 2.mp4',
    'Film 3.mp4',
  ]);
  // And it is ready for the next one.
  void ask(4);
  await settled(() => expect(reads).toHaveLength(4));
});

test('one failure does not hold up the rest, and stands in the list with its reason', async () => {
  void ask(1);
  await settled(() => expect(reads).toHaveLength(1));
  for (const n of [2, 3, 4]) await ask(n);
  await finish(1, { ok: false, code: 'file-network' });
  await finish(2, null);
  await finish(3, { ok: true, url: 'https://site1.test/clip.mp4', format: 'mp4' });
  await finish(4);
  await settled(() => expect(statuses()[3]).toBe('Film 4.mp4 in-progress'));
  expect([...state().downloads].reverse().map((d) => d.error)).toEqual([
    'file-network',
    'stale-target',
    'not-eligible',
    null,
  ]);
  expect(fake.items).toHaveLength(1);
});

test('asking twice takes one place, also while waiting, and the line has an end', async () => {
  void ask(1);
  await settled(() => expect(reads).toHaveLength(1));
  await ask(2);
  expect(await ask(2)).toMatchObject({ code: 'already-saving' });
  expect(await ask(1)).toMatchObject({ code: 'already-saving' });
  for (let n = 3; n < MAX_QUEUED + 2; n++) expect(await ask(n)).toMatchObject({ ok: true });
  expect(await ask(99)).toMatchObject({ code: 'queue-full' });
  expect(state().downloads).toHaveLength(MAX_QUEUED + 1);
});

test('cancelling works in line, during the read, and lets the next one go', async () => {
  void ask(1);
  await settled(() => expect(reads).toHaveLength(1));
  await ask(2);
  await ask(3);
  const key = (n: number) => state().downloads.find((d) => d.name === `Film ${n}.mp4`)?.key ?? '';
  await fake.send('download.cancel', { key: key(2) });
  expect(statuses()[1]).toBe('Film 2.mp4 cancelled');
  await fake.send('download.cancel', { key: key(1) });
  expect(released).toContain(key(1));
  // The page answers late, with a file nobody wants any more.
  await finish(1);
  await finish(2);
  await settled(() => expect(statuses()[2]).toBe('Film 3.mp4 in-progress'));
  expect(statuses()[0]).toBe('Film 1.mp4 cancelled');
  expect(reads.map((r) => r.mediaId)).toEqual(['m1', 'm3']);
  expect(fake.items).toHaveLength(1);
});

test('everything is checked again when a file’s turn comes', async () => {
  void ask(1);
  await settled(() => expect(reads).toHaveLength(1));
  await ask(2);
  // The tab now shows another site. Its documents would be refused by Chrome anyway, and are not even asked.
  fake.tab(1).url = 'https://elsewhere.test/';
  await finish(1, { ok: false, code: 'file-network' });
  await settled(() => expect(statuses()[1]).toBe('Film 2.mp4 failed'));
  expect(reads).toHaveLength(1);
  fake.tab(1).url = 'https://site1.test/';
  void ask(3);
  await settled(() => expect(reads).toHaveLength(2));
  await ask(4);
  fake.tab(1).incognito = true;
  await finish(2, { ok: false, code: 'file-network' });
  await settled(() => expect(state().downloads[0]).toMatchObject({ status: 'failed', error: 'incognito' }));
});

test('taking the permission back empties the line and starts nothing', async () => {
  void ask(1);
  await settled(() => expect(reads).toHaveLength(1));
  await ask(2);
  fake.allowDownloads(false);
  await settled(() =>
    expect(state().downloads[0]).toMatchObject({ status: 'interrupted', error: 'downloads-off' }),
  );
  await finish(1);
  await settled(() => expect(statuses()[0]).toBe('Film 1.mp4 cancelled'));
  expect(fake.items).toEqual([]);
  expect(reads).toHaveLength(1);
});

test('a new worker does not act on the wishes of the last one, and says so', async () => {
  void ask(1);
  await settled(() => expect(reads).toHaveLength(1));
  await ask(2);
  await fake.send('settings.update', { keepDownloads: true });
  await startWorker();
  await fake.send('state.refresh');
  const [waiting] = state().downloads;
  expect(waiting).toMatchObject({ status: 'interrupted', error: 'queue-lost' });
  expect(reads).toHaveLength(1);
  // Only the user can ask again. That takes the old entry's place.
  await fake.send('state.refresh');
  void fake.send('download.retry', { key: waiting?.key });
  await settled(() => expect(reads.map((r) => r.mediaId)).toEqual(['m1', 'm2']));
  expect(state().downloads.filter((d) => d.name === 'Film 2.mp4')).toHaveLength(1);
  // The page says that this media is gone. The entry stays, with the reason.
  await finish(2, null);
  await settled(() =>
    expect(state().downloads[0]).toMatchObject({ status: 'failed', error: 'stale-target' }),
  );
  void fake.send('download.retry', { key: state().downloads[0]?.key });
  await finish(3);
  await settled(() => expect(state().downloads[0]).toMatchObject({ status: 'in-progress' }));
  expect(state().downloads.filter((d) => d.name === 'Film 2.mp4')).toHaveLength(1);
});

test('a file that waits is not written to disk, and a finished one cannot be retried', async () => {
  await fake.send('settings.update', { keepDownloads: true });
  void ask(1);
  await settled(() => expect(reads).toHaveLength(1));
  await ask(2);
  expect(JSON.stringify(fake.local.data.downloads)).not.toContain('Film 2');
  await finish(1);
  await settled(() => expect(fake.items).toHaveLength(1));
  fake.progress(1, { state: 'complete', bytesReceived: 1000, endTime: '2026-01-01T00:01:00.000Z' });
  await settled(() => expect(statuses()[0]).toBe('Film 1.mp4 completed'));
  const done = state().downloads.at(-1)?.key;
  expect(await fake.send('download.retry', { key: done })).toMatchObject({ code: 'no-record' });
  expect(await fake.send('download.retry', { key: 'x' })).toMatchObject({ code: 'no-record' });
});
