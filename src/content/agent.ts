// Runs inside web pages, in Chrome's isolated world. It watches audio and video elements, reports what it
// sees, and acts only on the element it is told to. It never changes the page's own markup or scripts.
import type { ErrorCode } from '../core/errors.ts';
import { LIMITS, type ElementState, type FrameReport, type MediaAction } from '../core/model.ts';

export type CommandResult = { ok: true } | { ok: false; code: ErrorCode };

export interface AgentApi {
  isAlive(): boolean;
  report(): FrameReport;
  command(mediaId: string, action: MediaAction, value: number | null): Promise<CommandResult>;
}

const EVENTS = [
  'play',
  'pause',
  'ended',
  'emptied',
  'loadedmetadata',
  'durationchange',
  'seeked',
  'ratechange',
  'volumechange',
  'error',
  'enterpictureinpicture',
  'leavepictureinpicture',
];
const REPORT_DELAY = 100;
/** Players often set their title just after playback starts, and nothing announces it. */
const METADATA_DELAY = 1500;

const clean = (value: string | null | undefined, max: number = LIMITS.text): string | null =>
  // Control and direction-changing characters could disguise a title.
  value
    ?.replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .trim()
    .slice(0, max) || null;

class Agent implements AgentApi {
  private readonly ids = new WeakMap<HTMLMediaElement, string>();
  private readonly elements = new Map<string, WeakRef<HTMLMediaElement>>();
  private readonly roots = new Set<Document | ShadowRoot>();
  private readonly observer = new MutationObserver((records) => this.onMutation(records));
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastSent = '';
  private sentElements = false;
  private eventSeen = false;

  constructor() {
    this.watch(document);
    // The page may come back from the back-forward cache with its players intact.
    addEventListener('pageshow', this.onEvent);
    addEventListener('pagehide', () => this.send({ title: null, artist: null, artwork: null, elements: [] }));
  }

  /** False once the extension that injected this agent has been reloaded or removed. */
  isAlive(): boolean {
    return Boolean((chrome.runtime as typeof chrome.runtime | undefined)?.id);
  }

  report(): FrameReport {
    const found = [...this.roots].flatMap((root) => [
      ...root.querySelectorAll<HTMLMediaElement>('audio, video'),
    ]);
    const media = navigator.mediaSession.metadata;
    const artwork = media?.artwork.at(-1)?.src;
    return {
      title: clean(media?.title) ?? (window === top ? clean(document.title) : null),
      artist: clean(media?.artist),
      artwork: artwork?.startsWith('https:') && artwork.length <= LIMITS.url ? artwork : null,
      elements: found.slice(0, LIMITS.elements).map((el) => this.describe(el)),
    };
  }

  async command(mediaId: string, action: MediaAction, value: number | null): Promise<CommandResult> {
    const el = this.elements.get(mediaId)?.deref();
    if (!el?.isConnected) return { ok: false, code: 'stale-target' };
    try {
      const done = await act(el, action, value);
      this.eventSeen = true;
      this.schedule(0);
      return done ? { ok: true } : { ok: false, code: 'unsupported' };
    } catch (error) {
      const blocked = error instanceof DOMException && error.name === 'NotAllowedError';
      return { ok: false, code: blocked ? 'playback-blocked' : 'unsupported' };
    }
  }

  private describe(el: HTMLMediaElement): ElementState {
    let mediaId = this.ids.get(el);
    if (!mediaId) {
      mediaId = `m${this.nextId++}`;
      this.ids.set(el, mediaId);
      this.elements.set(mediaId, new WeakRef(el));
    }
    const video = el instanceof HTMLVideoElement ? el : null;
    return {
      mediaId,
      kind: video ? 'video' : 'audio',
      hasSource: Boolean(el.currentSrc || el.srcObject),
      errorCode: el.error?.code ?? null,
      ready: el.readyState > 0,
      paused: el.paused,
      ended: el.ended,
      muted: el.muted || el.volume === 0,
      rate: el.playbackRate,
      time: el.currentTime,
      at: Date.now(),
      duration: Number.isFinite(el.duration) ? el.duration : null,
      seekable: el.seekable.length > 0,
      pip: !video
        ? 'none'
        : isInPip(video)
          ? 'active'
          : video.disablePictureInPicture || !document.pictureInPictureEnabled
            ? 'disabled'
            : video.readyState > 0 && video.videoWidth > 0
              ? 'available'
              : 'none',
      textTracks: el.textTracks.length,
    };
  }

