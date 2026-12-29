import {
  agrees,
  HISTORY_KEY,
  isActive,
  MAX_QUEUED,
  parseHistory,
  readItem,
  safeName,
  serializeHistory,
  sourceOf,
  trimHistory,
  type DownloadRecord,
  type Format,
  type Part,
} from '../core/downloads.ts';
import { AlloyError, toAlloyError, type ErrorCode } from '../core/errors.ts';
import { webOrigin, type MediaTarget } from '../core/model.ts';
import { isUnsettled, type FileDesk } from './files.ts';
import type { Preferences } from './preferences.ts';
import type { StateStore } from './store.ts';
import type { TabRegistry } from './tabs.ts';

type Item = chrome.downloads.DownloadItem;

/** A file the user asked for. Lives only in this worker, so a stopped worker cannot act on an old wish. */
export interface Wish {
  target: MediaTarget;
  fileId: string;
  name: string | null;
  part: Part;
}
interface Job extends Wish {
  key: string;
  /** The site the user saw when they asked. */
  origin: string;
  cancelled: boolean;
  /** Keeps its place in the list if it fails: it stood in the queue, or an earlier try is listed already. */
  listed: boolean;
}

/** Chrome ends a worker after 30 quiet seconds. Asking for progress keeps it for as long as a file is read. */
const HEARTBEAT = 10_000;
/**
 * Chrome also ends a worker that takes five minutes for one request. So the view that asked gets its answer after
 * this long, and the record tells the rest.
 */
const ANSWER_WITHIN = 20_000;

const PERMISSION = { permissions: ['downloads'] as chrome.runtime.ManifestPermission[] };
const permitted = () => chrome.permissions.contains(PERMISSION);

/**
 * Saves files through Chrome's download manager. Chrome does the transfer and is the authority on how it
 * went; this class decides what may be saved and restates Chrome's records of Alloy's own downloads. It
 * never looks at, keeps or changes any other download.
 */
export class DownloadCoordinator {
  private queue: Promise<unknown> = Promise.resolve();
  /** Requests on their way to Chrome, and whether the user gave up on them meanwhile. */
  private readonly starting = new Map<string, Job>();
  /** Files behind the one being prepared, first come first served. */
  private readonly waiting: Job[] = [];
  private busy = false;
  /** Files whose record was just written, for the moment before they stand in the queue. */
  private readonly claimed = new Set<string>();
  private readonly store: StateStore;
  private readonly tabs: TabRegistry;
  private readonly preferences: Preferences;
  private readonly files: FileDesk;
  constructor(store: StateStore, tabs: TabRegistry, preferences: Preferences, files: FileDesk) {
    this.store = store;
    this.tabs = tabs;
    this.preferences = preferences;
    this.files = files;
  }

  /** The API exists only while the permission does. Adding the same listener twice has no effect. */
  listen(): void {
    (chrome.downloads as typeof chrome.downloads | undefined)?.onChanged.addListener(this.onChanged);
  }

