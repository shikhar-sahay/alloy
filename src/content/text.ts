// The text tracks of the players on a page: which there are, what they say, and Alloy's own captions made of
// them. A track is read only when the user opens it. Nothing is requested by Alloy itself: a track that is off
// is switched to hidden for a moment, and Chrome then loads it as it would for the page.
import type { ErrorCode } from '../core/errors.ts';
import {
  languageTag,
  revisionOf,
  TEXT_LIMITS,
  toCues,
  TRACK_KINDS,
  type CaptionStyle,
  type Cue,
  type CueSet,
  type Layer,
  type TrackInfo,
} from '../core/timedtext.ts';
import { Overlay } from './overlay.ts';

export type TextRequest =
  | { action: 'open'; trackId: string }
  /** Cues from a file the user chose. They belong to this media only, and are gone with it. */
  | { action: 'import'; name: string; cues: Cue[] }
  | { action: 'show'; layer: Layer }
  | { action: 'style'; style: CaptionStyle }
  | { action: 'hide' };
export type TextResult = { ok: true; text: CueSet | null } | { ok: false; code: ErrorCode };

const LOAD_WAIT = 10_000;
const MAX_FILES = 4;

interface Opened {
  info: Pick<TrackInfo, 'trackId' | 'label' | 'language'>;
  cues: Cue[];
}

const settingsOf = (cue: VTTCue): string =>
  [
    cue.vertical && `vertical:${cue.vertical}`,
    cue.line !== 'auto' && `line:${cue.line}${cue.snapToLines ? '' : '%'}`,
    cue.position !== 'auto' && `position:${cue.position}%`,
    cue.size !== 100 && `size:${cue.size}%`,
    cue.align !== 'center' && `align:${cue.align}`,
  ]
    .filter(Boolean)
    .join(' ');

const elementOf = (el: HTMLMediaElement, track: TextTrack) =>
  [...el.querySelectorAll('track')].find((t) => t.track === track);

export class TextTracks {
  private readonly ids = new WeakMap<TextTrack, string>();
  private readonly watched = new WeakSet<HTMLMediaElement>();
  private readonly files = new WeakMap<HTMLMediaElement, Opened[]>();
  private readonly overlays = new Map<HTMLMediaElement, Overlay>();
  private readonly pending = new Map<HTMLMediaElement, object>();
  /** Tracks Alloy switched on to read them, and how many readers still need them. */
  private readonly reading = new Map<TextTrack, number>();
  private nextId = 1;
  private readonly changed: () => void;
  constructor(changed: () => void) {
    this.changed = changed;
  }

  get busy(): boolean {
    return this.overlays.size > 0;
  }

  layer(el: HTMLMediaElement): Layer | null {
    return this.overlays.get(el)?.layer ?? null;
  }

  describe(el: HTMLMediaElement): TrackInfo[] {
    if (!this.watched.has(el)) {
      this.watched.add(el);
      for (const type of ['addtrack', 'removetrack', 'change'])
        el.textTracks.addEventListener(type, this.changed);
    }
    const files = (this.files.get(el) ?? []).map(({ info, cues }): TrackInfo => ({
      ...info,
      kind: 'subtitles',
      showing: false,
      state: 'ready',
      cues: cues.length,
      origin: 'file',
    }));
    const own = [...el.textTracks].slice(0, TEXT_LIMITS.tracks - files.length).map((track): TrackInfo => {
      const element = elementOf(el, track);
      const states = ['unread', 'loading', 'ready', 'failed'] as const;
      return {
        trackId: this.idOf(track),
        kind: TRACK_KINDS.find((k) => k === track.kind) ?? 'metadata',
        language: languageTag(track.language),
        label: clean(track.label),
        showing: track.mode === 'showing',
        state: element ? (states[element.readyState] ?? 'failed') : 'ready',
        cues: track.cues?.length ?? null,
        origin: 'page',
      };
    });
    return [...own, ...files];
  }

  /** The caller checks that the player still holds the same media, before and after. */
  async run(el: HTMLMediaElement, request: TextRequest, same: () => boolean): Promise<TextResult> {
    switch (request.action) {
      case 'open':
        return this.open(el, request.trackId, same);
      case 'import': {
        const files = (this.files.get(el) ?? []).slice(-(MAX_FILES - 1));
        const trackId = `f${this.nextId++}`;
        this.files.set(el, [
          ...files,
          { info: { trackId, label: clean(request.name), language: null }, cues: request.cues },
        ]);
        return {
          ok: true,
          text: { trackId, revision: revisionOf(request.cues), cues: request.cues, dropped: 0 },
        };
      }
      case 'show': {
        if (!(el instanceof HTMLVideoElement)) return { ok: false, code: 'unsupported' };
        this.pending.delete(el);
        const open = this.overlays.get(el);
        if (open?.layer.trackId === request.layer.trackId) {
          open.change(request.layer);
          return { ok: true, text: null };
        }
        const token = {};
        this.pending.set(el, token);
        try {
          const found = await this.open(el, request.layer.trackId, same);
          if (this.pending.get(el) !== token) return { ok: false, code: 'cancelled' };
          if (!found.ok || !found.text) return found;
          this.overlays.get(el)?.remove();
          const news = this.newsOf(el, request.layer.trackId);
          this.overlays.set(el, new Overlay(el, request.layer, found.text.cues, news));
          return { ok: true, text: null };
        } finally {
          if (this.pending.get(el) === token) this.pending.delete(el);
        }
      }
      case 'style': {
        const open = this.overlays.get(el);
        open?.change({ ...open.layer, style: request.style });
        return { ok: true, text: null };
      }
      case 'hide':
        this.hide(el);
        return { ok: true, text: null };
    }
  }

