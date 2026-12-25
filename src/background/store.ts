import { EMPTY_STATE, type AlloyState, type CaptureSession, type TabState } from '../core/model.ts';

export const STATE_KEY = 'state';

/**
 * The single writer of shared state. It lives in session storage, so views can read it while the worker
 * sleeps, and a restarted worker picks up where it stopped. Updates are synchronous functions applied to
 * the latest value, which rules out lost writes.
 */
export class StateStore {
  private state: AlloyState | null = null;
  private loading: Promise<AlloyState> | null = null;
  /** Told after every change, for rules that follow from the state as a whole. */
  onChange: (state: AlloyState, before: AlloyState) => void = () => undefined;

  async read(): Promise<AlloyState> {
    if (this.state) return this.state;
    // Session storage is written only by this class and is cleared when the browser or extension restarts.
    this.loading ??= chrome.storage.session
      .get(STATE_KEY)
      .then((stored) => (this.state ??= (stored[STATE_KEY] as AlloyState | undefined) ?? EMPTY_STATE));
    return this.loading;
  }

  async update(change: (state: AlloyState) => AlloyState): Promise<void> {
    const before = await this.read();
    const current = this.state ?? before;
    const next = change(current);
    if (next === current) return;
    this.state = next;
    this.onChange(next, current);
    await chrome.storage.session.set({ [STATE_KEY]: next });
  }

  async tab(tabId: number): Promise<TabState | undefined> {
    return (await this.read()).tabs.find((t) => t.tabId === tabId);
  }

  async session(tabId: number): Promise<CaptureSession | undefined> {
    return (await this.read()).sessions.find((s) => s.tabId === tabId);
  }

  patchTab(tabId: number, change: Partial<TabState>): Promise<void> {
    return this.update((s) =>
      s.tabs.some((t) => t.tabId === tabId)
        ? { ...s, tabs: s.tabs.map((t) => (t.tabId === tabId ? { ...t, ...change } : t)) }
        : s,
    );
  }

  /** Does nothing if the session is gone, so a late change cannot bring it back. */
  patchSession(tabId: number, change: Partial<CaptureSession>): Promise<void> {
    return this.update((s) =>
      s.sessions.some((x) => x.tabId === tabId)
        ? { ...s, sessions: s.sessions.map((x) => (x.tabId === tabId ? { ...x, ...change } : x)) }
        : s,
    );
  }

  dropSession(tabId: number): Promise<void> {
    return this.update((s) => ({ ...s, sessions: s.sessions.filter((x) => x.tabId !== tabId) }));
  }
}