  /**
   * Takes a file into the queue. One file is prepared at a time, in the order they were asked for: a file is
   * held in memory while it is read, and two at once would only share the same connection.
   *
   * Answers when the file is with Chrome if it can start at once, and otherwise as soon as it is waiting.
   */
  async start(wish: Wish, replaces: string | null = null): Promise<void> {
    const { target, fileId, name, part } = wish;
    const origin = await this.eligible(target.tabId);
    const key = crypto.randomUUID();
    const source = sourceOf(target, fileId, part);
    let refusal: ErrorCode = 'already-saving';
    this.claimed.add(key);
    await this.store.update((s) => {
      if (s.downloads.some((d) => d.source === source && isActive(d))) return s;
      if (s.downloads.filter((d) => d.status === 'queued').length >= MAX_QUEUED) {
        refusal = 'queue-full';
        return s;
      }
      const found =
        s.tabs
          .find((t) => t.tabId === target.tabId)
          ?.frames.find((f) => f.documentId === target.documentId)
          ?.elements.find((e) => e.mediaId === target.mediaId)
          ?.saving.files.find((f) => f.fileId === fileId)?.format ?? 'mp4';
      const format = part === 'sound' ? 'm4a' : found;
      const entry = { ...blank(key, source), format, name: safeName(name, format) };
      return {
        ...s,
        downloads: trimHistory([entry, ...s.downloads.filter((d) => d.key !== replaces)], Date.now()),
      };
    });
    // The check and the claim are one step, so a double click cannot start the file twice.
    const accepted = await this.record(key);
    this.claimed.delete(key);
    if (!accepted) throw new AlloyError(refusal);

    const job: Job = {
      ...wish,
      key,
      origin,
      cancelled: false,
      listed: this.busy || replaces !== null,
    };
    if (this.busy) {
      this.waiting.push(job);
      return;
    }
    this.busy = true;
    const work = this.transfer(job).finally(() => void this.advance());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const enough = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        job.listed = true;
        resolve();
      }, ANSWER_WITHIN);
    });
    await Promise.race([work, enough]).finally(() => clearTimeout(timer));
  }

  /** Works through the queue until it is empty. A file that fails never holds up the ones behind it. */
  private async advance(): Promise<void> {
    for (let job = this.waiting.shift(); job; job = this.waiting.shift())
      // Its outcome is in its record. There is nobody left to tell.
      await this.transfer(job).catch(() => undefined);
    this.busy = false;
  }

  /** Asks again for a file that did not arrive. A new request in every way: everything is checked again. */
  async retry(key: string): Promise<void> {
    const record = await this.record(key);
    if (!record?.source || isActive(record) || record.status === 'completed')
      throw new AlloyError('no-record');
    const [tabId = '', documentId = '', mediaId = '', fileId = '', part] = record.source.split(':');
    const target = { tabId: Number(tabId), documentId, mediaId };
    await this.start({ target, fileId, name: record.name, part: part === 'sound' ? part : 'whole' }, key);
  }

  /** Permission, and a tab Alloy may save from. Asked when a file is requested and again at its turn. */
  private async eligible(tabId: number): Promise<string> {
    if (!(await permitted())) throw new AlloyError('downloads-off');
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const origin = webOrigin(tab?.url);
    if (!tab || !origin) throw new AlloyError('stale-target');
    // Chrome would put the file and its address in the ordinary profile's records.
    if (tab.incognito) throw new AlloyError('incognito');
    return origin;
  }

  private async transfer(job: Job): Promise<void> {
    const { key, target, fileId, name, origin, part } = job;
    const cancelled = () => job.cancelled;
    if (cancelled()) return;
    this.starting.set(key, job);
    const heartbeat = setInterval(() => void this.measure(key), HEARTBEAT);
    try {
      // The queue may have been long. The tab can show another site by now.
      if (job.listed && (await this.eligible(target.tabId)) !== origin) throw new AlloyError('stale-target');
      await this.patch(key, { status: 'preparing' });
      await this.enqueue(() => this.persist());
      if (cancelled()) throw new AlloyError('no-record');
      const { arrived } = await this.files.receive(key, target);
      const { format: found } = await this.tabs.stageFile(target, fileId, key, origin);
      await arrived;
      if (cancelled()) throw new AlloyError('no-record');
      await this.tabs.confirmFile(target, fileId, key);
      // Chrome gets a file Alloy holds, never the site's address: it would attach credentials to that and could
      // follow a redirect.
      const { url, format } = await this.files.publish(key, found, part);
      const fileName = safeName(name, format);
      await this.patch(key, { format, name: fileName, status: 'starting' });
      if (cancelled()) throw new AlloyError('no-record');
      if (!(await permitted())) {
        job.cancelled = true;
        throw new AlloyError('downloads-off');
      }
      const chromeId = await this.request(url, fileName, safeName(name, format, true), format);
      await this.patch(key, { chromeId });
    } catch (error) {
      const { code } = toAlloyError(error);
      if (
        job.cancelled ||
        job.listed ||
        code.startsWith('file-') ||
        code.startsWith('sound-') ||
        ['wrong-type', 'redirected-file', 'disk-space', 'no-sound'].includes(code)
      ) {
        await this.patch(key, {
          status: job.cancelled ? 'cancelled' : 'failed',
          error: job.cancelled ? null : code,
          endedAt: Date.now(),
        });
        await this.enqueue(() => this.persist());
      } else {
        await this.store.update((s) => ({ ...s, downloads: s.downloads.filter((d) => d.key !== key) }));
        await this.enqueue(() => this.persist());
        throw error;
      }
      return;
    } finally {
      clearInterval(heartbeat);
      this.starting.delete(key);
      this.files.release(key);
      await this.tabs.releaseFile(target, key);
      await this.files.tidy();
    }
    await this.enqueue(async () => {
      if (job.cancelled) await this.stop(key);
      await this.follow(key);
      await this.persist();
      await this.files.tidy();
    });
  }

  /** The bytes that have arrived so far. */
  private async measure(key: string): Promise<void> {
    const progress = await this.files.progress(key);
    if (progress)
      await this.store.update((s) => ({
        ...s,
        downloads: s.downloads.map((d) =>
          d.key === key && d.status === 'preparing' ? { ...d, ...progress } : d,
        ),
      }));
  }

  async cancel(key: string): Promise<void> {
    const at = this.waiting.findIndex((job) => job.key === key);
    if (at >= 0) {
      this.waiting.splice(at, 1);
      await this.patch(key, { status: 'cancelled', endedAt: Date.now() });
      await this.enqueue(() => this.persist());
      return;
    }
    const request = this.starting.get(key);
    if (request) {
      request.cancelled = true;
      const record = await this.record(key);
      if (record?.status === 'preparing') await this.abandon(key, request);
      return;
    }
    if (!(await permitted())) throw new AlloyError('downloads-off');
    await this.enqueue(async () => {
      await this.stop(key);
      await this.follow(key);
      await this.persist();
      await this.files.tidy();
    });
  }

  /** Brings Alloy's records in line with Chrome's. Safe at any time, including after a restart. */
  refresh(): Promise<void> {
    return this.enqueue(async () => {
      const allowed = await permitted();
      await this.restore();
      await this.store.update((s) => (s.canDownload === allowed ? s : { ...s, canDownload: allowed }));
      if (!allowed) this.waiting.length = 0;
      for (const { key, status } of (await this.store.read()).downloads) {
        if (
          status !== 'queued' ||
          this.claimed.has(key) ||
          this.starting.has(key) ||
          this.waiting.some((job) => job.key === key)
        )
          continue;
        // Either the permission is gone, or this is a new worker that finds the wishes of the last one.
        await this.patch(key, {
          status: 'interrupted',
          error: allowed ? 'queue-lost' : 'downloads-off',
          endedAt: Date.now(),
        });
      }
      await Promise.all(
        [...this.starting].map(async ([key, request]) => {
          const record = await this.record(key);
          if (!allowed) {
            request.cancelled = true;
            if (record?.status === 'preparing') await this.abandon(key, request);
          } else if (record?.status === 'preparing') {
            await this.measure(key);
          }
        }),
      );
      const open = (await this.store.read()).downloads.filter(
        (d) => isUnsettled(d) && d.status !== 'queued' && !this.starting.has(d.key),
      );
      if (!allowed) await this.forgetProgress(open);
      for (const { key } of open) if (allowed) await this.follow(key);
      if (open.length > 0) await this.persist();
      await this.files.tidy();
    });
  }

  /** Stops the page, and does not wait for it: it may be gone. */
  private async abandon(key: string, { target }: Job): Promise<void> {
    this.files.settle(key, 'cancelled');
    await this.tabs.releaseFile(target, key);
  }

  async show(key: string): Promise<void> {
    if (!(await permitted())) throw new AlloyError('downloads-off');
    const record = await this.record(key);
    const item = record && (await find(record));
    if (!item?.exists || item.state !== 'complete') throw new AlloyError('no-record');
    chrome.downloads.show(item.id);
  }

  /** Forgets finished records. The files, and Chrome's own list, are not touched. */
  clear(keys: readonly string[] | null): Promise<void> {
    return this.enqueue(async () => {
      await this.store.update((s) => ({
        ...s,
        downloads: s.downloads.filter((d) => isActive(d) || (keys !== null && !keys.includes(d.key))),
      }));
      await this.persist();
    });
  }

  /** Starts or ends keeping the list on disk. Ending it deletes the copy at once. */
  retentionChanged(): Promise<void> {
    return this.enqueue(() => this.persist());
  }

  private readonly onChanged = ({ id }: { id: number }): void => {
    // Chrome announces every download in the browser. Only the number is looked at, to find Alloy's own.
    void this.enqueue(async () => {
      const mine = (await this.store.read()).downloads.find((d) => d.chromeId === id && isActive(d));
      if (!mine || this.starting.has(mine.key)) return;
      await this.follow(mine.key);
      await this.persist();
      await this.files.tidy();
    }).catch(() => undefined);
  };

  private async request(url: string, name: string, plainName: string, format: Format): Promise<number> {
    const { askWhere } = await this.preferences.read();
    // Some systems cannot store every character, and Chrome then refuses the name.
    for (const filename of new Set([name, plainName, safeName(null, format)])) {
      try {
        return await chrome.downloads.download({
          url,
          filename,
          conflictAction: 'uniquify',
          ...(askWhere && { saveAs: true }),
        });
      } catch (error) {
        const { message } = toAlloyError(error);
        if (/invalid filename/i.test(message)) continue;
        throw new AlloyError('download-failed', 'Chrome refused the request');
      }
    }
    throw new AlloyError('download-failed', 'Chrome refused every name');
  }

  /** Copies Chrome's record of one download, after checking that Chrome is saving what was asked for. */
  private async follow(key: string): Promise<void> {
    const record = await this.record(key);
    if (!record || !isUnsettled(record)) return;
    const item = await find(record);
    if (!item) {
      await this.patch(key, { status: 'unknown', error: null, endedAt: null });
      return;
    }
    const wrong = objection(record, item);
    if (wrong === 'wait') return;
    if (wrong) {
      await chrome.downloads.cancel(item.id).catch(() => undefined);
      const after = await find(record);
      // Alloy started this file by mistake a moment ago, so removing it takes nothing from the user.
      if (after?.state === 'complete') await chrome.downloads.removeFile(item.id).catch(() => undefined);
      await this.patch(key, { status: 'failed', error: wrong, endedAt: Date.now() });
      return;
    }
    await this.patch(key, readItem(item));
  }

  private async stop(key: string): Promise<void> {
    const record = await this.record(key);
    const item = record && isActive(record) ? await find(record) : undefined;
    // Chrome ignores this for a file that has just finished, and follow() then reports it as saved.
    if (item) await chrome.downloads.cancel(item.id).catch(() => undefined);
  }

  /** Without the permission Chrome tells Alloy nothing, so it must not claim to know. */
  private async forgetProgress(open: readonly DownloadRecord[]): Promise<void> {
    for (const { key } of open) await this.patch(key, { status: 'unknown', error: 'downloads-off' });
  }

  private async restore(): Promise<void> {
    if (!(await this.preferences.read()).keepDownloads) return;
    const stored = await chrome.storage.local.get(HISTORY_KEY);
    const raw = stored[HISTORY_KEY];
    if (raw === undefined) return;
    const now = Date.now();
    const old = parseHistory(raw, now);
    const bounded = serializeHistory(old, now);
    if (JSON.stringify(raw) !== JSON.stringify(bounded)) {
      await chrome.storage.local.set({ [HISTORY_KEY]: bounded });
    }
    await this.store.update((s) => {
      const missing = old.filter((o) => !s.downloads.some((d) => d.key === o.key));
      return missing.length === 0
        ? s
        : { ...s, downloads: trimHistory([...s.downloads, ...missing], Date.now()) };
    });
  }

  private async persist(): Promise<void> {
    if ((await this.preferences.read()).keepDownloads) {
      const { downloads } = await this.store.read();
      await chrome.storage.local.set({ [HISTORY_KEY]: serializeHistory(downloads, Date.now()) });
    } else {
      await chrome.storage.local.remove(HISTORY_KEY);
    }
  }

  private async record(key: string): Promise<DownloadRecord | undefined> {
    return (await this.store.read()).downloads.find((d) => d.key === key);
  }

  private patch(key: string, change: Partial<DownloadRecord>): Promise<void> {
    return this.store.update((s) => ({
      ...s,
      downloads: s.downloads.map((d) => (d.key === key ? { ...d, ...change } : d)),
    }));
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => undefined);
    return run;
  }
}

