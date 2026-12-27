// The one hidden page an extension may have. Sound needs it for as long as a tab is under volume control, and a
// file needs it for as long as it is being saved. Neither may close it while the other is at work.
import { isTiming, TIMED } from '../core/timing.ts';
import type { StateStore } from './store.ts';
import { needsFile } from './files.ts';

const PAGE = 'offscreen.html';

export class OffscreenPage {
  private queue: Promise<unknown> = Promise.resolve();
  /** Files on their way that the shared state may not name yet. */
  readonly holds = new Set<string>();
  private readonly store: StateStore;
  constructor(store: StateStore) {
    this.store = store;
  }

  async exists(): Promise<boolean> {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    return contexts.length > 0;
  }

  open(): Promise<void> {
    return this.enqueue(async () => {
      if (await this.exists()) return;
      await chrome.offscreen.createDocument({
        url: PAGE + (isTiming() ? TIMED : ''),
        // Unlike AUDIO_PLAYBACK, these reasons do not close the page after 30 seconds of silence.
        reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.BLOBS],
        justification:
          'Adjusts the volume of tabs the user has put under volume control, and holds a file while it is saved',
      });
    });
  }

  /** For a page that no longer answers. */
  close(): Promise<void> {
    return this.enqueue(() => chrome.offscreen.closeDocument().catch(() => undefined));
  }

  closeIfIdle(): Promise<void> {
    return this.enqueue(async () => {
      const { sessions, downloads } = await this.store.read();
      const wanted = () => this.holds.size > 0 || sessions.length > 0 || downloads.some(needsFile);
      if (wanted() || !(await this.exists()) || wanted()) return;
      await chrome.offscreen.closeDocument();
    });
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => undefined);
    return run;
  }
}