  /** What belonged to one media does not carry over to the next one in the same element. */
  forget(el: HTMLMediaElement): void {
    this.hide(el);
    this.files.delete(el);
  }

  sweep(keep: (el: HTMLMediaElement) => boolean): void {
    for (const el of [...this.overlays.keys()]) if (!keep(el)) this.hide(el);
    for (const el of this.pending.keys()) if (!keep(el)) this.pending.delete(el);
  }

  clearAll(): void {
    this.sweep(() => false);
  }

  /**
   * Tells when the page added cues to a track that Alloy shows, or loaded others into it. A track that is off
   * shows its cues to nobody, so there is nothing to compare then.
   */
  private newsOf(el: HTMLMediaElement, trackId: string): () => readonly Cue[] | null {
    const track = [...el.textTracks].find((t) => this.ids.get(t) === trackId);
    const mark = () => {
      const cues = track?.cues;
      return cues ? [cues.length, cues[0], cues[cues.length - 1]] : null;
    };
    let last = mark();
    return () => {
      const now = mark();
      if (!track || !now || now.every((part, i) => part === last?.[i])) return null;
      last = now;
      return read(el, track).cues;
    };
  }

  private hide(el: HTMLMediaElement): void {
    this.pending.delete(el);
    this.overlays.get(el)?.remove();
    this.overlays.delete(el);
  }

  private idOf(track: TextTrack): string {
    const known = this.ids.get(track);
    if (known) return known;
    const id = `t${this.nextId++}`;
    this.ids.set(track, id);
    return id;
  }

  private async open(el: HTMLMediaElement, trackId: string, same: () => boolean): Promise<TextResult> {
    const file = this.files.get(el)?.find((f) => f.info.trackId === trackId);
    if (file)
      return { ok: true, text: { trackId, revision: revisionOf(file.cues), cues: file.cues, dropped: 0 } };
    const find = () => [...el.textTracks].find((t) => this.ids.get(t) === trackId);
    const track = find();
    if (!track) return { ok: false, code: 'track-gone' };
    if (track.kind === 'metadata') return { ok: false, code: 'unsupported' };
    const borrowed = track.mode === 'disabled' || this.reading.has(track);
    if (borrowed) this.reading.set(track, (this.reading.get(track) ?? 0) + 1);
    if (track.mode === 'disabled') track.mode = 'hidden';
    try {
      const state = await loaded(elementOf(el, track));
      if (!same()) return { ok: false, code: 'stale-target' };
      if (find() !== track) return { ok: false, code: 'track-gone' };
      if (state !== 'ready') return { ok: false, code: state };
      const { cues, dropped } = read(el, track);
      if (cues.length === 0) return { ok: false, code: dropped > 0 ? 'text-format' : 'track-empty' };
      return { ok: true, text: { trackId, revision: revisionOf(cues), cues, dropped } };
    } finally {
      const left = (this.reading.get(track) ?? 0) - 1;
      if (borrowed && left > 0) this.reading.set(track, left);
      else if (borrowed) {
        this.reading.delete(track);
        // Back to how the site had it, unless the site changed its mind meanwhile.
        if (track.mode === 'hidden') track.mode = 'disabled';
      }
    }
  }
}

function read(el: HTMLMediaElement, track: TextTrack) {
  const length = Number.isFinite(el.duration) ? el.duration : 0;
  return toCues(
    [...(track.cues ?? [])].map((c) => ({
      start: c.startTime,
      // A cue without an end lasts until the media ends.
      end: c.endTime === Infinity ? length : c.endTime,
      text: c instanceof VTTCue ? c.text : '',
      settings: c instanceof VTTCue ? settingsOf(c) : '',
    })),
  );
}

/** Waits for Chrome to load the track. One without an element of its own is there already. */
async function loaded(
  element: HTMLTrackElement | undefined,
): Promise<'ready' | 'track-failed' | 'track-loading'> {
  if (!element) return 'ready';
  if (element.readyState < 2)
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        element.removeEventListener('load', done);
        element.removeEventListener('error', done);
        resolve();
      };
      const timer = setTimeout(done, LOAD_WAIT);
      element.addEventListener('load', done);
      element.addEventListener('error', done);
    });
  return element.readyState === 2 ? 'ready' : element.readyState === 3 ? 'track-failed' : 'track-loading';
}

const clean = (value: string): string | null =>
  value
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .trim()
    .slice(0, 120) || null;
