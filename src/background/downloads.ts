import {
  fileNameOf,
  HISTORY_KEY,
  inScope,
  isActive,
  judgeFile,
  parseHistory,
  readItem,
  safeName,
  serializeHistory,
  trimHistory,
  type DownloadRecord,
  type Format,
} from '../core/downloads.ts';
import { AlloyError, toAlloyError, type ErrorCode } from '../core/errors.ts';
import { webOrigin, type MediaTarget } from '../core/model.ts';
import type { Preferences } from './preferences.ts';
import type { StateStore } from './store.ts';
import type { TabRegistry } from './tabs.ts';

type Item = chrome.downloads.DownloadItem;

const PERMISSION = { permissions: ['downloads'] as chrome.runtime.ManifestPermission[] };
const permitted = () => chrome.permissions.contains(PERMISSION);
const MIME: Record<Format, string> = { mp4: 'video/mp4', webm: 'video/webm' };

/**
 * Saves files through Chrome's download manager. Chrome does the transfer and is the authority on how it
 * went; this class decides what may be saved and restates Chrome's records of Alloy's own downloads. It
 * never looks at, keeps or changes any other download.
 */
export class DownloadCoordinator {
  private queue: Promise<unknown> = Promise.resolve();
  /** Requests on their way to Chrome, and whether the user gave up on them meanwhile. */
  private readonly starting = new Map<string, { cancelled: boolean }>();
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

  async start(target: MediaTarget, fileId: string, name: string | null): Promise<void> {
    if (!(await permitted())) throw new AlloyError('downloads-off');
    const tab = await chrome.tabs.get(target.tabId).catch(() => null);
    const origin = webOrigin(tab?.url);
    if (!tab || !origin) throw new AlloyError('stale-target');
    // Chrome would put the file and its address in the ordinary profile's records.
    if (tab.incognito) throw new AlloyError('incognito');

    const key = crypto.randomUUID();
    const source = [target.tabId, target.documentId, target.mediaId, fileId].join(':');
    await this.store.update((s) => {
      const taken = s.downloads.some((d) => d.source === source && isActive(d));
      return taken ? s : { ...s, downloads: trimHistory([blank(key, source), ...s.downloads], Date.now()) };
    });
    // The check and the claim are one step, so a double click cannot start the file twice.
    if (!(await this.record(key))) throw new AlloyError('already-saving');

    const token = { cancelled: false };
    this.starting.set(key, token);
    try {
      const file = await this.tabs.file(target, fileId);
      const judged = judgeFile(file.url, file.type);
      if (!judged.ok || judged.format !== file.format) throw new AlloyError('not-eligible');
      const { url, format } = judged;
      const fileName = safeName(name, format);
      const scope = [...new Set([url.origin, origin])];
      await this.patch(key, { format, scope, name: fileName, status: 'starting' });
      if (token.cancelled) throw new AlloyError('no-record');
      const chromeId = await this.request(url.href, fileName, safeName(name, format, true), format);
      await this.patch(key, { chromeId });
    } catch (error) {
      this.starting.delete(key);
      await this.store.update((s) => ({ ...s, downloads: s.downloads.filter((d) => d.key !== key) }));
      if (token.cancelled) return;
      throw error;
    }
    this.starting.delete(key);
    await this.enqueue(async () => {
      if (token.cancelled) await this.stop(key);
      await this.follow(key);
      await this.persist();
    });
  }

  async cancel(key: string): Promise<void> {
    const request = this.starting.get(key);
    if (request) {
      request.cancelled = true;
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
      const open = (await this.store.read()).downloads.filter(
        (d) => unsettled(d) && !this.starting.has(d.key),
      );
      if (allowed) await this.adopt(open);
      else await this.forgetProgress(open);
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

  /** Finds running downloads whose record was lost, as when the extension was reloaded meanwhile. */
  private async adopt(open: readonly DownloadRecord[]): Promise<void> {
    if (this.starting.size > 0) return;
    const known = new Set((await this.store.read()).downloads.map((d) => d.chromeId));
    const running = await chrome.downloads.search({ state: 'in_progress' });
    const lost = running.filter((i) => i.byExtensionId === chrome.runtime.id && !known.has(i.id));
    const unnamed = open.filter((d) => d.chromeId === null);
    for (const item of lost) {
      const record = unnamed.shift();
      if (record) {
        await this.patch(record.key, { chromeId: item.id });
        continue;
      }
      const format = item.mime === MIME.webm ? 'webm' : 'mp4';
      const added: DownloadRecord = {
        ...blank(crypto.randomUUID(), null),
        name: fileNameOf(item) || `Video.${format}`,
        format,
        ...readItem(item),
        chromeId: item.id,
      };
      await this.store.update((s) => ({ ...s, downloads: [added, ...s.downloads] }));
    }
  }

  /** Without the permission Chrome tells Alloy nothing, so it must not claim to know. */
  private async forgetProgress(open: readonly DownloadRecord[]): Promise<void> {
    for (const { key } of open) await this.patch(key, { status: 'unknown', error: 'downloads-off' });
  }

  private async restore(): Promise<void> {
    if (!(await this.preferences.read()).keepDownloads) return;
    const stored = await chrome.storage.local.get(HISTORY_KEY);
    const old = parseHistory(stored[HISTORY_KEY], Date.now());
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
  status: 'preparing',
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
  if (item.mime === MIME[record.format]) return null;
  // A refused request first looks like a page of text. Chrome names the file once it knows better.
  return item.state === 'in_progress' && !item.filename ? 'wait' : 'wrong-type';
}
