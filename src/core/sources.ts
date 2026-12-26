// Turns the shared state into the ordered list both surfaces show. Pure, so they cannot disagree.
import {
  bookmarkCapability,
  elementCapabilities,
  saveCapability,
  tabCapabilities,
  type Capability,
  type ElementFeature,
  type TabCapabilities,
} from './capabilities.ts';
import {
  artworkUrl,
  type AlloyState,
  type CaptureSession,
  type ElementState,
  type MediaTarget,
  sameTarget,
  type SeekRange,
  type TabState,
} from './model.ts';
import type { ErrorCode } from './errors.ts';

export interface Player {
  target: MediaTarget;
  element: ElementState;
  can: Record<ElementFeature | 'save' | 'bookmark', Capability>;
  /** Track commands the site offers. They act on the page's current queue, so only the lead player has them. */
  tracks: { previous: boolean; next: boolean };
}

export interface Source {
  tabId: number;
  title: string;
  /** The site as Chrome names it, for what is kept per site. */
  origin: string | null;
  artist: string | null;
  site: string | null;
  incognito: boolean;
  artwork: string | null;
  audible: boolean;
  playing: boolean;
  muted: boolean;
  session: CaptureSession | null;
  /** The player the main controls act on, then the others in the tab. */
  players: Player[];
  can: TabCapabilities;
  notice: ErrorCode | null;
}

export const isPlaying = (e: ElementState) => !e.paused && !e.ended && e.hasSource && e.errorCode === null;

/** Where playback is now, given when it was last read. */
export function positionAt(e: ElementState, now: number): number {
  const elapsed = isPlaying(e) && e.advancing ? (Math.max(0, now - e.at) / 1000) * e.rate : 0;
  const time = Math.max(0, e.time + elapsed);
  const { range } = e;
  // Inside a repeated part the player goes back to the start mark on its own, and does not report every time.
  if (range?.on && range.end !== null && e.time < range.end && time >= range.end)
    return range.start + ((time - range.start) % (range.end - range.start));
  return e.duration === null ? time : Math.min(time, e.duration);
}

/** Select the nearest reachable point, including discontinuous and rolling live windows. */
export function seekPosition(ranges: readonly SeekRange[], wanted: number): number | null {
  let best: number | null = null;
  for (const { start, end } of ranges) {
    if (end <= start) continue;
    const candidate = Math.min(end, Math.max(start, wanted));
    if (best === null || Math.abs(candidate - wanted) < Math.abs(best - wanted)) best = candidate;
  }
  return best;
}

function rank(e: ElementState): number {
  return (isPlaying(e) ? 4 : 0) + (e.errorCode === null ? 2 : 0) + (e.visible ? 1 : 0);
}

function toSource(tab: TabState, session: CaptureSession | undefined, siteAccess: string[]): Source {
  const found = tab.frames
    .flatMap((frame) => frame.elements.filter((e) => e.hasSource).map((element) => ({ frame, element })))
    .sort(
      (a, b) =>
        rank(b.element) - rank(a.element) ||
        b.element.activeAt - a.element.activeAt ||
        Number(a.element.muted) - Number(b.element.muted),
    );
  const lead = found[0]?.frame;
  const site = tab.origin === null ? null : new URL(tab.origin).host.replace(/^www\./, '');
  return {
    tabId: tab.tabId,
    title: lead?.title ?? tab.title ?? site ?? 'Another tab',
    origin: tab.origin,
    artist: lead?.artist ?? null,
    site,
    incognito: tab.incognito,
    artwork: artworkUrl(lead?.artwork, tab.origin),
    audible: tab.audible,
    playing: tab.audible || found.some((f) => isPlaying(f.element)),
    muted: session ? session.muted : tab.muted,
    session: session ?? null,
    players: found.map(({ frame, element }, i) => ({
      target: { tabId: tab.tabId, documentId: frame.documentId, mediaId: element.mediaId },
      element,
      can: {
        ...elementCapabilities(element),
        save: saveCapability(element, tab),
        bookmark: bookmarkCapability(element, tab),
      },
      tracks: i === 0 ? frame.tracks : { previous: false, next: false },
    })),
    can: tabCapabilities(tab, session, siteAccess),
    notice: tab.notice,
  };
}

/** Playing first, then tabs under volume control, then the most recently active. */
export function listSources(state: AlloyState): Source[] {
  const sessions = new Map(state.sessions.map((s) => [s.tabId, s]));
  return state.tabs
    .map((tab) => ({ tab, source: toSource(tab, sessions.get(tab.tabId), state.siteAccess) }))
    .filter(({ source: s }) => s.audible || s.session || s.notice || s.players.length > 0)
    .sort(
      (a, b) =>
        Number(b.source.playing) - Number(a.source.playing) ||
        Number(b.source.session !== null) - Number(a.source.session !== null) ||
        b.tab.activeAt - a.tab.activeAt ||
        a.tab.tabId - b.tab.tabId,
    )
    .map(({ source }) => source);
}

/** The source the now-playing area shows: the first one with a player Alloy can control. */
export function nowPlaying(sources: readonly Source[]): Source | null {
  return (
    sources.find((s) => s.players.some((p) => isPlaying(p.element))) ??
    sources.find((s) => s.players.length > 0) ??
    null
  );
}

export type Activity = 'playing' | 'loading' | 'paused' | 'ended' | 'error' | 'audible' | 'hidden';

/** The one word for what a source is doing, from what Chrome and the page last reported. */
export function activity(source: Source): Activity {
  const lead = source.players[0]?.element;
  if (!lead) return source.can.discovery.status === 'permission-required' ? 'hidden' : 'audible';
  if (lead.errorCode !== null) return 'error';
  if (isPlaying(lead)) return lead.advancing ? 'playing' : 'loading';
  if (lead.ended) return 'ended';
  return lead.ready ? 'paused' : 'loading';
}

export interface GroupScope {
  /** Every player that is playing. */
  pause: MediaTarget[];
  /** Making sound, but with no player Alloy can reach. Reported, because pausing will miss them. */
  unreachable: Source[];
  /** The main player of each tab where nothing plays. */
  play: MediaTarget[];
  /** What the last group pause stopped, as far as it is still there and still paused. */
  resume: MediaTarget[];
  mute: number[];
  /** Only tabs a group mute silenced. */
  unmute: number[];
}

/** What each group action would touch right now. The views show these numbers and send these targets. */
export function groupScope(state: AlloyState, sources: readonly Source[]): GroupScope {
  const players = sources.flatMap((s) => s.players);
  const leads = sources.flatMap((s) =>
    s.players.some((p) => isPlaying(p.element)) ? [] : s.players.slice(0, 1),
  );
  return {
    pause: players.filter((p) => isPlaying(p.element)).map((p) => p.target),
    unreachable: sources.filter((s) => s.audible && s.players.length === 0),
    play: leads.filter((p) => p.can.play.status === 'supported').map((p) => p.target),
    resume: players
      .filter((p) => !isPlaying(p.element) && state.pausedTogether.some((t) => sameTarget(t, p.target)))
      .map((p) => p.target),
    mute: sources.filter((s) => !s.muted).map((s) => s.tabId),
    unmute: sources.filter((s) => s.muted && state.mutedTogether.includes(s.tabId)).map((s) => s.tabId),
  };
}
