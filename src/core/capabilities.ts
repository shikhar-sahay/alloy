// What can be done with a source, and if not, why. Views render these. They never guess.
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
    seek:
      e.seekable && e.duration !== null ? yes : e.ready ? no('unsupported', 'Live or not seekable') : loading,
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
