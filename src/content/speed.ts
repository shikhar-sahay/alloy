// The speed of a video, on the video: a small number that opens into controls, and the keys that do the same.
// It decides nothing about playback. Every change goes through the agent's own rate command, and what it shows
// is what the player reports, whoever changed it.
import { PLAYBACK_RATE } from '../core/limits.ts';
import {
  actionFor,
  CORNERS,
  formatSpeed,
  keyName,
  QUICK_SPEEDS,
  readSpeed,
  stepRate,
  type Corner,
  type SpeedOverlay,
} from '../core/speed.ts';
import { inView, Pin, SPEED_TAG } from './pin.ts';

/** Below this size a video is a preview or an icon, and the control would cover it. */
const SMALLEST = { width: 200, height: 110 };
/** How long the control stays after the pointer last moved. */
const LINGER = 2500;
const MARGIN = 10;
const PRESSES = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick'] as const;

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.box { display: inline-flex; flex-direction: column; gap: 6px; max-width: 100%; color: #fff;
  font: 600 13px/1.3 system-ui, sans-serif; font-variant-numeric: tabular-nums; opacity: var(--idle);
  transition: opacity 120ms; }
.box:hover, .box:focus-within, .box.open, .box.lively { opacity: 1; }
.box.gone:not(:hover, :focus-within, .open, .lively) { opacity: 0; }
.right { align-items: flex-end; }
.bottom { flex-direction: column-reverse; }
button, input { font: inherit; color: inherit; border: 0; border-radius: 6px; background: rgb(255 255 255 / 14%);
  min-height: 28px; min-width: 28px; padding: 3px 8px; margin: 0; }