const blank = (key: string, source: string | null): DownloadRecord => ({
  key,
  chromeId: null,
  chromeStart: null,
  name: 'Video',
  format: 'mp4',
  status: 'queued',
  error: null,
  received: 0,
  total: null,
  startedAt: Date.now(),
  endedAt: null,
  source,
});

/** Chrome's record, if it is still there and really is the download Alloy started. */
async function find({ chromeId, chromeStart }: DownloadRecord): Promise<Item | undefined> {
  if (chromeId === null) return undefined;
  const [item] = await chrome.downloads.search({ id: chromeId });
  const same =
    item?.byExtensionId === chrome.runtime.id && (chromeStart ?? item.startTime) === item.startTime;
  return same ? item : undefined;
}

/**
 * Compares Chrome's word on what it is saving with what Alloy handed over. 'wait' means Chrome has not settled
 * that yet.
 */
function objection(record: DownloadRecord, item: Item): ErrorCode | 'wait' | null {
  if (item.state === 'interrupted') return null;
  const own = item.finalUrl.startsWith(`blob:${chrome.runtime.getURL('')}`);
  if (!own) return 'left-scope';
  // Windows Chrome reports this type for an AAC Blob after Alloy has validated the original bytes.
  if (agrees(record.format, item.mime) || (record.format === 'aac' && item.mime === 'audio/vnd.dlna.adts'))
    return null;
  // A refused request first looks like a page of text. Chrome names the file once it knows better.
  return item.state === 'in_progress' && !item.filename ? 'wait' : 'wrong-type';
}
