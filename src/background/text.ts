import { baseName } from '../core/downloads.ts';
import { AlloyError } from '../core/errors.ts';
import type { MediaTarget } from '../core/model.ts';
import {
  exportText,
  shiftCues,
  type CaptionStyle,
  type Cue,
  type CueSet,
  type ExportFormat,
  type TrackInfo,
} from '../core/timedtext.ts';
import type { Preferences } from './preferences.ts';
import type { StateStore } from './store.ts';
import type { TabRegistry } from './tabs.ts';

/**
 * Reads text tracks for a view that asks, and shows Alloy's own captions. Text passes through here and is
 * kept nowhere: not in the shared state, not on disk.
 */
export class TextCoordinator {
  private readonly store: StateStore;
  private readonly tabs: TabRegistry;
  private readonly preferences: Preferences;
  constructor(store: StateStore, tabs: TabRegistry, preferences: Preferences) {
    this.store = store;
    this.tabs = tabs;
    this.preferences = preferences;
  }

  async open(target: MediaTarget, trackId: string): Promise<CueSet> {
    const text = await this.tabs.text(target, { action: 'open', trackId });
    if (text?.trackId !== trackId) throw new AlloyError('track-gone');
    return text;
  }

  async import(target: MediaTarget, name: string, cues: Cue[]): Promise<CueSet> {
    const text = await this.tabs.text(target, { action: 'import', name, cues });
    if (!text) throw new AlloyError('stale-target');
    return text;
  }

  async show(target: MediaTarget, trackId: string, offset: number, hidesSite: boolean): Promise<void> {
    const { captions: style } = await this.preferences.read();
    await this.tabs.text(target, { action: 'show', layer: { trackId, offset, style, hidesSite } });
  }

  async hide(target: MediaTarget): Promise<void> {
    await this.tabs.text(target, { action: 'hide' });
  }

  /** The look is one setting for all captions Alloy shows, so those on screen follow it. */
  async restyle(style: CaptionStyle): Promise<void> {
    const { tabs } = await this.store.read();
    await Promise.allSettled(
      tabs.flatMap(({ tabId, frames }) =>
        frames.flatMap(({ documentId, elements }) =>
          elements
            .filter((e) => e.layer !== null)
            .map((e) =>
              this.tabs.text({ tabId, documentId, mediaId: e.mediaId }, { action: 'style', style }),
            ),
        ),
      ),
    );
  }

  /**
   * Writes a file's content from what the player holds now. The view that asked saves it. What the user saw is
   * named by its revision, so a track that changed since is not exported in its place.
   */
  async export(
    target: MediaTarget,
    trackId: string,
    revision: string,
    format: ExportFormat,
    offset: number,
  ): Promise<{ name: string; text: string }> {
    const tab = await chrome.tabs.get(target.tabId).catch(() => null);
    if (!tab) throw new AlloyError('stale-target');
    // Chrome would list the file in the ordinary profile. Anything but a clear no counts as Incognito.
    if ((tab.incognito as unknown) !== false) throw new AlloyError('text-incognito');
    const { element, report } = await this.tabs.sample(target);
    if (element.textBlock)
      throw new AlloyError(element.textBlock === 'protected' ? 'text-protected' : 'text-disabled');
    const track = element.textTracks.find((t) => t.trackId === trackId);
    const text = await this.open(target, trackId);
    if (!track || text.revision !== revision) throw new AlloyError('track-gone');
    const title = report.title ?? tab.title ?? '';
    const about = { title, track: describeTrack(track), offset };
    const cues = shiftCues(text.cues, offset);
    if (cues.length === 0) throw new AlloyError('text-empty');
    const content = exportText(cues, format, about);
    return {
      name: `${baseName(title, 'Captions')}${track.language ? `.${track.language}` : ''}.${format}`,
      text: content,
    };
  }
}

/** Only what the page declared. Nothing is guessed from an address or from the words. */
const describeTrack = ({ label, language, kind, origin }: TrackInfo): string =>
  [label, language, origin === 'file' ? 'opened from a file' : kind].filter(Boolean).join(', ');