button { cursor: pointer; }
button:hover { background: rgb(255 255 255 / 26%); }
button[aria-pressed='true'] { background: #fff; color: #111; }
button[aria-disabled='true'] { opacity: .45; cursor: default; }
:focus-visible { outline: 2px solid #fff; outline-offset: 2px; box-shadow: 0 0 0 5px rgb(0 0 0 / 70%); }
.badge { align-self: flex-start; min-height: 24px; padding: 2px 8px; background: rgb(0 0 0 / 58%); touch-action: none; }
.badge:hover { background: rgb(0 0 0 / 78%); }
.right .badge { align-self: flex-end; }
.panel { display: grid; gap: 6px; padding: 8px; border-radius: 9px; background: rgb(18 19 22 / 92%);
  box-shadow: 0 4px 18px rgb(0 0 0 / 45%); }
.panel[hidden] { display: none; }
.row { display: flex; flex-wrap: wrap; gap: 5px; }
.row > * { flex: 1 0 auto; }
input { width: 64px; flex: 1 1 64px; text-align: center; background: rgb(255 255 255 / 8%); }
input[hidden] { display: none; }
input::placeholder { color: rgb(255 255 255 / 72%); }
input[aria-invalid='true'] { outline: 2px solid #ff9d95; }
.said { font-weight: 500; font-size: 12px; max-width: 220px; }
.said:empty { display: none; }
@media (prefers-reduced-motion: reduce) { .box { transition: none; } }
@media (forced-colors: active) { button, input, .panel { border: 1px solid; } }
`;

/** What the overlay needs from the agent. */
export interface SpeedHost {
  /** Sets the speed the way every other part of Alloy does. Resolves to whether the player followed. */
  rate(video: HTMLVideoElement, value: number): Promise<boolean>;
  /** The user dragged the control to another corner. */
  moved(corner: Corner): void;
}

/** What each button does, for `pressAt`. */
const presses = new WeakMap<HTMLButtonElement, () => void>();

function button(text: string, label: string, press: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.setAttribute('aria-label', label);
  presses.set(b, press);
  b.addEventListener('click', (event) => {
    // A page cannot get in here, but what it sends to the element around this must not press anything.
    if (event.isTrusted && b.getAttribute('aria-disabled') !== 'true') press();
  });
  return b;
}

class SpeedBadge {
  private readonly video: HTMLVideoElement;
  private readonly host: SpeedHost;
  private readonly pin: Pin;
  private readonly box = document.createElement('div');
  private readonly badge: HTMLButtonElement;
  private readonly panel = document.createElement('div');
  private readonly slower: HTMLButtonElement;
  private readonly faster: HTMLButtonElement;
  private readonly normal: HTMLButtonElement;
  private readonly quick: HTMLButtonElement[];
  private readonly custom = document.createElement('input');
  private readonly said = document.createElement('div');
  private config: SpeedOverlay;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private skipClick = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    video: HTMLVideoElement,
    config: SpeedOverlay,
    host: SpeedHost,
    onKey: (event: KeyboardEvent) => void,
  ) {
    this.video = video;
    this.config = config;
    this.host = host;
    this.badge = button('', '', () => {
      if (!this.skipClick) this.open(this.panel.hidden === true);
      this.skipClick = false;
    });
    this.badge.className = 'badge';
    this.badge.title = 'Playback speed. Drag to another corner.';
    this.slower = button('−', 'Slower', () => this.by(-1));
    this.faster = button('+', 'Faster', () => this.by(1));
    this.normal = button('1×', 'Normal speed', () => void this.set(1));
    this.quick = QUICK_SPEEDS.filter((s) => s !== 1).map((s) =>
      button(String(s), `${s}×`, () => void this.set(s)),
    );
    this.custom.type = 'text';
    this.custom.inputMode = 'decimal';
    this.custom.placeholder = 'Other';
    this.custom.setAttribute('aria-label', `Other speed, from ${PLAYBACK_RATE.min} to ${PLAYBACK_RATE.max}`);
    this.said.className = 'said';
    this.said.setAttribute('role', 'status');
    this.panel.className = 'panel';
    this.panel.setAttribute('role', 'group');
    this.panel.setAttribute('aria-label', 'Playback speed');
    this.panel.hidden = true;
    const row = (...items: HTMLElement[]) => {
      const div = document.createElement('div');
      div.className = 'row';
      div.append(...items);
      return div;
    };
    this.panel.append(
      row(this.slower, this.normal, this.faster),
      row(...this.quick),
      row(this.custom),
      this.said,
    );
    this.box.append(this.badge, this.panel);
    this.pin = new Pin(video, SPEED_TAG, (rect) => this.place(rect), true);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    this.pin.root.adoptedStyleSheets = [sheet];
    this.pin.root.append(this.box);
    this.listen(onKey);
    this.change(config);
    this.pin.attach();
    // Nothing announces that a page moved its video. While it plays, look now and then.
    video.addEventListener('timeupdate', this.pin.place);
    this.show();
  }

  /**
   * Presses what is drawn at this point, where Chrome does not do it: with only the video in full screen, clicks
   * go to the video although this is above it. Returns whether something was there.
   */
  pressAt(x: number, y: number, press: boolean): boolean {
    if (this.pin.reachable) return false;
    const at = [this.badge, this.slower, this.normal, this.faster, ...this.quick, this.panel].find((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    if (press && at instanceof HTMLButtonElement && at.getAttribute('aria-disabled') !== 'true')
      presses.get(at)?.();
    return at !== undefined;
  }

  private listen(onKey: (event: KeyboardEvent) => void): void {
    // The page's player listens for clicks and keys around the video. None of these are meant for it.
    for (const type of [
      'click',
      'dblclick',
      'pointerdown',
      'pointerup',
      'mousedown',
      'mouseup',
      'keyup',
      'keypress',
    ])
      this.pin.host.addEventListener(type, (event) => event.stopPropagation());
    this.pin.host.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape' && !this.panel.hidden) {
        event.preventDefault();
        this.open(false);
        this.badge.focus();
      }
      onKey(event);
    });
    this.custom.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      const value = readSpeed(this.custom.value);
      this.custom.setAttribute('aria-invalid', String(value === null));
      if (value === null) this.say(`From ${PLAYBACK_RATE.min} to ${PLAYBACK_RATE.max}`);
      else void this.set(value).then((done) => done && (this.custom.value = ''));
    });
    this.badge.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !event.isTrusted) return;
      this.skipClick = false;
      this.drag = { x: event.clientX, y: event.clientY, moved: false };
      this.badge.setPointerCapture(event.pointerId);
    });
    this.badge.addEventListener('pointermove', (event) => {
      const { drag } = this;
      if (!drag) return;
      const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
      drag.moved ||= Math.hypot(dx, dy) > 8;
      if (drag.moved) this.box.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    const drop = (event: PointerEvent) => {
      const { drag } = this;
      this.drag = null;
      this.box.style.transform = '';
      if (!drag?.moved || event.type !== 'pointerup') return;
      this.skipClick = true;
      const rect = this.video.getBoundingClientRect();
      const corner = cornerAt(rect, event.clientX, event.clientY);
      this.change({ ...this.config, corner });
      this.host.moved(corner);
    };
    this.badge.addEventListener('pointerup', drop);
    this.badge.addEventListener('pointercancel', drop);
  }

  change(config: SpeedOverlay): void {
    this.config = config;
    this.box.style.setProperty('--idle', String(config.opacity));
    this.pin.place();
    this.show();
  }

  /** Draws what the player says now. */
  show(): void {
    const rate = this.video.playbackRate;
    const text = formatSpeed(rate);
    if (this.badge.textContent !== text) {
      if (this.badge.textContent) this.enliven();
      this.badge.textContent = text;
    }
    this.badge.setAttribute('aria-label', `Playback speed ${text}`);
    this.badge.setAttribute('aria-expanded', String(!this.panel.hidden));
    this.normal.setAttribute('aria-pressed', String(rate === 1));
    QUICK_SPEEDS.filter((s) => s !== 1).forEach((s, i) =>
      this.quick[i]?.setAttribute('aria-pressed', String(s === rate)),
    );
    this.slower.setAttribute('aria-disabled', String(rate <= PLAYBACK_RATE.min));
    this.faster.setAttribute('aria-disabled', String(rate >= PLAYBACK_RATE.max));
  }

  /** Shows itself for a moment: something changed, or the pointer moved over the video. */
  enliven(): void {
    clearTimeout(this.timer);
    this.box.classList.add('lively');
    this.timer = setTimeout(() => this.box.classList.remove('lively'), LINGER);
  }

  by(direction: 1 | -1): void {
    void this.set(stepRate(this.video.playbackRate, direction * this.config.step));
  }

  async set(value: number): Promise<boolean> {
    this.say('');
    const done = await this.host.rate(this.video, value);
    this.show();
    if (!done) this.say('The site did not accept this speed.');
    return done;
  }

  open(open: boolean): void {
    this.panel.hidden = !open;
    this.box.classList.toggle('open', open);
    if (!open) {
      this.say('');
      this.custom.value = '';
      this.custom.setAttribute('aria-invalid', 'false');
    }
    this.show();
    this.pin.place();
  }

  /** Somebody is typing a speed. */
  get typing(): boolean {
    return this.pin.root.activeElement === this.custom;
  }

  place(rect?: DOMRect): void {
    const r = rect ?? this.video.getBoundingClientRect();
    const { corner, hides } = this.config;
    // Without the keyboard, a field is of no use.
    this.custom.hidden = !this.pin.reachable;
    const right = corner.endsWith('right');
    const bottom = corner.startsWith('bottom');
    this.box.className = [
      'box',
      right && 'right',
      bottom && 'bottom',
      hides && 'gone',
      !this.panel.hidden && 'open',
      this.box.classList.contains('lively') && 'lively',
    ]
      .filter(Boolean)
      .join(' ');
    // The part of the video that can be seen, so the control does not leave with a corner that scrolled away.
    const left = Math.max(r.left, 0) + MARGIN;
    const top = Math.max(r.top, 0) + MARGIN;
    const width = Math.min(r.right, innerWidth) - MARGIN - left;
    const height = Math.min(r.bottom, innerHeight) - MARGIN - top;
    // Room for the player's own controls at the lower edge.
    const lift = bottom ? Math.min(56, height / 4) : 0;
    this.pin.style({
      all: 'initial',
      display: inView(r) && width > 60 && height > 30 ? 'flex' : 'none',
      position: 'fixed',
      inset: 'auto',
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height - lift}px`,
      'justify-content': right ? 'flex-end' : 'flex-start',
      'align-items': bottom ? 'flex-end' : 'flex-start',
      margin: '0',
      padding: '0',
      border: '0',
      overflow: 'visible',
      background: 'none',
      // Only the control itself takes the pointer. The rest of this element lets everything through.
      'pointer-events': 'none',
      'z-index': '2147483647',
    });
    this.box.style.pointerEvents = 'auto';
  }

  remove(): void {
    clearTimeout(this.timer);
    this.video.removeEventListener('timeupdate', this.pin.place);
    this.pin.remove();
  }

  private say(text: string): void {
    this.said.textContent = text;
  }
}

