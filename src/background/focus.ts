import { AlloyError } from '../core/errors.ts';
import type { AlloyState } from '../core/model.ts';
import type { CaptureCoordinator } from './capture.ts';
import type { Preferences } from './preferences.ts';
import type { StateStore } from './store.ts';

/**
 * True while the tab in focus can really be heard: Chrome says it makes sound, it is not muted, and its volume
 * is not at 0%. Until then the others keep their level, or the user would sit in silence.
 */
export function focusHolds(state: AlloyState): boolean {
  const { focus } = state;
  const session = state.sessions.find((s) => s.tabId === focus);
  return (
    session?.status === 'active' &&
    !session.muted &&
    session.volume > 0 &&
    state.tabs.some((t) => t.tabId === focus && t.audible)
  );
}

export const duckFor = (state: AlloyState, tabId: number, level: number) =>
  tabId !== state.focus && focusHolds(state) ? level : 1;

/** Pauses before a level that could not be set is tried again, in ms. After the last one Alloy stops trying. */
const RETRIES = [100, 400, 1500];

/**
 * Turns the other managed tabs down while one has focus. It owns one number per tab, the duck level, and
 * nothing else: not the volume, not the mute, and no tab outside volume control. What the numbers should be
 * follows from the state alone, so a restart, a late event or a repeated call ends in the same place.
 */
export class FocusCoordinator {
  private running: Promise<void> | null = null;
  private again = false;
  private seen = '';
  /** Tabs whose last change failed. It may still have arrived, so the recorded level proves nothing. */
  private readonly unsure = new Set<number>();
  private failures = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private readonly store: StateStore;
  private readonly preferences: Preferences;
  private readonly capture: CaptureCoordinator;
  constructor(store: StateStore, preferences: Preferences, capture: CaptureCoordinator) {
    this.store = store;
    this.preferences = preferences;
    this.capture = capture;
  }

  async set(tabId: number | null): Promise<void> {
    if (tabId !== null && (await this.store.session(tabId))?.status !== 'active')
      throw new AlloyError('not-captured');
    await this.store.update((s) => ({ ...s, focus: tabId }));
    this.failures = 0;
    await this.follow();
  }

  /** For every change of state. Most of them have nothing to do with focus, and end here. */
  async changed(state: AlloyState): Promise<void> {
    const sessions = state.sessions.map((s) => [s.tabId, s.status, s.muted, s.duck]);
    const seen = JSON.stringify([state.focus, focusHolds(state), sessions]);
    if (seen === this.seen) return;
    this.seen = seen;
    this.failures = 0;
    await this.follow();
  }

  /** Brings every duck level in line. Calls made meanwhile lead to one more round. */
  follow(): Promise<void> {
    this.again = true;
    this.running ??= (async () => {
      try {
        while (this.again) {
          this.again = false;
          await this.round();
        }
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async round(): Promise<void> {
    const state = await this.store.read();
    if (state.sessions.length === 0 && state.focus === null) return;
    // Focus ends with volume control of its tab: stopped, closed, or gone to another site.
    if (state.focus !== null && !state.sessions.some((s) => s.tabId === state.focus))
      await this.store.update((s) => ({ ...s, focus: null }));
    const { duckLevel } = await this.preferences.read();
    const now = await this.store.read();
    for (const tabId of this.unsure)
      if (!now.sessions.some((s) => s.tabId === tabId)) this.unsure.delete(tabId);
    await Promise.all(
      now.sessions
        .filter((s) => s.status === 'active')
        .map(async ({ tabId, duck }) => {
          const wanted = duckFor(now, tabId, duckLevel);
          if (duck === wanted && !this.unsure.has(tabId)) return;
          try {
            await this.capture.setDuck(tabId, wanted);
            this.unsure.delete(tabId);
            if ((await this.store.tab(tabId))?.notice === 'level-failed')
              await this.store.patchTab(tabId, { notice: null });
          } catch {
            // A tab that just left control has nothing to turn down.
            if (await this.store.session(tabId)) this.unsure.add(tabId);
          }
        }),
    );
    if (this.unsure.size > 0) await this.recover();
    else this.failures = 0;
  }

  /**
   * Tries again a few times. Each try works out the levels anew, so an old wish cannot come back. If the audio
   * page still refuses, the tab says so, and Alloy asks the page what is really playing and shows that.
   */
  private async recover(): Promise<void> {
    if (this.retry !== undefined) return;
    const wait = RETRIES[this.failures];
    if (wait !== undefined) {
      this.retry = setTimeout(() => {
        this.retry = undefined;
        this.failures++;
        void this.follow().catch(() => undefined);
      }, wait);
      return;
    }
    const tabs = [...this.unsure];
    this.unsure.clear();
    for (const tabId of tabs) await this.store.patchTab(tabId, { notice: 'level-failed' });
    void this.capture.reconcile().catch(() => undefined);
  }
}
