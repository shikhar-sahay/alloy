import { AlloyError } from '../core/errors.ts';
import type { AlloyState } from '../core/model.ts';
import type { CaptureCoordinator } from './capture.ts';
import type { Preferences } from './preferences.ts';
import type { StateStore } from './store.ts';

/** True while the tab in focus is really making sound. Until then the others keep their level. */
export function focusHolds(state: AlloyState): boolean {
  const { focus } = state;
  const session = state.sessions.find((s) => s.tabId === focus);
  return (
    session?.status === 'active' && !session.muted && state.tabs.some((t) => t.tabId === focus && t.audible)
  );
}

export const duckFor = (state: AlloyState, tabId: number, level: number) =>
  tabId !== state.focus && focusHolds(state) ? level : 1;

/**
 * Turns the other managed tabs down while one has focus. It owns one number per tab, the duck level, and
 * nothing else: not the volume, not the mute, and no tab outside volume control. What the numbers should be
 * follows from the state alone, so a restart, a late event or a repeated call ends in the same place.
 */
export class FocusCoordinator {
  private running: Promise<void> | null = null;
  private again = false;
  private seen = '';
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
    await this.follow();
  }

  /** For every change of state. Most of them have nothing to do with focus, and end here. */
  async changed(state: AlloyState): Promise<void> {
    const sessions = state.sessions.map((s) => [s.tabId, s.status, s.muted, s.duck]);
    const seen = JSON.stringify([state.focus, focusHolds(state), sessions]);
    if (seen === this.seen) return;
    this.seen = seen;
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
    await Promise.all(
      now.sessions
        .filter((s) => s.status === 'active' && s.duck !== duckFor(now, s.tabId, duckLevel))
        // A tab that just left control has nothing to turn down.
        .map((s) => this.capture.setDuck(s.tabId, duckFor(now, s.tabId, duckLevel)).catch(() => undefined)),
    );
  }
}
