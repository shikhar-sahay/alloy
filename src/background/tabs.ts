import { AlloyError, ERROR_CODES } from '../core/errors.ts';
import {
  isFrameReport,
  sameTarget,
  webOrigin,
  type AlloyState,
  type ElementState,
  type FrameReport,
  type FrameState,
  type MediaAction,
  type MediaTarget,
  type TabState,
} from '../core/model.ts';
import { isFileFacts, isPicture, isStagedFile, type FileFacts } from '../core/downloads.ts';
import { isPlaying } from '../core/sources.ts';
import { isRecord, oneOf, type Checked } from '../core/validate.ts';
import type { Adjustment, AgentApi } from '../content/agent.ts';
import { isCueSet, type CueSet } from '../core/timedtext.ts';
import type { TextRequest } from '../content/text.ts';
import type { StateStore } from './store.ts';

export const AGENT_FILE = 'agent.js';
const AGENT_SCRIPT_ID = 'alloy-agent';
const TRACKS_FILE = 'tracks.js';
const TRACKS_SCRIPT_ID = 'alloy-tracks';

/** The page agent, as seen by functions Chrome runs inside the page's isolated world. */
type PageGlobal = typeof globalThis & { alloyAgentApi?: AgentApi };

const hasPlaying = (frames: readonly FrameState[]) => frames.some((f) => f.elements.some(isPlaying));
const readyIn = (frames: readonly FrameState[]) =>
  frames.flatMap((f) => f.elements.filter((e) => e.ready).map((e) => `${f.documentId} ${e.mediaId}`));
export const ownsBrowserMute = (info: chrome.tabs.MutedInfo | undefined) =>
  info?.muted === true && info.extensionId === chrome.runtime.id;

/** Knows which tabs hold media. Chrome says which tabs are audible; page agents say what is inside. */
export class TabRegistry {
  private readonly store: StateStore;
  private syncing: Promise<unknown> = Promise.resolve();
  /** Told about players that have just become usable, once each. */
  onReady: (targets: MediaTarget[]) => void = () => undefined;
  constructor(store: StateStore) {
    this.store = store;
  }

  /** Rebuilds the list from the browser. Safe at any time, including right after the worker restarts. */
  async refresh(): Promise<void> {
    const [tabs, granted] = await Promise.all([chrome.tabs.query({}), chrome.permissions.getAll()]);
    const open = tabs.filter((t): t is chrome.tabs.Tab & { id: number } => t.id !== undefined);
    await this.store.update((s) => {
      const known = new Map(s.tabs.map((t) => [t.tabId, t]));
      return {
        ...s,
        siteAccess: granted.origins ?? [],
        tabs: open.map((t) => merge(known.get(t.id), t, t.id)),
        // Chrome is the authority on mute, so a tab someone unmuted has left the group.
        mutedTogether: s.mutedTogether.filter((id) =>
          open.some((t) => t.id === id && ownsBrowserMute(t.mutedInfo)),
        ),
      };
    });
    await Promise.allSettled(
      open.filter((t) => !t.discarded && webOrigin(t.url)).map((t) => this.scan(t.id)),
    );
    await this.trim();
  }

