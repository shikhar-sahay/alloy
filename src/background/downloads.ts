import {
  HISTORY_KEY,
  inScope,
  isActive,
  MAX_QUEUED,
  parseHistory,
  readItem,
  safeName,
  serializeHistory,
  trimHistory,
  VIDEO_MIME,
  type DownloadRecord,
  type Format,
} from '../core/downloads.ts';
import { AlloyError, toAlloyError, type ErrorCode } from '../core/errors.ts';
import { webOrigin, type MediaTarget } from '../core/model.ts';
import type { Preferences } from './preferences.ts';
import type { StateStore } from './store.ts';
import type { TabRegistry } from './tabs.ts';

type Item = chrome.downloads.DownloadItem;

/** A file the user asked for. Lives only in this worker, so a stopped worker cannot act on an old wish. */
interface Job {
  key: string;
  target: MediaTarget;
  fileId: string;
  name: string | null;
  /** The site the user saw when they asked. */
  origin: string;
  cancelled: boolean;
  /** Keeps its place in the list if it fails: it stood in the queue, or an earlier try is listed already. */
  listed: boolean;
}

/** Chrome ends a worker after 30 quiet seconds. Asking for progress keeps it for as long as a file is read. */
const HEARTBEAT = 10_000;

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
  constructor(store: StateStore, tabs: TabRegistry, preferences: Preferences) {
    this.store = store;
    this.tabs = tabs;
    this.preferences = preferences;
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
  async start(
    target: MediaTarget,
    fileId: string,
    name: string | null,
    replaces: string | null = null,
  ): Promise<void> {
    const origin = await this.eligible(target.tabId);
    const key = crypto.randomUUID();
    const source = [target.tabId, target.documentId, target.mediaId, fileId].join(':');
    let refusal: ErrorCode = 'already-saving';
    this.claimed.add(key);
    await this.store.update((s) => {
      if (s.downloads.some((d) => d.source === source && isActive(d))) return s;
      if (s.downloads.filter((d) => d.status === 'queued').length >= MAX_QUEUED) {
        refusal = 'queue-full';
        return s;
      }
      const format =
        s.tabs
          .find((t) => t.tabId === target.tabId)
          ?.frames.find((f) => f.documentId === target.documentId)
          ?.elements.find((e) => e.mediaId === target.mediaId)
          ?.saving.files.find((f) => f.fileId === fileId)?.format ?? 'mp4';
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
      key,
      target,
      fileId,
      name,
      origin,
      cancelled: false,
      listed: this.busy || replaces !== null,
    };
    if (this.busy) {
      this.waiting.push(job);
      return;
    }
    this.busy = true;
    try {
      await this.transfer(job);
    } finally {
      void this.advance();
    }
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
    const [tabId = '', documentId = '', mediaId = '', fileId = ''] = record.source.split(':');
    await this.start({ tabId: Number(tabId), documentId, mediaId }, fileId, record.name, key);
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
    const { key, target, fileId, name, origin } = job;
    const cancelled = () => job.cancelled;
    if (cancelled()) return;
    this.starting.set(key, job);
    const heartbeat = setInterval(() => void this.measure(key, job), HEARTBEAT);
    try {
      // The queue may have been long. The tab can show another site by now.
      if (job.listed && (await this.eligible(target.tabId)) !== origin) throw new AlloyError('stale-target');
      await this.patch(key, { status: 'preparing' });
      await this.enqueue(() => this.persist());
      if (cancelled()) throw new AlloyError('no-record');
      const { url, format } = await this.tabs.stageFile(target, fileId, key, origin);
      // Never hand an HTTP URL to Chrome: it would attach credentials and could follow a redirect.
      if (!url.startsWith('blob:') || new URL(url).origin !== origin) throw new AlloyError('not-eligible');
      const fileName = safeName(name, format);
      await this.patch(key, { format, scope: [origin], name: fileName, status: 'starting' });
      await this.tabs.confirmFile(target, fileId, key);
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
        code === 'wrong-type' ||
        code === 'file-too-large' ||
        code.startsWith('file-') ||
        code === 'redirected-file'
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
      await this.tabs.releaseFile(target, key);
    }
    await this.enqueue(async () => {
      if (job.cancelled) await this.stop(key);
      await this.follow(key);
      await this.persist();
    });
  }

  /** The bytes the page has read so far. */
  private async measure(key: string, job: Job): Promise<void> {
    const progress = await this.tabs.fileProgress(job.target, key);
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
      if (record?.status === 'preparing') await this.tabs.releaseFile(request.target, key);
      return;
    }
    if (!(await permitted())) throw new AlloyError('downloads-off');
    await this.enqueue(async () => {
      await this.stop(key);
      await this.follow(key);
      await this.persist();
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
            if (record?.status === 'preparing') await this.tabs.releaseFile(request.target, key);
          } else if (record?.status === 'preparing') {
            await this.measure(key, request);
          }
        }),
      );
      const open = (await this.store.read()).downloads.filter(
        (d) => unsettled(d) && d.status !== 'queued' && !this.starting.has(d.key),
      );
      if (!allowed) await this.forgetProgress(open);
      for (const { key } of open) if (allowed) await this.follow(key);
      if (open.length > 0) await this.persist();
    });
  }

  async show(key: string): Promise<void> {
    if (!(await permitted())) throw new AlloyError('downloads-off');
    const record = await this.record(key);
    const item = record && (await find(record));
    if (!item?.exists || item.state !== 'complete') throw new AlloyError('no-record');
    chrome.downloads.show(item.id);
  }

  /** Forgets finished records. The files, and Chrome's own list, are not touched. */
  clear(key: string | null): Promise<void> {
    return this.enqueue(async () => {
      await this.store.update((s) => ({
        ...s,
        downloads: s.downloads.filter((d) => isActive(d) || (key !== null && d.key !== key)),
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
    if (!record || !unsettled(record)) return;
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

/** Still running, or lost from sight when the permission went away. */
const unsettled = (d: DownloadRecord) => isActive(d) || (d.chromeId !== null && d.error === 'downloads-off');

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
  scope: null,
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
 * What the page said is only a claim. Chrome knows where the file really came from and what the server
 * called it. 'wait' means Chrome has not settled that yet.
 */
function objection(record: DownloadRecord, item: Item): ErrorCode | 'wait' | null {
  if (item.state === 'interrupted') return null;
  if (record.scope && !inScope(item.finalUrl, record.scope)) return 'left-scope';
  if (item.mime === VIDEO_MIME[record.format]) return null;
  // A refused request first looks like a page of text. Chrome names the file once it knows better.
  return item.state === 'in_progress' && !item.filename ? 'wait' : 'wrong-type';
}
