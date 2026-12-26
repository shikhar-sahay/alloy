import { AlloyError } from '../core/errors.ts';
import { webOrigin, type ElementState, type MediaTarget } from '../core/model.ts';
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
  constructor(store: StateStore, tabs: TabRegistry, preferences: Preferences) {
    this.store = store;
    this.tabs = tabs;
    this.preferences = preferences;
  }

  /** Gives new players what their site was set to. The page agent makes sure that happens once per media. */
  async welcome(targets: readonly MediaTarget[]): Promise<void> {
    const tab = targets[0] && (await this.store.tab(targets[0].tabId));
    if (!tab?.origin) return;
    const site = (await this.preferences.playback()).sites.find((s) => s.origin === tab.origin);
    if (!site) return;
    const { rate, pitch, look } = site;
    await Promise.allSettled(
      targets.map((target) =>
        this.tabs.adjust(target, { action: 'profile', profile: { rate, pitch, look } }),
      ),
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

  bookmark(target: MediaTarget): Promise<void> {
    return this.preferences.addBookmark(async () => {
      const { element, url, title } = await this.look(target, 'bookmark-incognito');
      const address = pageAddress(url);
      const { kind, duration, time } = element;
      if (address === null || duration === null || duration <= 0) throw new AlloyError('unsupported');
      return {
        id: crypto.randomUUID(),
        address,
        title: title ?? new URL(address).host,
        kind,
        time: Math.min(Math.max(0, time), duration),
        duration,
        savedAt: Date.now(),
      } satisfies Bookmark;
    });
  }

  /**
   * Finds the bookmark's page among the open tabs or opens it, then moves the one player that fits. How it went
   * is part of the shared state, because the popup closes as soon as another tab comes to the front.
   */
  async open(id: string): Promise<void> {
    const bookmark = (await this.preferences.playback()).bookmarks.find((b) => b.id === id);
    if (!bookmark) throw new AlloyError('no-bookmark');
    const at = Date.now();
    const report = (status: 'opening' | 'done' | 'failed', code: AlloyError['code'] | null = null) =>
      this.store.update((s) =>
        // A later choice has replaced this one, and its result must stand.
        status !== 'opening' && s.jump?.at !== at ? s : { ...s, jump: { bookmarkId: id, status, code, at } },
      );
    await report('opening');
    try {
      await this.goTo(bookmark, async () => (await this.store.read()).jump?.at === at);
      await report('done');
    } catch (error) {
      const code = error instanceof AlloyError ? error.code : 'internal';
      await report('failed', code);
      throw error;
    }
  }

  private async goTo(bookmark: Bookmark, wanted: () => Promise<boolean>): Promise<void> {
    const open = (await chrome.tabs.query({})).filter(
      (t): t is chrome.tabs.Tab & { id: number } =>
        t.id !== undefined && !t.incognito && pageAddress(t.url) === bookmark.address,
    );
    const found = open.find((t) => t.active) ?? open[0];
    // Only an address that would also be written today is ever opened, which leaves no room for other schemes.
    if (pageAddress(bookmark.address) !== bookmark.address) throw new AlloyError('no-bookmark');
    const tab = found ?? (await chrome.tabs.create({ url: bookmark.address }));
    if (tab.id === undefined) throw new AlloyError('stale-target');
    const tabId = tab.id;
    if (found) await this.tabs.focus(tabId);
    const deadline = Date.now() + OPEN_WAIT;
    let seen = false;
    let ambiguous = false;
    while (Date.now() < deadline && (await wanted())) {
      const now = await chrome.tabs.get(tabId).catch(() => null);
      if (!now) throw new AlloyError('stale-target');
      if (now.status === 'complete') {
        // Without access Chrome hides the address, and nothing in the page can be reached however long this waits.
        if (now.url === undefined) throw new AlloyError('bookmark-access');
        await this.tabs.scan(tabId);
        const players = ((await this.store.tab(tabId))?.frames ?? []).flatMap((f) =>
          f.elements.map((element) => ({
            element,
            target: { tabId, documentId: f.documentId, mediaId: element.mediaId },
          })),
        );
        seen ||= players.some((p) => p.element.ready);
        const matching = players.filter(
          (p) => p.element.errorCode === null && fitsBookmark(bookmark, p.element),
        );
        ambiguous = matching.length > 1;
        const [match] = matching;
        if (match && !ambiguous) {
          if (pageAddress(now.url) !== bookmark.address) throw new AlloyError('bookmark-mismatch');
          await this.tabs.command(match.target, 'seek', bookmark.time);
          return;
        }
        // In a tab that was open already the player had its time. There is nothing to wait for.
        if (found && seen) break;
      }
      await nap(LOOK_AGAIN);
    }
    // Someone chose another bookmark meanwhile. That is no failure of this one.
    if (!(await wanted())) return;
    throw new AlloyError(ambiguous ? 'bookmark-ambiguous' : 'bookmark-mismatch');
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
