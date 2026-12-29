// What can be done with a source, and if not, why. Views render these. They never guess.
import type { SaveBlock, Stream } from './downloads.ts';
import {
  hasAllSites,
  type AlloyState,
  type CaptureSession,
  type ElementState,
  type TabState,
} from './model.ts';

import type { TrackInfo } from './timedtext.ts';

export type Status =
  'supported' | 'unsupported' | 'permission-required' | 'activation-required' | 'unavailable' | 'error';

export interface Capability {
  status: Status;
  reason: string | null;
}

const yes: Capability = { status: 'supported', reason: null };
const no = (status: Exclude<Status, 'supported'>, reason: string): Capability => ({ status, reason });

export const ELEMENT_FEATURES = [
  'play',
  'pause',
  'seek',
  'rate',
  'pip',
  'subtitles',
  'loop',
  'range',
  'frame',
  'look',
] as const;
export type ElementFeature = (typeof ELEMENT_FEATURES)[number];

export function elementCapabilities(e: ElementState): Record<ElementFeature, Capability> {
  if (e.errorCode !== null || !e.hasSource) {
    const broken = e.hasSource
      ? no('error', 'The site could not load this media')
      : no('unavailable', 'Nothing is loaded in this player');
    return Object.fromEntries(ELEMENT_FEATURES.map((f) => [f, broken])) as Record<ElementFeature, Capability>;
  }
  const loading = no('unavailable', 'This media is still loading');
  const seek =
    e.seekable.length > 0 ? yes : e.ready ? no('unsupported', 'This media is not seekable') : loading;
  const live = no('unsupported', 'A live stream has no end to repeat from');
  const forVideo = (what: string, can: Capability) =>
    e.kind === 'audio' ? no('unsupported', `${what} need a video`) : can;
  return {
    play: yes,
    pause: yes,
    rate: yes,
    seek,
    loop: seek !== yes ? seek : e.duration === null ? live : yes,
    range: seek,
    frame: forVideo('Frame steps', seek),
    look: forVideo('Picture controls', e.ready ? yes : loading),
    pip:
      e.kind === 'audio'
        ? no('unsupported', 'Picture-in-Picture needs a video')
        : e.pip === 'disabled'
          ? no('unsupported', 'This site turned off Picture-in-Picture')
          : e.pip === 'none'
            ? loading
            : yes,
    subtitles: e.textTracks.some((t) => t.kind !== 'metadata')
      ? yes
      : no('unsupported', 'The browser has no text track for this player'),
  };
}

const SAVE_REASONS: Record<SaveBlock, [Exclude<Status, 'supported'>, string]> = {
  nothing: ['unavailable', 'Nothing is loaded in this player'],
  loading: ['unavailable', 'This media is still loading'],
  live: ['unsupported', 'A live stream has no finished file'],
  stream: ['unsupported', 'The site streams this in pieces, so there is no single file'],
  segmented: ['unsupported', 'This is a playlist of short segments, not a single file'],
  protected: ['unsupported', 'This media is protected against copying'],
  format: ['unsupported', 'Alloy does not know this kind of file'],
  'private-link': ['unsupported', 'The link is personal or expires, so Alloy leaves it alone'],
  'site-disabled': ['unsupported', 'The site turned off saving for this player'],
  'cross-origin-file': [
    'unsupported',
    'The player does not offer this file from the other site as an anonymous direct source',
  ],
};

const STREAM_REASONS: Record<Stream, string> = {
  hls: 'This is an HLS stream: a playlist of short segments, not a single file',
  dash: 'This is a DASH stream: a list of short segments, not a single file',
  live: 'This is live, so there is no finished file',
  pieces: 'The site sends this in pieces, so there is no single file',
  device: 'This comes from a call, a camera or another page element, not from a file',
};

/** Whether this player holds a file Alloy may save. Chrome's download permission is a separate question. */
export function saveCapability(e: ElementState, tab: TabState): Capability {
  if (tab.incognito) return no('unsupported', 'Alloy does not save from Incognito tabs');
  if (e.saving.stream) return no('unsupported', STREAM_REASONS[e.saving.stream]);
  if (e.saving.block) return no(...SAVE_REASONS[e.saving.block]);
  return e.saving.files.length > 0 ? yes : no(...SAVE_REASONS.nothing);
}

/** Whether the words of one track can be read, and if not, why. */
export function trackCapability(track: TrackInfo): Capability {
  if (track.kind === 'metadata') return no('unsupported', 'This track holds data for the page, not text');
  if (track.state === 'failed')
    return no(
      'error',
      'Chrome could not load this track. The file is missing, is not WebVTT, or comes from a site that does not share it',
    );
  return track.state === 'ready' && track.cues === 0 ? no('unavailable', 'This track is empty') : yes;
}

/** Whether text of this player may be saved. Reading along is a separate question. */
export function textExportCapability(e: ElementState, incognito: boolean): Capability {
  if (incognito) return no('unsupported', 'Alloy does not save from Incognito tabs');
  if (e.textBlock === 'protected') return no('unsupported', 'This media is protected against copying');
  if (e.textBlock === 'site-disabled') return no('unsupported', 'The site turned off saving for this player');
  return yes;
}

/** Whether a moment in this player can be found again later. */
export function bookmarkCapability(e: ElementState, tab: TabState): Capability {
  if (tab.incognito) return no('unsupported', 'Alloy does not keep bookmarks from Incognito tabs');
  const { seek } = elementCapabilities(e);
  if (seek !== yes) return seek;
  return e.duration === null ? no('unsupported', 'A live stream has no fixed times to come back to') : yes;
}

export interface TabCapabilities {
  /** Seeing players on the page. */
  discovery: Capability;
  /** Chrome's own tab mute. */
  mute: Capability;
  /** Taking over the tab's audio, after the user turns it on. */
  capture: Capability;
  /** Changing captured audio: volume now, equalization and the rest later. */
  processing: Capability;
}

export function tabCapabilities(
  tab: TabState,
  session: CaptureSession | undefined,
  siteAccess: AlloyState['siteAccess'],
): TabCapabilities {
  const hidden = tab.origin === null;
  const active = session?.status === 'active';
  return {
    discovery: !hidden
      ? yes
      : hasAllSites(siteAccess)
        ? no('unsupported', 'Chrome does not allow extensions on this page')
        : no('permission-required', 'Alloy cannot see this site yet'),
    mute: yes,
    capture: active
      ? yes
      : session
        ? no('unavailable', 'Starting')
        : no('activation-required', 'Turn on volume control for this tab'),
    processing: active ? yes : no('activation-required', 'Turn on volume control first'),
  };
}
