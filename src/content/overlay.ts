// Alloy's own captions over one video. They live in one element of Alloy's, above the page and outside its
// layout, and leave with it. The site's tracks and their cues are never written to. If the site shows native
// captions, they can be hidden meanwhile, and are put back unless the site changed them itself.
import { cuesAt, firstAfter, runsOf, type CaptionStyle, type Cue, type Layer } from '../core/timedtext.ts';

export const OVERLAY_TAG = 'alloy-captions';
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
  private readonly cues: readonly Cue[];
  private readonly host = document.createElement(OVERLAY_TAG);
  private readonly box = document.createElement('div');
  private readonly room = new ResizeObserver(() => this.place());
  private readonly hidden = new Set<TextTrack>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Which cues are drawn. Null when they have to be drawn anew. */
  private shown: string | null = null;

  constructor(video: HTMLVideoElement, layer: Layer, cues: readonly Cue[]) {
    this.video = video;
    this.layer = layer;
    this.cues = cues;
    this.host.popover = 'manual';
    this.host.attachShadow({ mode: 'closed' }).append(this.box);
    document.documentElement.append(this.host);
    for (const type of PLAYER_EVENTS) video.addEventListener(type, this.update);
    this.room.observe(video);
    addEventListener('scroll', this.place, { capture: true, passive: true });
    addEventListener('resize', this.place);
    document.addEventListener('fullscreenchange', this.raise);
    this.raise();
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
    this.room.disconnect();
    for (const type of PLAYER_EVENTS) this.video.removeEventListener(type, this.update);
    removeEventListener('scroll', this.place, true);
    removeEventListener('resize', this.place);
    document.removeEventListener('fullscreenchange', this.raise);
    this.host.remove();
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

  /** Full screen puts its element above everything that was there before, so the captions go on top again. */
  private readonly raise = (): void => {
    if (!this.host.isConnected) document.documentElement.append(this.host);
    if (this.host.matches(':popover-open')) this.host.hidePopover();
    this.host.showPopover();
    this.place();
  };

  /** Draws what belongs to the present position, and wakes up again when that changes. */
  private readonly update = (): void => {
    clearTimeout(this.timer);
    this.timer = undefined;
    const time = this.video.currentTime - this.layer.offset;
    const now = cuesAt(this.cues, time);
    const key = now.join();
    if (key !== this.shown) {
      this.shown = key;
      this.box.replaceChildren(...now.map((i) => this.line(this.cues[i])));
      this.place();
    }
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

  private readonly place = (): void => {
    const { left, top, width, height } = this.video.getBoundingClientRect();
    const { size, place } = this.layer.style;
    const seen =
      Boolean(this.shown) &&
      width > 0 &&
      height > 0 &&
      left + width > 0 &&
      top + height > 0 &&
      left < innerWidth &&
      top < innerHeight;
    const font = Math.min(48, Math.max(12, height * 0.055)) * size;
    // Room for the player's own controls, which sit at the lower edge.
    const margin = Math.max(height * 0.06, this.video.controls && place === 'bottom' ? 56 : 0);
    const style: Record<string, string> = {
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
    };
    for (const [name, value] of Object.entries(style)) this.host.style.setProperty(name, value, 'important');
    this.box.style.cssText = `font:500 ${font}px/1.4 system-ui,sans-serif;text-align:center;display:grid;gap:.18em`;
  };
}
