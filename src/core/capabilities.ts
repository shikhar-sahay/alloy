// What can be done with a source, and if not, why. Views render these. They never guess.
import type { SaveBlock } from './downloads.ts';
import {
  hasAllSites,
  type AlloyState,
  type CaptureSession,
  type ElementState,
  type TabState,
} from './model.ts';

export type Status =
  'supported' | 'unsupported' | 'permission-required' | 'activation-required' | 'unavailable' | 'error';

export interface Capability {
  status: Status;
  reason: string | null;
}

const yes: Capability = { status: 'supported', reason: null };
const no = (status: Exclude<Status, 'supported'>, reason: string): Capability => ({ status, reason });

export const ELEMENT_FEATURES = ['play', 'pause', 'seek', 'rate', 'pip', 'subtitles'] as const;
export type ElementFeature = (typeof ELEMENT_FEATURES)[number];

export function elementCapabilities(e: ElementState): Record<ElementFeature, Capability> {
  if (e.errorCode !== null || !e.hasSource) {
    const broken = e.hasSource
      ? no('error', 'The site could not load this media')
      : no('unavailable', 'Nothing is loaded in this player');
    return { play: broken, pause: broken, seek: broken, rate: broken, pip: broken, subtitles: broken };
  }
  const loading = no('unavailable', 'This media is still loading');
  return {
    play: yes,
    pause: yes,
    rate: yes,
    seek: e.seekable.length > 0 ? yes : e.ready ? no('unsupported', 'This media is not seekable') : loading,
    pip:
      e.kind === 'audio'
        ? no('unsupported', 'Picture-in-Picture needs a video')
        : e.pip === 'disabled'
          ? no('unsupported', 'This site turned off Picture-in-Picture')
          : e.pip === 'none'
            ? loading
            : yes,
    subtitles: e.textTracks > 0 ? yes : no('unsupported', 'No accessible subtitles'),
  };
}

const SAVE_REASONS: Record<SaveBlock, [Exclude<Status, 'supported'>, string]> = {
  nothing: ['unavailable', 'Nothing is loaded in this player'],
  audio: ['unsupported', 'Alloy saves video files only'],
  loading: ['unavailable', 'This media is still loading'],
  live: ['unsupported', 'A live stream has no finished file'],
  stream: ['unsupported', 'The site streams this in pieces, so there is no single file'],
  segmented: ['unsupported', 'This is a playlist of short segments, not a single file'],
  protected: ['unsupported', 'This media is protected against copying'],
  format: ['unsupported', 'Alloy could not confirm an MP4 or WebM file'],
  'private-link': ['unsupported', 'The link is personal or expires, so Alloy leaves it alone'],
  'site-disabled': ['unsupported', 'The site turned off saving for this player'],
  'cross-origin-file': ['unsupported', 'The video comes from a different site, so Alloy cannot save it'],
};

/** Whether this player holds a file Alloy may save. Chrome's download permission is a separate question. */
export function saveCapability(e: ElementState, tab: TabState): Capability {
  if (tab.incognito) return no('unsupported', 'Alloy does not save from Incognito tabs');
  if (e.saving.block) return no(...SAVE_REASONS[e.saving.block]);
  return e.saving.files.length > 0 ? yes : no(...SAVE_REASONS.nothing);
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