  private watch(root: Document | ShadowRoot): void {
    if (this.roots.has(root)) return;
    this.roots.add(root);
    this.observer.observe(root, { childList: true, subtree: true });
    // Media events do not bubble, but they can be captured on the way down.
    for (const type of EVENTS) root.addEventListener(type, this.onEvent, true);
    this.watchShadowRoots(root);
  }

  private watchShadowRoots(root: ParentNode): void {
    for (const el of root.querySelectorAll<HTMLElement>('*')) this.watchShadow(el);
  }

  private watchShadow(el: Element): void {
    const shadow = el instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(el) : null;
    if (shadow) this.watch(shadow);
  }

  private onMutation(records: MutationRecord[]): void {
    for (const { addedNodes } of records) {
      for (const node of addedNodes) {
        if (!(node instanceof Element)) continue;
        this.watchShadow(node);
        this.watchShadowRoots(node);
      }
    }
    this.schedule();
  }

  private readonly onEvent = (event: Event): void => {
    this.eventSeen = true;
    this.schedule();
    if (event.type === 'play' || event.type === 'loadedmetadata') {
      setTimeout(() => this.schedule(), METADATA_DELAY);
    }
  };

  private schedule(delay = REPORT_DELAY): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      for (const root of this.roots) {
        if (root instanceof ShadowRoot && !root.host.isConnected) this.roots.delete(root);
      }
      const report = this.report();
      // Playback moves the position all the time, and a busy page changes all the time. Neither is news.
      const summary = JSON.stringify(report, (key, value: unknown) =>
        key === 'at' || key === 'time' ? undefined : value,
      );
      if (this.eventSeen || summary !== this.lastSent) this.send(report, summary);
      this.eventSeen = false;
    }, delay);
  }

  private send(report: FrameReport, summary = ''): void {
    if (!this.isAlive()) {
      this.retire();
      return;
    }
    // Frames that never held media stay silent.
    if (report.elements.length === 0 && !this.sentElements) return;
    this.sentElements = report.elements.length > 0;
    this.lastSent = summary;
    chrome.runtime.sendMessage({ to: 'worker', type: 'agent.report', params: report }).catch(() => undefined);
  }

  private retire(): void {
    this.observer.disconnect();
    for (const root of this.roots)
      for (const type of EVENTS) root.removeEventListener(type, this.onEvent, true);
    this.roots.clear();
  }
}

const isInPip = (video: HTMLVideoElement) =>
  (video.getRootNode() as Document | ShadowRoot).pictureInPictureElement === video;

/** Returns false when the element accepted the request but did not follow it, as live streams do with seeks. */
async function act(el: HTMLMediaElement, action: MediaAction, value: number | null): Promise<boolean> {
  switch (action) {
    case 'play':
      await el.play();
      return true;
    case 'pause':
      el.pause();
      return true;
    case 'skip':
    case 'seek': {
      if (value === null || el.seekable.length === 0) return false;
      const wanted = action === 'skip' ? el.currentTime + value : value;
      const target = Math.min(Math.max(wanted, 0), Number.isFinite(el.duration) ? el.duration : wanted);
      el.currentTime = target;
      return Math.abs(el.currentTime - target) < 1;
    }
    case 'rate':
      if (value === null) return false;
      el.playbackRate = value;
      return el.playbackRate === value;
    case 'pip': {
      if (!(el instanceof HTMLVideoElement)) return false;
      if (isInPip(el)) await document.exitPictureInPicture();
      else await el.requestPictureInPicture();
      return true;
    }
  }
}

const page = globalThis as typeof globalThis & { alloyAgentApi?: AgentApi };
if (!page.alloyAgentApi?.isAlive()) {
  const agent = new Agent();
  page.alloyAgentApi = agent;
  // When Chrome injects this on a granted site nobody asks for the first report, so offer it.
  if (agent.report().elements.length > 0) {
    chrome.runtime
      .sendMessage({ to: 'worker', type: 'agent.report', params: agent.report() })
      .catch(() => undefined);
  }
}
