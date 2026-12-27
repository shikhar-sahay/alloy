// Keeps one element of Alloy's above a video, wherever the page puts the video. Captions and the speed control
// each have their own. The element is a popover, because only those can stand above a page in full screen.

/** Elements of Alloy's on a page. The agent does not look inside them. */
export const CAPTIONS_TAG = 'alloy-captions';
export const SPEED_TAG = 'alloy-speed';

export class Pin {
  readonly host: HTMLElement;
  /** Closed, so page scripts cannot read or press what is in it. */
  readonly root: ShadowRoot;
  private readonly video: HTMLVideoElement;
  private readonly room: ResizeObserver;
  private readonly onPlace: (rect: DOMRect) => void;
  private readonly pressed: boolean;

  /** `pressed` is for an element the user can press, which has to be inside whatever is in full screen. */
  constructor(video: HTMLVideoElement, tag: string, onPlace: (rect: DOMRect) => void, pressed = false) {
    this.video = video;
    this.onPlace = onPlace;
    this.pressed = pressed;
    this.host = document.createElement(tag);
    this.host.popover = 'manual';
    this.root = this.host.attachShadow({ mode: 'closed' });
    this.room = new ResizeObserver(this.place);
  }

  attach(): void {
    document.documentElement.append(this.host);
    this.room.observe(this.video);
    addEventListener('scroll', this.place, { capture: true, passive: true });
    addEventListener('resize', this.place);
    document.addEventListener('fullscreenchange', this.raise);
    this.raise();
  }

  remove(): void {
    this.room.disconnect();
    removeEventListener('scroll', this.place, true);
    removeEventListener('resize', this.place);
    document.removeEventListener('fullscreenchange', this.raise);
    this.host.remove();
  }

  /** Full screen puts its element above everything that was there before, so this goes on top again. */
  readonly raise = (): void => {
    const full = document.fullscreenElement;
    // Chrome makes everything outside the element in full screen inert. It is drawn, but nothing can press it.
    // A video cannot hold an element that shows, and neither can one whose shadow tree has no place for it.
    const home = this.pressed && full && full !== this.video ? full : document.documentElement;
    if (this.host.parentNode !== home) home.append(this.host);
    if (home === full && chrome.dom.openOrClosedShadowRoot(full as HTMLElement) && !this.host.assignedSlot)
      document.documentElement.append(this.host);
    if (this.host.matches(':popover-open')) this.host.hidePopover();
    this.host.showPopover();
    this.place();
  };

  /** Whether the pointer and the keyboard get to it. */
  get reachable(): boolean {
    const full = document.fullscreenElement;
    return !full || full.contains(this.host);
  }

  readonly place = (): void => this.onPlace(this.video.getBoundingClientRect());

  style(properties: Record<string, string>): void {
    for (const [name, value] of Object.entries(properties))
      this.host.style.setProperty(name, value, 'important');
  }
}

/** Whether any of it is in the window. */
export const inView = ({ left, top, right, bottom, width, height }: DOMRect) =>
  width > 0 && height > 0 && right > 0 && bottom > 0 && left < innerWidth && top < innerHeight;