function cornerAt(rect: DOMRect, x: number, y: number): Corner {
  const name = `${y > rect.top + rect.height / 2 ? 'bottom' : 'top'}-${x > rect.left + rect.width / 2 ? 'right' : 'left'}`;
  return CORNERS.find((c) => c === name) ?? 'top-left';
}

/** A silent loop without controls is decoration. Nobody sets its speed. */
const isDecoration = (v: HTMLVideoElement) => v.muted && v.loop && !v.controls;

const TEXT_ROLES = ['textbox', 'searchbox', 'combobox', 'spinbutton'];
const NOT_TEXT = ['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file', 'image'];

/** Whether this element takes letters, so that a key belongs to it and not to Alloy. */
function takesText(el: Element | null | undefined): boolean {
  if (!el) return false;
  if (el instanceof HTMLInputElement) return !NOT_TEXT.includes(el.type);
  return (
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLElement && el.isContentEditable) ||
    TEXT_ROLES.includes(el.getAttribute('role') ?? '')
  );
}

/** The element with the keyboard, inside open shadow trees too. */
function focused(): Element | null {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

export class SpeedOverlays {
  private config: SpeedOverlay | null = null;
  private readonly badges = new Map<HTMLVideoElement, SpeedBadge>();
  private readonly host: SpeedHost;
  /** The user put the control away on this page with its key. Forgotten with the page. */
  private away = false;
  private videos: HTMLVideoElement[] = [];

  constructor(host: SpeedHost) {
    this.host = host;
  }

  get busy(): boolean {
    return this.badges.size > 0;
  }

  configure(config: SpeedOverlay): void {
    const before = this.config;
    this.config = config;
    if (!before) {
      // Give the target and the site's delegated listeners a chance to claim the key first.
      addEventListener('keydown', this.onKey);
      addEventListener('pointermove', this.onPointer, { capture: true, passive: true });
      for (const type of PRESSES) addEventListener(type, this.onPress, true);
    }
    if (config.on && !before?.on) this.away = false;
    for (const badge of this.badges.values()) badge.change(config);
    this.sync(this.videos);
  }

  /** Gives every video that can have a control exactly one, and takes away the others. */
  sync(videos: readonly HTMLVideoElement[]): void {
    this.videos = [...videos];
    const { config } = this;
    const wanted = new Set(config?.on && !this.away ? videos.filter((v) => this.fits(v)) : []);
    for (const [video, badge] of this.badges)
      if (!wanted.has(video)) {
        this.badges.delete(video);
        badge.remove();
      }
    for (const video of wanted) {
      const badge = this.badges.get(video);
      if (badge) {
        badge.place();
        badge.show();
      } else if (config) {
        const badge = new SpeedBadge(video, config, this.host, (event) => this.takeKey(event, video));
        this.badges.set(video, badge);
      }
    }
  }

  /** Something other than a new size moved a video. */
  place(): void {
    for (const badge of this.badges.values()) badge.place();
  }

  clearAll(): void {
    for (const badge of this.badges.values()) badge.remove();
    this.badges.clear();
    this.config = null;
    this.videos = [];
    removeEventListener('keydown', this.onKey);
    removeEventListener('pointermove', this.onPointer, true);
    for (const type of PRESSES) removeEventListener(type, this.onPress, true);
  }

  private usable(v: HTMLVideoElement): boolean {
    return v.isConnected && v.readyState > 0 && !v.error;
  }

  private fits(v: HTMLVideoElement): boolean {
    if (!this.usable(v) || isDecoration(v)) return false;
    const { width, height } = v.getBoundingClientRect();
    return (
      width >= SMALLEST.width && height >= SMALLEST.height && getComputedStyle(v).visibility !== 'hidden'
    );
  }

  /** The video a key is meant for: the one in full screen, then a playing one, then the largest in view. */
  private target(): HTMLVideoElement | undefined {
    const score = (v: HTMLVideoElement) => {
      const { width, height } = v.getBoundingClientRect();
      const full = document.fullscreenElement;
      return (full && (full === v || full.contains(v)) ? 1e12 : 0) + (v.paused ? 0 : 1e9) + width * height;
    };
    return this.videos
      .filter((v) => this.fits(v) && inView(v.getBoundingClientRect()))
      .sort((a, b) => score(b) - score(a))[0];
  }

  /**
   * A site can claim a key before it reaches the window. Cancel the browser default only when Alloy acts.
   */
  private readonly onKey = (event: KeyboardEvent): void => this.takeKey(event);

  /** Keys inside a badge stay inside Alloy and apply to that badge's video. */
  private takeKey(event: KeyboardEvent, current?: HTMLVideoElement): void {
    const { config } = this;
    if (!config || !event.isTrusted || event.defaultPrevented || event.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (document.designMode === 'on') return;
    const [first] = event.composedPath();
    if (takesText(first instanceof Element ? first : null) || takesText(focused())) return;
    const action = actionFor(config, keyName(event));
    if (!action) return;
    if (event.repeat && (action === 'toggle' || action === 'reset')) return;
    const video = current ?? this.target();
    if (!video) return;
    // From out here, Alloy's own field cannot be told from the element around it.
    if ([...this.badges.values()].some((b) => b.typing)) return;
    if (action === 'toggle') {
      if (!config.on) return;
      this.away = !this.away;
      this.sync(this.videos);
    } else {
      const now = video.playbackRate;
      const wanted = action === 'reset' ? 1 : stepRate(now, action === 'faster' ? config.step : -config.step);
      if (wanted === now) return;
      void this.host.rate(video, wanted);
      if (video.playbackRate !== wanted) return;
      this.badges.get(video)?.show();
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  /** Stands in for Chrome where the control is drawn above a video that is itself in full screen. */
  private readonly onPress = (event: MouseEvent): void => {
    if (!event.isTrusted || !document.fullscreenElement) return;
    const press = event.type === 'click';
    if (![...this.badges.values()].some((b) => b.pressAt(event.clientX, event.clientY, press))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private readonly onPointer = (event: PointerEvent): void => {
    if (!this.config?.hides) return;
    for (const [video, badge] of this.badges) {
      const r = video.getBoundingClientRect();
      if (
        event.clientX >= r.left &&
        event.clientX <= r.right &&
        event.clientY >= r.top &&
        event.clientY <= r.bottom
      )
        badge.enliven();
    }
  };
}
