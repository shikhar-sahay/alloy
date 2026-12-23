// Turns the shared state into the ordered list both surfaces show. Pure, so they cannot disagree.
import {
  elementCapabilities,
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
  type SeekRange,
  type TabState,
} from './model.ts';
import type { ErrorCode } from './errors.ts';

export interface Player {
  target: MediaTarget;
  element: ElementState;
  can: Record<ElementFeature, Capability>;
}

export interface Source {
  tabId: number;
  title: string;
  artist: string | null;
  site: string | null;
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
    artist: lead?.artist ?? null,
    site,
    artwork: artworkUrl(lead?.artwork, tab.origin),
    audible: tab.audible,
    playing: tab.audible || found.some((f) => isPlaying(f.element)),
    muted: session ? session.muted : tab.muted,
    session: session ?? null,
    players: found.map(({ frame, element }) => ({
      target: { tabId: tab.tabId, documentId: frame.documentId, mediaId: element.mediaId },
      element,
      can: elementCapabilities(element),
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
