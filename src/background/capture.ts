import { AlloyError, toAlloyError, type ErrorCode } from '../core/errors.ts';
import { call, isChannelInfo, type Mix } from '../core/messaging.ts';
import { webOrigin, type CaptureSession } from '../core/model.ts';
import type { Settings } from '../core/settings.ts';
import { NEUTRAL, type Processing } from '../core/sound.ts';
import { list } from '../core/validate.ts';
import { duckFor } from './focus.ts';
import type { Preferences } from './preferences.ts';
import type { StateStore } from './store.ts';

const OFFSCREEN_PAGE = 'offscreen.html';
const isLiveList = list(isChannelInfo, 500);
const mixOf = (s: Settings): Mix => ({ level: s.masterVolume, sound: s.masterSound, fade: s.fadeSeconds });

/**
 * Decides when a tab's audio is under Alloy's control. The audio page owns the streams; this class owns
 * the decisions. Anything that starts or ends a session runs in one queue, so no two overlap.
 */
export class CaptureCoordinator {
  private queue: Promise<unknown> = Promise.resolve();
  /** Sound changes are merged into the latest settings one at a time, so two sliders cannot undo each other. */
  private sounds: Promise<unknown> = Promise.resolve();
  private readonly store: StateStore;
  private readonly preferences: Preferences;
  constructor(store: StateStore, preferences: Preferences) {
    this.store = store;
    this.preferences = preferences;
  }

