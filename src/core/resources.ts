// What the Downloads view lists under Detected: every file, stream and text track the open players tell of.
// Pure. It adds nothing and guesses nothing: a resource is here because a player reported it.
import { textExportCapability, trackCapability, type Capability } from './capabilities.ts';
import { factsOf } from './downloads.ts';
import type { Player, Source } from './sources.ts';
import type { TrackInfo } from './timedtext.ts';

export const CATEGORIES = ['video', 'audio', 'stream', 'text'] as const;
export type Category = (typeof CATEGORIES)[number];

interface Common {
  key: string;
  title: string;
  source: Source;
  player: Player;
  /** Whether it can be saved, and if not, why. */
  can: Capability;
}
export type Resource =
  | (Common & { category: 'video' | 'audio' | 'stream' })
  | (Common & { category: 'text'; track: TrackInfo; index: number });

function categoryOf({ element }: Player): 'video' | 'audio' | 'stream' {
  if (element.saving.stream) return 'stream';
  const [file] = element.saving.files;
  return element.kind === 'audio' || (file && factsOf(file.format).kind === 'audio') ? 'audio' : 'video';
}

export function listResources(sources: readonly Source[]): Resource[] {
  return sources.flatMap((source) =>
    source.players.flatMap((player, at): Resource[] => {
      const { target, element, can } = player;
      const title = at > 0 ? `${source.title} ${at + 1}` : source.title;
      const key = `${target.tabId}:${target.documentId}:${target.mediaId}`;
      const common = { title, source, player };
      const media: Resource[] =
        element.saving.block === 'nothing'
          ? []
          : [{ ...common, key, can: can.save, category: categoryOf(player) }];
      const text = element.textTracks.flatMap((track, index): Resource[] => {
        // A file the user opened in Alloy is theirs already.
        if (track.kind === 'metadata' || track.origin !== 'page') return [];
        const readable = trackCapability(track);
        const may =
          readable.status === 'supported' ? textExportCapability(element, source.incognito) : readable;
        return [{ ...common, key: `${key}:${track.trackId}`, can: may, category: 'text', track, index }];
      });
      return [...media, ...text];
    }),
  );
}

export interface ResourceFilter {
  /** Words that all have to be there, in any order. */
  words: string;
  only: 'all' | 'ready' | 'tab';
  tabId: number | null;
}

/** `more` is whatever else the row shows, such as the name of a language. */
export function matches(r: Resource, { words, only, tabId }: ResourceFilter, more = ''): boolean {
  if (only === 'ready' && r.can.status !== 'supported') return false;
  if (only === 'tab' && r.source.tabId !== tabId) return false;
  const formats = r.player.element.saving.files.map(
    (f) => `${f.format} ${factsOf(f.format).name} ${f.label ?? ''}`,
  );
  const text = [r.title, r.source.site, r.source.artist, ...formats, more].join(' ').toLocaleLowerCase();
  return words
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((w) => text.includes(w));
}