  /** Runs the agent in every frame the current grant allows, and replaces what was known about the tab. */
  async scan(tabId: number): Promise<void> {
    const startedAt = performance.timeOrigin + performance.now();
    const target = { tabId, allFrames: true };
    let frames: FrameState[] = [];
    try {
      await chrome.scripting.executeScript({ target, files: [AGENT_FILE] });
      const results = await chrome.scripting.executeScript({
        target,
        func: () => (globalThis as PageGlobal).alloyAgentApi?.report() ?? null,
      });
      frames = results.flatMap(({ frameId, documentId, result }) =>
        isFrameReport(result) && result.elements.length > 0 ? [{ ...result, frameId, documentId }] : [],
      );
    } catch {
      // No access, or the tab went away. Either way nothing in it can be controlled.
    }
    if (frames.length > 0) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (tab) await this.add(tab, tabId);
    }
    await this.setFrames(tabId, (current) => {
      // A scan can finish after a newer report or command result was already recorded.
      const recent = current.filter(
        (f) =>
          f.observedAt >= startedAt &&
          !frames.some((next) => next.frameId === f.frameId && next.observedAt >= f.observedAt),
      );
      return [...frames.filter((f) => !recent.some((next) => next.frameId === f.frameId)), ...recent];
    });
  }

  /** Forgets frames whose page is gone, without waiting for the next full scan. */
  async prune(tabId: number): Promise<void> {
    if (!(await this.store.tab(tabId))?.frames.length) return;
    const live = await chrome.scripting
      .executeScript({ target: { tabId, allFrames: true }, func: () => null })
      .then((r) => new Set(r.map((x) => x.documentId)))
      .catch(() => new Set<string>());
    await this.setFrames(tabId, (frames) => frames.filter((f) => live.has(f.documentId)));
  }

  /** Takes a report from a page agent. Which page it came from is Chrome's word, not the report's. */
  async report(report: FrameReport, sender: chrome.runtime.MessageSender): Promise<void> {
    const { tab, frameId, documentId, documentLifecycle } = sender;
    if (tab?.id === undefined || frameId === undefined || !documentId || !webOrigin(tab.url)) return;
    if (documentLifecycle && documentLifecycle !== 'active') return;
    const tabId = tab.id;
    if (report.elements.length > 0) await this.add(tab, tabId);
    await this.recordFrame(tabId, { ...report, frameId, documentId });
  }

  async changed(tabId: number, change: { audible?: boolean }, tab: chrome.tabs.Tab): Promise<void> {
    await this.store.update((s) => {
      const known = s.tabs.find((t) => t.tabId === tabId);
      if (!known && !tab.audible) return s;
      const next = merge(known, tab, tabId);
      // Chrome says this about a second late, and again after every quiet passage. When a player is known to
      // be playing, its own start time is the better answer.
      if (change.audible && !known?.audible && !hasPlaying(next.frames)) next.activeAt = Date.now();
      const rest = s.tabs.filter((t) => t.tabId !== tabId);
      return { ...s, tabs: isWorthKeeping(next, s) ? [...rest, next] : rest };
    });
  }

  removed(tabId: number): Promise<void> {
    return this.store.update((s) => ({
      ...s,
      tabs: s.tabs.filter((t) => t.tabId !== tabId),
      pausedTogether: s.pausedTogether.filter((t) => t.tabId !== tabId),
      mutedTogether: s.mutedTogether.filter((id) => id !== tabId),
    }));
  }

  /**
   * Goes through chrome.scripting rather than a message, so the grant is checked again on every command
   * and the click that caused it still counts as a user action. documentId makes sure a command never
   * reaches a page that replaced its target.
   */
  async command(target: MediaTarget, action: MediaAction, value: number | null): Promise<boolean> {
    const track = action === 'next' || action === 'previous';
    const frameId = track
      ? (await this.store.tab(target.tabId))?.frames.find((f) => f.documentId === target.documentId)?.frameId
      : undefined;
    let injection: chrome.scripting.InjectionResult | undefined;
    try {
      [injection] = await chrome.scripting.executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (mediaId: string, a: MediaAction, v: number | null) =>
          (globalThis as PageGlobal).alloyAgentApi?.command(mediaId, a, v) ?? null,
        args: [target.mediaId, action, value],
      });
    } catch {
      // The tab may have closed, navigated, or lost permission in the meantime.
    }
    const changed = await this.settle(target, injection);
    if (changed !== null) return changed;
    // A site may answer a track command by opening another page, which takes the agent's reply with it.
    if (frameId !== undefined && (await this.pageChanged(target, frameId))) return true;
    void this.scan(target.tabId);
    throw new AlloyError('stale-target');
  }

  private readonly navigation = new Map<number, symbol>();

  /** Navigate to a reachable timestamp on the exact observed media instance. */
  async navigate(
    target: MediaTarget,
    time: number,
    beforeDispatch?: () => Promise<() => void>,
  ): Promise<void> {
    const operation = Symbol();
    this.navigation.set(target.tabId, operation);
    try {
      const { element } = await this.sample(target);
      if (!Number.isFinite(time) || !element.seekable.some(({ start, end }) => time >= start && time <= end))
        throw new AlloyError('seek-failed');
      const validate = await beforeDispatch?.();
      if (this.navigation.get(target.tabId) !== operation) throw new AlloyError('cancelled');
      validate?.();
      await this.command(target, 'seek-exact', time);
      if (this.navigation.get(target.tabId) !== operation) throw new AlloyError('cancelled');
    } finally {
      if (this.navigation.get(target.tabId) === operation) this.navigation.delete(target.tabId);
    }
  }

  /** The same path, for commands that carry more than a number. */
  async adjust(target: MediaTarget, change: Adjustment, topOrigin: string | null = null): Promise<boolean> {
    const [injection] = await chrome.scripting
      .executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (mediaId: string, c: Adjustment, origin: string | null) =>
          origin !== null && (window !== window.top || location.origin !== origin)
            ? null
            : ((globalThis as PageGlobal).alloyAgentApi?.adjust(mediaId, c) ?? null),
        args: [target.mediaId, change, topOrigin],
      })
      .catch(() => []);
    const changed = await this.settle(target, injection);
    if (changed !== null) return changed;
    void this.scan(target.tabId);
    throw new AlloyError('stale-target');
  }

  /** The same path for timed text. Cues are page data, so they are checked before anything uses them. */
  async text(target: MediaTarget, request: TextRequest): Promise<CueSet | null> {
    const [injection] = await chrome.scripting
      .executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (mediaId: string, r: TextRequest) =>
          (globalThis as PageGlobal).alloyAgentApi?.text(mediaId, r) ?? null,
        args: [target.mediaId, request],
      })
      .catch(() => []);
    if ((await this.settle(target, injection)) === null) {
      void this.scan(target.tabId);
      throw new AlloyError('stale-target');
    }
    const text: unknown = isRecord(injection?.result) ? injection.result.text : null;
    if (text === null) return null;
    if (!isCueSet(text)) throw new AlloyError('text-format');
    return text;
  }

  /** Records what the page says after a command. Null if the page did not answer at all. */
  private async settle(
    target: MediaTarget,
    injection: chrome.scripting.InjectionResult | undefined,
  ): Promise<boolean | null> {
    const result: unknown = injection?.result;
    if (!injection || !isRecord(result)) return null;
    if (isFrameReport(result.report)) {
      await this.recordFrame(target.tabId, {
        ...result.report,
        frameId: injection.frameId,
        documentId: injection.documentId,
      });
    }
    if (result.ok === true) return result.changed !== false;
    if (oneOf(ERROR_CODES)(result.code)) throw new AlloyError(result.code);
    return null;
  }

  /** What the player says right now, not what was last recorded. */
  async sample(target: MediaTarget): Promise<{ element: ElementState; report: FrameReport }> {
    const [sample] = await chrome.scripting
      .executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: () => (globalThis as PageGlobal).alloyAgentApi?.report() ?? null,
      })
      .catch(() => []);
    if (!sample || sample.documentId !== target.documentId || !isFrameReport(sample.result))
      throw new AlloyError('stale-target');
    const report = sample.result;
    await this.recordFrame(target.tabId, {
      ...report,
      frameId: sample.frameId,
      documentId: sample.documentId,
    });
    const element = report.elements.find((e) => e.mediaId === target.mediaId);
    if (!element?.hasSource) throw new AlloyError('stale-target');
    return { element, report };
  }

  /** Asks the page agents of a tab to put everything back. Works without access to the page. */
  async release(tabId: number): Promise<void> {
    await chrome.tabs.sendMessage(tabId, { to: 'agent', type: 'release' }).catch(() => undefined);
  }

  /** Rechecks both permission and the actual player after a group command has settled. */
  async verifyPlayback(target: MediaTarget, action: 'play' | 'pause'): Promise<void> {
    const { element: seen } = await this.sample(target);
    if (seen.errorCode !== null || isPlaying(seen) !== (action === 'play')) throw new AlloyError('not-kept');
  }

  /** Reads a file in its own isolated document. Only the resulting Blob URL crosses into the worker. */
  async stageFile(
    target: MediaTarget,
    fileId: string,
    key: string,
    origin: string,
  ): Promise<Checked<typeof isStagedFile>> {
    const results = await chrome.scripting
      .executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (mediaId: string, id: string, key: string, origin: string) =>
          (globalThis as PageGlobal).alloyAgentApi?.stageFile(mediaId, id, key, origin) ?? null,
        args: [target.mediaId, fileId, key, origin],
      })
      .catch(() => []);
    const file: unknown = results[0]?.result;
    if (isRecord(file) && file.ok === false && oneOf(ERROR_CODES)(file.code)) throw new AlloyError(file.code);
    if (!isStagedFile(file)) throw new AlloyError('stale-target');
    return file;
  }

  /** Null if the player or the file is gone, or the site gives no answer. */
  async fileFacts(target: MediaTarget, fileId: string): Promise<FileFacts | null> {
    const [sample] = await chrome.scripting
      .executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (mediaId: string, fileId: string) =>
          (globalThis as PageGlobal).alloyAgentApi?.fileFacts(mediaId, fileId) ?? null,
        args: [target.mediaId, fileId],
      })
      .catch(() => []);
    return isFileFacts(sample?.result) ? sample.result : null;
  }
  /** A still from a tab that is not Incognito, or null. */
  async picture(target: MediaTarget): Promise<string | null> {
    const tab = await chrome.tabs.get(target.tabId).catch(() => null);
    if (tab?.incognito !== false) return null;
    const [sample] = await chrome.scripting
      .executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (mediaId: string) => (globalThis as PageGlobal).alloyAgentApi?.picture(mediaId) ?? null,
        args: [target.mediaId],
      })
      .catch(() => []);
    const picture: unknown = sample?.result;
    return isPicture(picture) && picture?.startsWith('data:image/jpeg;base64,') ? picture : null;
  }
  async confirmFile(target: MediaTarget, fileId: string, key: string): Promise<void> {
    const [sample] = await chrome.scripting
      .executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (mediaId: string, fileId: string, key: string) =>
          (globalThis as PageGlobal).alloyAgentApi?.confirmFile(mediaId, fileId, key) ?? false,
        args: [target.mediaId, fileId, key],
      })
      .catch(() => []);
    if (sample?.result !== true) throw new AlloyError('stale-target');
  }

  async releaseFile(target: MediaTarget, key: string): Promise<void> {
    await chrome.scripting
      .executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (key: string) => (globalThis as PageGlobal).alloyAgentApi?.releaseFile(key),
        args: [key],
      })
      .catch(() => undefined);
  }

  /** True once the tab shows another page. False if it closed, or still shows the same one. */
  private async pageChanged({ tabId, documentId }: MediaTarget, frameId: number): Promise<boolean> {
    // The old page is gone before the new one can be asked, so give it a moment to arrive.
    for (let i = 0; i < 20; i++) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) return false;
      const [page] = await chrome.scripting
        .executeScript({ target: { tabId, frameIds: [frameId] }, func: () => null })
        .catch(() => []);
      if (page) return page.documentId !== documentId;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return false;
  }

  async focus(tabId: number): Promise<void> {
    try {
      const tab = await chrome.tabs.update(tabId, { active: true });
      if (tab) await chrome.windows.update(tab.windowId, { focused: true });
    } catch {
      await this.removed(tabId);
      throw new AlloyError('stale-target', 'The tab is closed');
    }
  }

  /** Keeps the agent running on granted sites, and only there. The track script follows, if it is wanted. */
  syncScripts(trackButtons: () => Promise<boolean>): Promise<void> {
    const run = this.syncing.then(async () => {
      const matches = (await chrome.permissions.getAll()).origins ?? [];
      const ids = [AGENT_SCRIPT_ID, TRACKS_SCRIPT_ID];
      const existing = await chrome.scripting.getRegisteredContentScripts({ ids });
      if (existing.length > 0) {
        await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
      }
      if (matches.length === 0) return;
      await chrome.scripting.registerContentScripts([
        { id: AGENT_SCRIPT_ID, js: [AGENT_FILE], matches, allFrames: true, runAt: 'document_idle' },
      ]);
      if (!(await trackButtons())) return;
      await chrome.scripting.registerContentScripts([
        {
          id: TRACKS_SCRIPT_ID,
          js: [TRACKS_FILE],
          matches,
          allFrames: true,
          runAt: 'document_start',
          world: 'MAIN',
        },
      ]);
    });
    this.syncing = run.catch(() => undefined);
    return run;
  }

  private add(tab: chrome.tabs.Tab, tabId: number): Promise<void> {
    return this.store.update((s) =>
      s.tabs.some((t) => t.tabId === tabId) ? s : { ...s, tabs: [...s.tabs, merge(undefined, tab, tabId)] },
    );
  }

  private recordFrame(tabId: number, report: FrameState): Promise<void> {
    return this.setFrames(tabId, (frames) => {
      const known = frames.find((f) => f.frameId === report.frameId);
      if (
        known &&
        (known.observedAt > report.observedAt ||
          (report.elements.length === 0 && report.documentId !== known.documentId))
      )
        return frames;
      const rest = frames.filter((f) => f.frameId !== report.frameId);
      return report.elements.length > 0 ? [...rest, report] : rest;
    });
  }

  private async setFrames(tabId: number, change: (frames: FrameState[]) => FrameState[]): Promise<void> {
    let arrived: MediaTarget[] = [];
    await this.store.update((s) => {
      const tabs = s.tabs.map((t) => {
        if (t.tabId !== tabId) return t;
        const frames = change(t.frames);
        const started = hasPlaying(frames) && !hasPlaying(t.frames);
        const before = new Set(readyIn(t.frames));
        arrived = frames.flatMap((f) =>
          f.elements
            .filter((e) => e.ready && !before.has(`${f.documentId} ${e.mediaId}`))
            .map((e) => ({ tabId, documentId: f.documentId, mediaId: e.mediaId })),
        );
        return { ...t, frames, activeAt: started ? Date.now() : t.activeAt };
      });
      // A player that is gone, or that someone started again, is no longer one that the group paused.
      const waiting = (tabs.find((t) => t.tabId === tabId)?.frames ?? []).flatMap((f) =>
        f.elements
          .filter((e) => !isPlaying(e))
          .map((e) => ({ tabId, documentId: f.documentId, mediaId: e.mediaId })),
      );
      const pausedTogether = s.pausedTogether.filter(
        (t) => t.tabId !== tabId || waiting.some((w) => sameTarget(w, t)),
      );
      return { ...s, tabs, pausedTogether };
    });
    if (arrived.length > 0) this.onReady(arrived);
  }

  /** Drops tabs with nothing to show, so the state never becomes a record of what the user has open. */
  private trim(): Promise<void> {
    return this.store.update((s) => ({ ...s, tabs: s.tabs.filter((t) => isWorthKeeping(t, s)) }));
  }
}

function isWorthKeeping(tab: TabState, state: AlloyState): boolean {
  return (
    tab.audible ||
    tab.frames.length > 0 ||
    tab.notice !== null ||
    state.sessions.some((s) => s.tabId === tab.tabId)
  );
}

function merge(known: TabState | undefined, tab: chrome.tabs.Tab, tabId: number): TabState {
  const origin = webOrigin(tab.url);
  return {
    tabId,
    windowId: tab.windowId,
    origin,
    title: origin === null ? null : (tab.title ?? '').slice(0, 300) || null,
    incognito: tab.incognito,
    audible: tab.audible ?? false,
    muted: tab.mutedInfo?.muted ?? false,
    activeAt: known?.activeAt ?? 0,
    frames: origin === null || origin !== known?.origin ? [] : known.frames,
    notice: known?.notice ?? null,
  };
}
