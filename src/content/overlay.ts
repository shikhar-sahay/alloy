// Alloy's own captions over one video. They live in one element of Alloy's, above the page and outside its
// layout, and leave with it. The site's tracks and their cues are never written to. If the site shows native
// captions, they can be hidden meanwhile, and are put back unless the site changed them itself.
import { cuesAt, firstAfter, runsOf, type CaptionStyle, type Cue, type Layer } from '../core/timedtext.ts';
import { CAPTIONS_TAG, inView, Pin } from './pin.ts';

const PLAYER_EVENTS = [
  'play',
  'playing',
  'pause',
  'waiting',
  'seeking',
  'seeked',
  'ratechange',
  'timeupdate',
  'ended',
];
const MAX_WAIT = 60_000;
const COLORS: Record<CaptionStyle['color'], { ink: string; box: string }> = {
  white: { ink: '255 255 255', box: '0 0 0' },
  yellow: { ink: '255 224 64', box: '0 0 0' },
  black: { ink: '0 0 0', box: '255 255 255' },
};
const OPACITY: Record<CaptionStyle['background'], number> = { solid: 1, dim: 0.72, none: 0 };

export class Overlay {
  readonly video: HTMLVideoElement;
  layer: Layer;
  private cues: readonly Cue[];
  /** New cues if the page changed the track since it was last read, and null otherwise. */
  private readonly news: () => readonly Cue[] | null;
  private readonly box = document.createElement('div');
  private readonly pin: Pin;
  private readonly hidden = new Set<TextTrack>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Which cues are drawn. Null when they have to be drawn anew. */
  private shown: string | null = null;

  constructor(
    video: HTMLVideoElement,
    layer: Layer,
    cues: readonly Cue[],
    news: () => readonly Cue[] | null,
  ) {
    this.video = video;
    this.layer = layer;
    this.cues = cues;
    this.news = news;
    this.pin = new Pin(video, CAPTIONS_TAG, (rect) => this.place(rect));
    this.pin.root.append(this.box);
    for (const type of PLAYER_EVENTS) video.addEventListener(type, this.update);
    this.pin.attach();
    this.change(layer);
  }

  change(layer: Layer): void {
    this.layer = layer;
    if (layer.hidesSite) this.hideSite();
    else this.showSite();
    this.shown = null;
    this.update();
  }

  remove(): void {
    clearTimeout(this.timer);
    for (const type of PLAYER_EVENTS) this.video.removeEventListener(type, this.update);
    this.pin.remove();
    this.showSite();
  }

  private hideSite(): void {
    for (const track of this.video.textTracks) {
      if (track.mode !== 'showing') continue;
      track.mode = 'hidden';
      this.hidden.add(track);
    }
  }

  private showSite(): void {
    for (const track of this.hidden) if (track.mode === 'hidden') track.mode = 'showing';
    this.hidden.clear();
  }

  /** Draws what belongs to the present position, and wakes up again when that changes. */
  private readonly update = (): void => {
    clearTimeout(this.timer);
    this.timer = undefined;
    const news = this.news();
    if (news) {
      this.cues = news;
      this.shown = null;
    }
    const time = this.video.currentTime - this.layer.offset;
    const now = cuesAt(this.cues, time);
    const key = now.join();
    if (key !== this.shown) {
      this.shown = key;
      this.box.replaceChildren(...now.map((i) => this.line(this.cues[i])));
    }
    // Nothing announces that a page moved its video, so this looks each time the player says something.
    this.pin.place();
    if (this.video.paused || this.video.seeking || !(this.video.playbackRate > 0)) return;
    const next = Math.min(
      this.cues[firstAfter(this.cues, time)]?.start ?? Infinity,
      ...now.map((i) => this.cues[i]?.end ?? Infinity),
    );
    if (next === Infinity) return;
    const wait = ((next - time) / this.video.playbackRate) * 1000;
    this.timer = setTimeout(this.update, Math.min(MAX_WAIT, Math.max(10, wait)));
  };

  private line(cue: Cue | undefined): HTMLElement {
    const { color, background } = this.layer.style;
    const line = document.createElement('div');
    const words = document.createElement('span');
    for (const run of runsOf(cue?.text ?? '')) {
      const piece = document.createElement('span');
      piece.textContent = run.text;
      piece.style.cssText = `font-weight:${run.b ? 700 : 500};font-style:${run.i ? 'italic' : 'normal'};text-decoration:${run.u ? 'underline' : 'none'}`;
      words.append(piece);
    }
    const { ink, box } = COLORS[color];
    // Without a box the letters need an edge, or they vanish on a picture of their own color.
    const edge =
      background === 'none'
        ? `0 0 .12em rgb(${box}),0 0 .12em rgb(${box}),0 .06em .16em rgb(${box})`
        : 'none';
    words.style.cssText = `color:rgb(${ink});background:rgb(${box} / ${OPACITY[background]});text-shadow:${edge};padding:.12em .42em;border-radius:.18em;box-decoration-break:clone;-webkit-box-decoration-break:clone;white-space:pre-wrap;overflow-wrap:anywhere`;
    words.dir = 'auto';
    line.append(words);
    return line;
  }

  private place(rect: DOMRect): void {
    const { left, top, width, height } = rect;
    const { size, place } = this.layer.style;
    const seen = Boolean(this.shown) && inView(rect);
    const font = Math.min(48, Math.max(12, height * 0.055)) * size;
    // Room for the player's own controls, which sit at the lower edge.
    const margin = Math.max(height * 0.06, this.video.controls && place === 'bottom' ? 56 : 0);
    this.pin.style({
      all: 'initial',
      display: seen ? 'flex' : 'none',
      position: 'fixed',
      inset: 'auto',
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      'flex-direction': 'column',
      'justify-content': place === 'top' ? 'flex-start' : 'flex-end',
      'box-sizing': 'border-box',
      padding: `${Math.min(margin, height / 4)}px ${width * 0.06}px`,
      overflow: 'hidden',
      margin: '0',
      border: '0',
      background: 'none',
      'pointer-events': 'none',
      'z-index': '2147483647',
    });
    this.box.style.cssText = `font:500 ${font}px/1.4 system-ui,sans-serif;text-align:center;display:grid;gap:.18em`;
  }
}
