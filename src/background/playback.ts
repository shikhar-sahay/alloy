import { AlloyError } from '../core/errors.ts';
import { sameTarget, webOrigin, type ElementState, type Jump, type MediaTarget } from '../core/model.ts';
import {
  fitsBookmark,
  pageAddress,
  PLAIN,
  roundRate,
  type Bookmark,
  type ProfilePart,
} from '../core/playback.ts';
import type { Preferences } from './preferences.ts';
import type { StateStore } from './store.ts';
import type { TabRegistry } from './tabs.ts';

/** How long a page that was just opened gets to show the player a bookmark was made in. */
const OPEN_WAIT = 20_000;
const LOOK_AGAIN = 1000;

const nap = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What Alloy keeps about playback, and only when asked: a site's speed and picture, and bookmarks. */
export class PlaybackCoordinator {
  private readonly store: StateStore;
  private readonly tabs: TabRegistry;
  private readonly preferences: Preferences;
  // Exact instances and full URLs are worker-local. No source identifier is written to storage.
  private readonly instances = new Map<string, { target: MediaTarget; url: string }>();
  private operation = '';
  private selection: { operation: string; bookmark: Bookmark; url: string; choices: MediaTarget[] } | null =
    null;

  constructor(store: StateStore, tabs: TabRegistry, preferences: Preferences) {
    this.store = store;
    this.tabs = tabs;
    this.preferences = preferences;
  }

  /** Gives new players what their site was set to. The page agent makes sure that happens once per media. */
  async welcome(targets: readonly MediaTarget[]): Promise<void> {
    if (!targets.length) return;
    const revision = this.preferences.playbackRevision;
    const library = await this.preferences.settledPlayback();
    if (!library.sites.length) return;
    await Promise.allSettled(
      targets.map(async (target) => {
        const tab = await chrome.tabs.get(target.tabId).catch(() => null);
        const state = await this.store.tab(target.tabId);
        const origin = webOrigin(tab?.url);
        if (
          !origin ||
          tab?.incognito !== false ||
          !state?.frames.some((f) => f.frameId === 0 && f.documentId === target.documentId) ||
          revision !== this.preferences.playbackRevision
        )
          return;
        const site = library.sites.find((s) => s.origin === origin);
        if (site) {
          const { rate, pitch, look } = site;
          await this.tabs.adjust(target, { action: 'profile', profile: { rate, pitch, look } }, origin);
        }
      }),
    );
  }

  /** Reads the player and asks Chrome for the site when the record is written, not when the button was pressed. */
  keep(target: MediaTarget, part: ProfilePart): Promise<void> {
    return this.preferences.keepPlayback(async () => {
      const { element, url } = await this.look(target, 'incognito-site');
      const origin = webOrigin(url);
      if (origin === null) throw new AlloyError('site-changed');
      return part === 'speed'
        ? { origin, rate: roundRate(element.rate), pitch: element.pitch }
        : { origin, look: element.look ?? PLAIN };
    });
  }

  async preview(target: MediaTarget): Promise<string> {
    const { url } = await this.look(target, 'bookmark-incognito');
    const address = pageAddress(url);
    if (address === null) throw new AlloyError('unsupported');
    return address;
  }

  async bookmark(target: MediaTarget, expectedAddress: string): Promise<void> {
    const id = crypto.randomUUID();
    const saved: { url?: string } = {};
    await this.preferences.addBookmark(async () => {
      const { element, url, title } = await this.look(target, 'bookmark-incognito');
      const address = pageAddress(url);
      const { kind, duration, time } = element;
      if (address === null || duration === null || duration <= 0) throw new AlloyError('unsupported');
      if (address !== expectedAddress) throw new AlloyError('site-changed');
      saved.url = url;
      return {
        id,
        address,
        title: title ?? new URL(address).host,
        kind,
        time: Math.min(Math.max(0, time), duration),
        duration,
        savedAt: Date.now(),
      } satisfies Bookmark;
    });
    if (saved.url !== undefined) this.instances.set(id, { target, url: saved.url });
  }

  async delete(id: string | null): Promise<void> {
    await this.preferences.deleteBookmark(id);
    if (id === null) this.instances.clear();
    else this.instances.delete(id);
    if (this.selection && (id === null || this.selection.bookmark.id === id)) this.selection = null;
  }