  start(tabId: number): Promise<void> {
    return this.enqueue(async () => {
      await this.reconcileNow();
      if (await this.store.session(tabId)) throw new AlloyError('already-captured');
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) throw new AlloyError('stale-target', 'The tab is closed');
      const settings = await this.preferences.read();
      // A hidden address means the user has not invoked Alloy here, or Chrome forbids extensions here.
      const origin = webOrigin(tab.url);
      if (origin === null)
        return this.refuse(tabId, new AlloyError('activation-required', 'The tab is not visible to Alloy'));

      // Starting a muted tab silently matters: capture bypasses Chrome's mute, so it would suddenly play.
      const muted = tab.mutedInfo?.muted ?? false;
      // What the user kept for this site applies now that they turned control on. It never turns it on.
      const kept = (await this.preferences.library()).sites.find((s) => s.origin === origin);
      const channel = {
        tabId,
        origin,
        volume: kept?.volume ?? settings.startVolume,
        muted,
        duck: duckFor(await this.store.read(), tabId, settings.duckLevel),
        processing: kept?.processing ?? NEUTRAL,
      };
      const session: CaptureSession = { ...channel, status: 'starting' };
      await this.store.update((s) => ({ ...s, sessions: [...s.sessions, session] }));
      await this.store.patchTab(tabId, { notice: null });
      try {
        // Everything slow happens before the tab's audio is taken, which keeps the gap short.
        await this.openAudioPage();
        await call('offscreen', 'audio.prepare', mixOf(settings));
        const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
        await call('offscreen', 'audio.attach', { ...channel, streamId });
        await this.store.patchSession(tabId, { status: 'active' });
      } catch (error) {
        await this.release(tabId);
        return this.refuse(tabId, explain(error));
      }
      await this.checkSite(tabId);
    });
  }

  stop(tabId: number, notice: ErrorCode | null = null): Promise<void> {
    return this.enqueue(async () => {
      await this.release(tabId);
      await this.store.patchTab(tabId, { notice });
    });
  }

  async setVolume(tabId: number, volume: number): Promise<void> {
    await call('offscreen', 'audio.volume', { tabId, volume });
    await this.store.patchSession(tabId, { volume });
  }

  setSound(tabId: number, change: Partial<Processing>): Promise<void> {
    const run = this.sounds.then(async () => {
      const session = await this.store.session(tabId);
      if (session?.status !== 'active') throw new AlloyError('not-captured');
      const processing = { ...session.processing, ...change };
      await call('offscreen', 'audio.sound', { tabId, processing });
      await this.store.patchSession(tabId, { processing });
    });
    this.sounds = run.catch(() => undefined);
    return run;
  }

  async setDuck(tabId: number, level: number): Promise<void> {
    await call('offscreen', 'audio.duck', { tabId, level });
    await this.store.patchSession(tabId, { duck: level });
  }

  /**
   * One mute for the user (ADR-010). Chrome's mute does nothing while a tab is captured, so the graph
   * mutes too. Setting both keeps Chrome's tab icon honest and leaves the right state behind on stop.
   */
  async setMuted(tabId: number, muted: boolean): Promise<void> {
    if (await this.store.session(tabId)) await this.muteGraph(tabId, muted);
    try {
      await chrome.tabs.update(tabId, { muted });
    } catch {
      throw new AlloyError('stale-target', 'The tab is closed');
    }
    await this.store.patchTab(tabId, { muted });
  }

  /** Follows a mute made from Chrome's own tab menu. */
  async mutedInBrowser(tabId: number, muted: boolean): Promise<void> {
    const session = await this.store.session(tabId);
    if (session && session.muted !== muted) await this.muteGraph(tabId, muted);
  }

  async setMix(settings: Settings): Promise<void> {
    if (await this.hasAudioPage()) await call('offscreen', 'audio.master', mixOf(settings));
  }

  /** Ends control when the tab has moved to another site (ADR-012). A hidden address counts as moved. */
  async leaveIfMoved(tabId: number): Promise<void> {
    if (await this.store.session(tabId)) await this.enqueue(() => this.checkSite(tabId));
  }

  tabClosed(tabId: number): Promise<void> {
    return this.enqueue(() => this.release(tabId));
  }

  /** Makes the session list match the streams that really exist. */
  reconcile(): Promise<void> {
    return this.enqueue(() => this.reconcileNow());
  }

  private async muteGraph(tabId: number, muted: boolean): Promise<void> {
    await call('offscreen', 'audio.mute', { tabId, muted });
    await this.store.patchSession(tabId, { muted });
  }

  private async checkSite(tabId: number): Promise<void> {
    const session = await this.store.session(tabId);
    if (!session) return;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab && webOrigin(tab.url) === session.origin) return;
    await this.release(tabId);
    await this.store.patchTab(tabId, { notice: 'left-site' });
  }

  private async reconcileNow(): Promise<void> {
    const reply = (await this.hasAudioPage()) ? await call('offscreen', 'audio.list', {}) : [];
    const live = isLiveList(reply) ? reply : [];
    const lost = (await this.store.read()).sessions.filter((s) => !live.some((l) => l.tabId === s.tabId));
    await this.store.update((s) => ({
      ...s,
      sessions: live.map((l) => ({ ...l, status: 'active' as const })),
      tabs: s.tabs.map((t) =>
        lost.some((l) => l.tabId === t.tabId) ? { ...t, notice: 'interrupted' as const } : t,
      ),
    }));
    await this.closeAudioPageIfIdle();
  }

  private async release(tabId: number): Promise<void> {
    try {
      if (await this.hasAudioPage()) await call('offscreen', 'audio.detach', { tabId });
    } catch {
      // An audio page that cannot answer is not to be trusted with streams. Closing it frees every tab.
      await chrome.offscreen.closeDocument().catch(() => undefined);
    }
    await this.store.dropSession(tabId);
    await this.closeAudioPageIfIdle();
  }

  private async refuse(tabId: number, error: AlloyError): Promise<never> {
    await this.store.patchTab(tabId, { notice: error.code });
    throw error;
  }

  private async hasAudioPage(): Promise<boolean> {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    return contexts.length > 0;
  }

  private async openAudioPage(): Promise<void> {
    if (await this.hasAudioPage()) return;
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PAGE,
      // Unlike AUDIO_PLAYBACK, this reason does not close the page after 30 seconds of silence.
      reasons: [chrome.offscreen.Reason.USER_MEDIA],
      justification: 'Adjusts the volume of tabs the user has put under volume control',
    });
  }

  private async closeAudioPageIfIdle(): Promise<void> {
    if ((await this.store.read()).sessions.length > 0 || !(await this.hasAudioPage())) return;
    await chrome.offscreen.closeDocument();
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => undefined);
    return run;
  }
}

/** Chrome reports these as prose only. */
function explain(error: unknown): AlloyError {
  const known = toAlloyError(error);
  if (known.code !== 'internal') return known;
  if (/not been invoked/i.test(known.message)) return new AlloyError('activation-required', known.message);
  if (/active stream/i.test(known.message)) return new AlloyError('already-captured', known.message);
  return new AlloyError('capture-failed', known.message);
}
