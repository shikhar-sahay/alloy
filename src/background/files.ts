import {
  FILE_FOLDER,
  isActive,
  isFileProgress,
  isReadyFile,
  type DownloadRecord,
} from '../core/downloads.ts';
import type { Format, Part } from '../core/downloads.ts';
import { AlloyError, type ErrorCode } from '../core/errors.ts';
import { call } from '../core/messaging.ts';
import type { MediaTarget } from '../core/model.ts';
import type { OffscreenPage } from './offscreen.ts';
import type { StateStore } from './store.ts';

/** Still running, or lost from sight when the permission went away. */
export const isUnsettled = (d: DownloadRecord) =>
  isActive(d) || (d.chromeId !== null && d.error === 'downloads-off');
/** Chrome copies from the hidden page's file until the download has ended. */
export const needsFile = (d: DownloadRecord) => isUnsettled(d) && d.status !== 'queued';

/** Taking the sound out of a long film reads its index, which takes seconds at most. */
const PUBLISH_TIMEOUT = 60_000;

/** The worker's side of the files that are held on disk while they are saved. */
export class FileDesk {
  private readonly page: OffscreenPage;
  private readonly arrivals = new Map<string, (code: ErrorCode | null) => void>();
  private readonly store: StateStore;
  constructor(page: OffscreenPage, store: StateStore) {
    this.page = page;
    this.store = store;
  }

  /** Lets one document send one file, and tells when all of it is there. */
  async receive(key: string, { tabId, documentId }: MediaTarget): Promise<{ arrived: Promise<void> }> {
    this.page.holds.add(key);
    await this.page.open();
    await call('offscreen', 'file.expect', { key, tabId, documentId });
    const arrived = new Promise<void>((resolve, reject) => {
      this.arrivals.set(key, (code) => {
        this.arrivals.delete(key);
        if (code) reject(new AlloyError(code));
        else resolve();
      });
    });
    // Whoever waits hears of it. If the page refused at once, nobody waits.
    arrived.catch(() => undefined);
    return { arrived };
  }

  /** News from the hidden page. A worker that did not ask for this file has nothing to do with it. */
  settle(key: string, code: ErrorCode | null): void {
    this.arrivals.get(key)?.(code);
  }

  /** The bytes on disk so far, or null if the page that holds them is gone. */
  async progress(key: string): Promise<{ received: number; total: number | null } | null> {
    const reply = (await this.page.exists())
      ? await call('offscreen', 'file.progress', { key }).catch(() => null)
      : null;
    if (isFileProgress(reply)) return reply;
    this.settle(key, 'file-network');
    return null;
  }

  async publish(key: string, format: Format, part: Part): Promise<{ url: string; format: Format }> {
    const reply = await call('offscreen', 'file.publish', { key, format, part }, PUBLISH_TIMEOUT);
    // Nothing but a file Alloy holds itself may reach Chrome.
    if (!isReadyFile(reply) || !reply.url.startsWith(`blob:${chrome.runtime.getURL('')}`))
      throw new AlloyError('not-eligible');
    return reply;
  }

  /** The job is over, or Chrome has it and its record says so. */
  release(key: string): void {
    this.settle(key, 'cancelled');
    this.page.holds.delete(key);
  }

  /** Deletes every held file that no record needs, and closes the page if nothing else needs it. */
  async tidy(): Promise<void> {
    if (!(await this.page.exists())) return;
    const { downloads } = await this.store.read();
    const keys = [...this.page.holds, ...downloads.filter(needsFile).map((d) => d.key)];
    await call('offscreen', 'file.keep', { keys }).catch(() => undefined);
    await this.page.closeIfIdle();
  }

  /** What a crash may have left behind. */
  async sweep(): Promise<void> {
    if (await this.page.exists()) return;
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(FILE_FOLDER, { recursive: true }).catch(() => undefined);
  }
}