  async open(id: string): Promise<void> {
    const operation = (this.operation = crypto.randomUUID());
    this.selection = null;
    const jump: Jump = { bookmarkId: id, operation, status: 'opening', code: null, at: Date.now() };
    await this.report(jump);
    try {
      const bookmark = (await this.preferences.playback()).bookmarks.find((b) => b.id === id);
      if (!bookmark) throw new AlloyError('no-bookmark');
      this.requireCurrent(operation);
      const open = await chrome.tabs.query({});
      this.requireCurrent(operation);
      const instance = this.instances.get(id);
      const candidates = open.filter(
        (tab) => (tab.incognito as unknown) === false && pageAddress(tab.url) === bookmark.address,
      );
      const found =
        candidates.find((tab) => tab.id === instance?.target.tabId && tab.url === instance?.url) ??
        candidates.find((tab) => tab.active) ??
        candidates[0];
      const tab = found ?? (await chrome.tabs.create({ url: bookmark.address }));
      this.requireCurrent(operation);
      if (tab.id === undefined) throw new AlloyError('stale-target');
      const tabId = tab.id;
      if (found) await this.tabs.focus(tabId);
      const deadline = Date.now() + OPEN_WAIT;
      while (Date.now() < deadline) {
        this.requireCurrent(operation);
        const now = await chrome.tabs.get(tabId).catch(() => null);
        if (!now || (now.incognito as unknown) !== false) throw new AlloyError('stale-target');
        if (now.status === 'complete') {
          if (now.url === undefined) throw new AlloyError('bookmark-access');
          if (pageAddress(now.url) !== bookmark.address) throw new AlloyError('bookmark-mismatch');
          await this.tabs.scan(tabId);
          const state = await this.store.tab(tabId);
          await this.checkPage(operation, tabId, now.url);
          const choices = (state?.frames ?? []).flatMap((frame) =>
            frame.elements
              .filter(
                (element) => element.ready && element.errorCode === null && fitsBookmark(bookmark, element),
              )
              .map((element) => ({ tabId, documentId: frame.documentId, mediaId: element.mediaId })),
          );
          const exact =
            instance?.url === now.url && choices.find((candidate) => sameTarget(candidate, instance.target));
          if (exact) {
            await this.seekBookmark(operation, bookmark, exact, now.url);
            await this.report({ ...jump, status: 'done' });
            return;
          }
          if (choices.length) {
            this.selection = { operation, bookmark, url: now.url, choices };
            await this.report({ ...jump, status: 'choose', choices });
            return;
          }
          if (found && state?.frames.some((frame) => frame.elements.some((element) => element.ready))) break;
        }
        await nap(LOOK_AGAIN);
      }
      throw new AlloyError('bookmark-mismatch');
    } catch (error) {
      await this.fail(jump, error);
    }
  }

  async select(operation: string, target: MediaTarget): Promise<void> {
    this.requireCurrent(operation);
    const selection = this.selection;
    if (
      !selection ||
      selection.operation !== operation ||
      !selection.choices.some((x) => sameTarget(x, target))
    )
      throw new AlloyError('stale-target');
    this.selection = null;
    const jump: Jump = {
      bookmarkId: selection.bookmark.id,
      operation,
      status: 'opening',
      code: null,
      at: Date.now(),
    };
    await this.report(jump);
    try {
      await this.seekBookmark(operation, selection.bookmark, target, selection.url);
      await this.report({ ...jump, status: 'done' });
    } catch (error) {
      await this.fail(jump, error);
    }
  }

  private async seekBookmark(
    operation: string,
    bookmark: Bookmark,
    target: MediaTarget,
    url: string,
  ): Promise<void> {
    await this.tabs.navigate(target, bookmark.time, async () => {
      await this.checkPage(operation, target.tabId, url);
      return () => this.requireCurrent(operation);
    });
    this.requireCurrent(operation);
  }

  private async checkPage(operation: string, tabId: number, url: string): Promise<void> {
    const current = await chrome.tabs.get(tabId).catch(() => null);
    this.requireCurrent(operation);
    if (!current || (current.incognito as unknown) !== false || current.url !== url)
      throw new AlloyError('bookmark-mismatch');
  }

  private requireCurrent(operation: string): void {
    if (this.operation !== operation) throw new AlloyError('cancelled');
  }

  private report(jump: Jump): Promise<void> {
    return this.store.update((state) => (this.operation === jump.operation ? { ...state, jump } : state));
  }

  private async fail(jump: Jump, error: unknown): Promise<void> {
    // Obsolete work must not replace the newer operation's status or raise a view error.
    if (this.operation !== jump.operation) return;
    const code = error instanceof AlloyError ? error.code : 'internal';
    await this.report({ ...jump, status: 'failed', code });
    if (this.operation === jump.operation) throw error;
  }

  /** The player and the page as they are now. Refuses unless Chrome says clearly that the tab is not Incognito. */
  private async look(
    target: MediaTarget,
    refusal: 'incognito-site' | 'bookmark-incognito',
  ): Promise<{ element: ElementState; url: string | undefined; title: string | null }> {
    const read = async () => {
      const tab = await chrome.tabs.get(target.tabId).catch(() => null);
      if (!tab) throw new AlloyError('stale-target');
      if ((tab.incognito as unknown) !== false) throw new AlloyError(refusal);
      return tab;
    };
    const before = await read();
    const { element, report } = await this.tabs.sample(target);
    const after = await read();
    // Within one page a site can move on to another item between the two looks.
    if (before.url !== after.url) throw new AlloyError('site-changed');
    return { element, url: after.url, title: report.title ?? after.title?.slice(0, 300) ?? null };
  }
}
