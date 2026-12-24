import { AlloyError, toAlloyError } from '../core/errors.ts';
import { sameTarget, type MediaTarget, type Outcome } from '../core/model.ts';
import type { CaptureCoordinator } from './capture.ts';
import type { StateStore } from './store.ts';
import { ownsBrowserMute, type TabRegistry } from './tabs.ts';

/** Sites sometimes undo a command a moment later. The answer waits for that. */
const SETTLE = 300;
const PATIENCE = 6000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Applies one action to several players or tabs. Each gets its own outcome, one failure never stops the
 * rest, and success means the player was seen in the wanted state. Actions run one after another.
 */
export class GroupCoordinator {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly store: StateStore;
  private readonly tabs: TabRegistry;
  private readonly capture: CaptureCoordinator;
  constructor(store: StateStore, tabs: TabRegistry, capture: CaptureCoordinator) {
    this.store = store;
    this.tabs = tabs;
    this.capture = capture;
  }

  playback(action: 'play' | 'pause', targets: readonly MediaTarget[]): Promise<Outcome[]> {
    const unique = targets.filter((t, i) => targets.findIndex((x) => sameTarget(x, t)) === i);
    return this.enqueue(async () => {
      const attempts = await Promise.all(
        unique.map((t) => outcome(t.tabId, () => this.tabs.command(t, action, null))),
      );
      await sleep(SETTLE);
      const outcomes = await Promise.all(
        attempts.map(async (o, i) => {
          const target = unique[i];
          if (!o.ok || !target) return o;
          return outcome(target.tabId, async () => {
            await this.tabs.verifyPlayback(target, action);
            return o.changed;
          });
        }),
      );
      if (action === 'pause') {
        const paused = unique.filter((_, i) => outcomes[i]?.changed);
        await this.store.update((s) => ({
          ...s,
          pausedTogether: [
            ...s.pausedTogether.filter((t) => !paused.some((p) => sameTarget(p, t))),
            ...paused.filter((p) =>
              s.tabs
                .find((t) => t.tabId === p.tabId)
                ?.frames.find((f) => f.documentId === p.documentId)
                ?.elements.some(
                  (e) =>
                    e.mediaId === p.mediaId && e.paused && !e.ended && e.hasSource && e.errorCode === null,
                ),
            ),
          ],
        }));
      }
      return outcomes;
    });
  }

  /** Orders a tab's own mute action with group actions so it cannot lose ownership to a late claim. */
  muteOne(tabId: number, muted: boolean): Promise<void> {
    return this.enqueue(async () => {
      await this.capture.setMuted(tabId, muted);
      await this.release(tabId);
    });
  }

  /**
   * Mutes each tab the way its own button does, and remembers only the tabs it changed. Unmuting reaches
   * those alone, so a tab that was muted for another reason stays muted (ADR-017).
   */
  mute(tabIds: readonly number[], muted: boolean): Promise<Outcome[]> {
    return this.enqueue(() =>
      Promise.all(
        [...new Set(tabIds)].map((tabId) =>
          outcome(tabId, async () => {
            const tab = await chrome.tabs.get(tabId).catch(() => null);
            if (!tab) throw new AlloyError('stale-target', 'The tab is closed');
            const already = tab.mutedInfo?.muted ?? false;
            const ours = (await this.store.read()).mutedTogether.includes(tabId);
            if (muted ? already : !ours) return false;
            if (!muted && !ownsBrowserMute(tab.mutedInfo)) {
              await this.release(tabId);
              return false;
            }
            await this.capture.setMuted(tabId, muted);
            const after = await chrome.tabs.get(tabId).catch(() => null);
            if (after?.mutedInfo?.muted !== muted) throw new AlloyError('not-kept');
            if (muted && !ownsBrowserMute(after.mutedInfo)) return false;
            await this.store.update((s) => ({
              ...s,
              mutedTogether: [...s.mutedTogether.filter((id) => id !== tabId), ...(muted ? [tabId] : [])],
            }));
            return true;
          }),
        ),
      ),
    );
  }

  /** The user dealt with this tab alone, here or in Chrome, so it no longer belongs to the group. */
  release(tabId: number): Promise<void> {
    return this.store.update((s) =>
      s.mutedTogether.includes(tabId)
        ? { ...s, mutedTogether: s.mutedTogether.filter((id) => id !== tabId) }
        : s,
    );
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => undefined);
    return run;
  }
}

/** Runs one step of a group action. False means there was nothing to do. */
async function outcome(tabId: number, step: () => Promise<unknown>): Promise<Outcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AlloyError('timeout')), PATIENCE);
    });
    const changed = (await Promise.race([step(), late])) !== false;
    return { tabId, ok: true, changed, code: null };
  } catch (error) {
    return { tabId, ok: false, changed: false, code: toAlloyError(error).code };
  } finally {
    clearTimeout(timer);
  }
}
