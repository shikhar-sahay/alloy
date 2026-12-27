// Runs inside web pages, in Chrome's isolated world. It watches audio and video elements, reports what it
// sees, and acts only on the element it is told to. It changes two things on a page: the inline style of a video
// whose picture the user adjusts, which picture.ts puts back, and elements of its own above a video, which are
// captions (overlay.ts) and the speed control (speed.ts).
import type { ErrorCode } from '../core/errors.ts';
import {
  LIMITS,
  MAX_SEEK_RANGES,
  PLAYBACK_RATE,
  artworkUrl,
  type ElementState,
  type FrameReport,
  type MediaAction,
} from '../core/model.ts';
import { MIN_RANGE, type Look, type PlaybackProfile, type RepeatRange } from '../core/playback.ts';
import { seekPosition } from '../core/sources.ts';
import type { CueSet } from '../core/timedtext.ts';
import { TRACK_EVENTS } from '../core/tracks.ts';
import { parseSettings, SETTINGS_KEY } from '../core/settings.ts';
import { isRecord } from '../core/validate.ts';
import type { FileFacts } from '../core/downloads.ts';
import { FileFinder, pictureOf } from './files.ts';
import { FrameStepper } from './frames.ts';
import { Pictures } from './picture.ts';
import { Repeater } from './repeat.ts';
import { CAPTIONS_TAG, SPEED_TAG } from './pin.ts';
import { EXACT_SEEK_CONFIRM_MS, observeSeek } from './seek.ts';
import { SpeedOverlays } from './speed.ts';
import { TextTracks, type TextRequest } from './text.ts';

type ActionResult = { ok: true } | { ok: false; code: ErrorCode };
export type CommandResult = ActionResult & { report: FrameReport; changed: boolean };

/** Commands that carry more than a number. */
export type Adjustment =
  | { action: 'range'; range: RepeatRange | null }
  | { action: 'look'; look: Look }
  /** What the user asked Alloy to remember for the site. Does nothing to a player it already met. */
  | { action: 'profile'; profile: PlaybackProfile }
  /** Brings the player into view. */
  | { action: 'reveal' };

export interface AgentApi {
  isAlive(): boolean;
  report(): FrameReport;
  command(mediaId: string, action: MediaAction, value: number | null): Promise<CommandResult>;
  adjust(mediaId: string, change: Adjustment): Promise<CommandResult>;
  /** Reads, shows or hides timed text of one player. */
  text(mediaId: string, request: TextRequest): Promise<CommandResult & { text: CueSet | null }>;
  /** Puts back what Alloy changed on the page and stops every repeat. */
  letGo(): void;
  stageFile(mediaId: string, fileId: string, key: string, origin: string): ReturnType<FileFinder['stage']>;
  /** Asks the site for the size of a file, and the player for its frame rate. */
  fileFacts(mediaId: string, fileId: string): Promise<FileFacts | null>;
  /** A small still of the player, or null. */
  picture(mediaId: string): string | null;
  confirmFile(mediaId: string, fileId: string, key: string): boolean;
  releaseFile(key: string): void;
}

const EVENTS = [
  'play',
  'playing',
  'waiting',
  'pause',
  'ended',
  'emptied',
  'loadedmetadata',
  'durationchange',
  'progress',
  'seeking',
  'seeked',
  'ratechange',
  'volumechange',
  'error',
  'enterpictureinpicture',
  'leavepictureinpicture',
  'encrypted',
];
const REPORT_DELAY = 100;
const OBSERVE = {
  childList: true,
  subtree: true,
  attributeFilter: ['poster', 'hidden', 'content', 'srclang', 'label', 'controlslist'],
};
/** Players often set their title just after playback starts, and nothing announces it. */
const METADATA_DELAY = 1500;
/** How soon Alloy notices, while it holds something on a page, that the extension is gone. */
const ALIVE_CHECK = 5000;
/** A repeated range moves the position by itself. Saying so this often is enough, since views know the range. */
const REPEAT_REPORT = 5000;
const JUMP_EVENTS = new Set(['seeking', 'seeked', 'waiting', 'playing', 'progress']);
/** How long a site gets to change track, and a player to start, before Alloy reports what it sees. */
const TRACK_WAIT = 3000;
const PLAY_WAIT = 4000;

const clean = (value: string | null | undefined, max: number = LIMITS.text): string | null =>
  // Control and direction-changing characters could disguise a title.
  value
    ?.replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .trim()
    .slice(0, max) || null;

class Agent implements AgentApi {
  private readonly ids = new WeakMap<
    HTMLMediaElement,
    { id: string; page: string; current: string; src: string | null; stream: HTMLMediaElement['srcObject'] }
  >();
  private readonly starts = new WeakMap<HTMLMediaElement, number>();
  private readonly waiting = new WeakSet<HTMLMediaElement>();
  private readonly elements = new Map<string, WeakRef<HTMLMediaElement>>();
  private readonly roots = new Set<Document | ShadowRoot>();
  private readonly observer = new MutationObserver((records) => this.onMutation(records));
  private readonly files = new FileFinder();
  private readonly repeater = new Repeater(() => this.news());
  private readonly pictures = new Pictures(() => this.news());
  private readonly texts = new TextTracks(() => this.schedule());
  private readonly speeds = new SpeedOverlays({
    rate: async (video, value) => (await this.command(this.identify(video), 'rate', value)).ok,
    moved: (corner) => {
      chrome.runtime
        .sendMessage({ to: 'worker', type: 'agent.corner', params: { corner } })
        .catch(() => undefined);
    },
  });
  /** The access to this page was taken back. Nothing of Alloy's is shown until the worker asks again. */
  private released = false;
  private readonly frames = new FrameStepper();
  private readonly steps = new WeakMap<HTMLMediaElement, { result: 'exact' | 'approximate'; time: number }>();
  /** Media whose site preferences are settled: applied, or overtaken by the user. */
  private readonly settled = new Set<string>();
  private aliveTimer: ReturnType<typeof setInterval> | undefined;
  private lastSentAt = 0;
  private tracks = '';
  private asking = false;
  private readonly generation = crypto
    .getRandomValues(new Uint32Array(2))
    .reduce((id, part) => id + part.toString(36).padStart(7, '0'), '');
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastSent = '';
  private sentElements = false;
  private eventSeen = false;

  constructor() {
    this.watch(document);
    // The page may come back from the back-forward cache with its players intact.
    addEventListener('pageshow', this.onEvent);
    addEventListener('pagehide', () => {
      this.files.releaseAll();
      this.repeater.clearAll();
      this.send({
        observedAt: sampleTime(),
        title: null,
        artist: null,
        artwork: null,
        elements: [],
        tracks: { previous: false, next: false },
      });
    });
    addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    document.addEventListener(TRACK_EVENTS.tell, this.onTracks);
    chrome.runtime.onMessage.addListener(this.onMessage);
    chrome.storage.onChanged.addListener(this.onSettings);
    void this.configure();
  }

  /** The user's settings for what Alloy shows on pages. Read from storage, so no page has to wake the worker. */
  private async configure(): Promise<void> {
    const stored = await chrome.storage.local.get(SETTINGS_KEY).catch(() => null);
    if (!stored || this.released) return;
    this.speeds.configure(parseSettings(stored[SETTINGS_KEY]).speedOverlay);
    this.schedule();
  }

  private readonly onSettings = (changes: Record<string, unknown>, area: string): void => {
    if (area === 'local' && SETTINGS_KEY in changes) void this.configure();
  };

  /** The worker says that the user took the access to this page back. Only the extension can send this. */
  private readonly onMessage = (message: unknown): undefined => {
    if (isRecord(message) && message.to === 'agent' && message.type === 'release') this.letGo();
  };

  /** False once the extension that injected this agent has been reloaded or removed. */
  isAlive(): boolean {
    return Boolean((chrome.runtime as typeof chrome.runtime | undefined)?.id);
  }

  report(): FrameReport {
    if (this.released) {
      this.released = false;
      void this.configure();
    }
    return this.observe();
  }

  private observe(): FrameReport {
    const observedAt = sampleTime();
    const found = this.players();
    for (const [id, ref] of this.elements) {
      if (!ref.deref()?.isConnected) this.elements.delete(id);
    }
    const media = navigator.mediaSession.metadata;
    const artwork =
      media?.artwork.map(({ src }) => artworkUrl(src, location.origin)).find((url) => url !== null) ??
      found
        .map((el) =>
          el instanceof HTMLVideoElement && !el.hidden ? artworkUrl(el.poster, location.origin) : null,
        )
        .find((url) => url !== null) ??
      artworkUrl(
        document.querySelector('meta[property="og:image"]')?.getAttribute('content'),
        location.origin,
      );
    return {
      observedAt,
      title: clean(media?.title) ?? (window === top ? clean(document.title) : null),
      artist: clean(media?.artist),
      artwork,
      elements: found.slice(0, LIMITS.elements).map((el) => this.describe(el, observedAt)),
      tracks: this.readTracks(),
    };
  }

  async stageFile(mediaId: string, fileId: string, key: string, origin: string) {
    if (location.origin !== origin) return { ok: false, code: 'not-eligible' } as const;
    const el = this.elements.get(mediaId)?.deref();
    if (!el || !this.matches(el, mediaId)) return { ok: false, code: 'stale-target' } as const;
    return this.files.stage(el, fileId, key, () => this.matches(el, mediaId));
  }

  async fileFacts(mediaId: string, fileId: string): Promise<FileFacts | null> {
    const el = this.elements.get(mediaId)?.deref();
    return el && this.matches(el, mediaId) ? this.files.facts(el, fileId) : null;
  }

  picture(mediaId: string): string | null {
    const el = this.elements.get(mediaId)?.deref();
    return el && this.matches(el, mediaId) ? pictureOf(el) : null;
  }

  confirmFile(mediaId: string, fileId: string, key: string): boolean {
    const el = this.elements.get(mediaId)?.deref();
    return Boolean(el && this.matches(el, mediaId) && this.files.confirmed(el, fileId, key));
  }

  releaseFile(key: string): void {
    this.files.release(key);
  }

  async command(mediaId: string, action: MediaAction, value: number | null): Promise<CommandResult> {
    const el = this.elements.get(mediaId)?.deref();
    const finish = (result: ActionResult, changed = result.ok): CommandResult => ({
      ...result,
      report: this.observe(),
      changed,
    });
    // A track command is about this page's queue. The player it names may be swapped at any moment by the
    // command before it, so the document, which Chrome has already checked, is what has to match.
    if (action === 'previous' || action === 'next') return finish(await this.changeTrack(action));
    if (!el || !this.matches(el, mediaId)) return finish({ ok: false, code: 'stale-target' });
    if (action === 'mark-start' || action === 'mark-end') return finish(this.mark(el, action));
    if (action === 'frame') return finish(await this.stepFrame(el, mediaId, value));
    if (action === 'rate' || action === 'pitch') this.settled.add(mediaId);
    const already = action === 'pause' ? el.paused || el.ended : action === 'play' && !el.paused && !el.ended;
    if (already) return finish({ ok: true }, false);
    try {
      const done = await act(el, action, value);
      if (!this.matches(el, mediaId)) return finish({ ok: false, code: 'stale-target' });
      const code =
        action === 'rate'
          ? 'rate-rejected'
          : action === 'seek' || action === 'seek-exact' || action === 'skip'
            ? 'seek-failed'
            : 'unsupported';
      return finish(done ? { ok: true } : { ok: false, code });
    } catch (error) {
      const blocked = error instanceof DOMException && error.name === 'NotAllowedError';
      return finish({
        ok: false,
        code: action === 'rate' ? 'rate-rejected' : blocked ? 'playback-blocked' : 'unsupported',
      });
    }
  }

  async adjust(mediaId: string, change: Adjustment): Promise<CommandResult> {
    const el = this.elements.get(mediaId)?.deref();
    const finish = (result: ActionResult, changed = result.ok): CommandResult => ({
      ...result,
      report: this.observe(),
      changed,
    });
    if (!el || !this.matches(el, mediaId)) return finish({ ok: false, code: 'stale-target' });
    switch (change.action) {
      case 'range':
        return finish(this.setRange(el, change.range));
      case 'look':
        this.settled.add(mediaId);
        return finish(this.setLook(el, change.look));
      case 'profile': {
        if (this.settled.has(mediaId)) return finish({ ok: true }, false);
        this.settled.add(mediaId);
        const { rate, pitch, look } = change.profile;
        if (pitch !== null) el.preservesPitch = pitch;
        const kept = rate === null || (await act(el, 'rate', rate).catch(() => false));
        const shown = look === null || !(el instanceof HTMLVideoElement) || this.setLook(el, look).ok;
        return finish(
          kept && shown ? { ok: true } : { ok: false, code: kept ? 'look-rejected' : 'rate-rejected' },
        );
      }
      case 'reveal':
        if (el instanceof HTMLVideoElement) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        return finish({ ok: true });
    }
  }

  async text(mediaId: string, request: TextRequest): Promise<CommandResult & { text: CueSet | null }> {
    const el = this.elements.get(mediaId)?.deref();
    const same = () => el !== undefined && this.matches(el, mediaId);
    const result = el && same() ? await this.texts.run(el, request, same) : null;
    this.watchExtension();
    const about = { report: this.observe(), changed: true };
    if (!result || !same()) return { ok: false, code: 'stale-target', text: null, ...about };
    return result.ok ? { ...result, ...about } : { ...result, text: null, ...about };
  }

  letGo(): void {
    this.repeater.clearAll();
    this.texts.clearAll();
    this.pictures.resetAll();
    this.speeds.clearAll();
    this.released = true;
    clearInterval(this.aliveTimer);
    this.aliveTimer = undefined;
  }

  /** The mark goes where the player really is, not where a view believes it to be. */
  private mark(el: HTMLMediaElement, action: 'mark-start' | 'mark-end'): ActionResult {
    const time = el.currentTime;
    const old = this.repeater.get(el);
    if (action === 'mark-end') return this.setRange(el, { start: old?.start ?? 0, end: time, on: true });
    // A first mark behind the old second one begins a new range.
    const end = old?.end != null && old.end - time >= MIN_RANGE ? old.end : null;
    return this.setRange(el, { start: time, end, on: end !== null && (old?.on ?? false) });
  }

  private setRange(el: HTMLMediaElement, range: RepeatRange | null): ActionResult {
    if (range === null) this.repeater.clear(el);
    else if (!this.repeater.set(el, range, seekRanges(el))) return { ok: false, code: 'range-invalid' };
    this.watchExtension();
    return { ok: true };
  }

  private setLook(el: HTMLMediaElement, look: Look): ActionResult {
    if (!(el instanceof HTMLVideoElement)) return { ok: false, code: 'unsupported' };
    const shown = this.pictures.set(el, look);
    this.speeds.place();
    this.watchExtension();
    return shown ? { ok: true } : { ok: false, code: 'look-rejected' };
  }

  private async stepFrame(
    el: HTMLMediaElement,
    mediaId: string,
    value: number | null,
  ): Promise<ActionResult> {
    if (!(el instanceof HTMLVideoElement) || (value !== 1 && value !== -1))
      return { ok: false, code: 'unsupported' };
    if (el.seekable.length === 0) return { ok: false, code: 'seek-failed' };
    const result = await this.frames.step(el, value, () => this.matches(el, mediaId) && el.paused);
    if (!this.matches(el, mediaId)) return { ok: false, code: 'stale-target' };
    if (result === null) return { ok: false, code: 'no-frame' };
    if (result === 'failed') return { ok: false, code: 'frame-unconfirmed' };
    if (result === 'unsupported' || result === 'cancelled') return { ok: false, code: result };
    this.steps.set(el, { result, time: el.currentTime });
    return { ok: true };
  }

  private stepOf(el: HTMLMediaElement): 'exact' | 'approximate' | null {
    const step = this.steps.get(el);
    return step && el.paused && step.time === el.currentTime ? step.result : null;
  }

  /** What was set for one media does not carry over to the next one in the same element. */
  private forget(el: HTMLMediaElement, id: string): void {
    this.elements.delete(id);
    this.settled.delete(id);
    this.steps.delete(el);
    this.repeater.clear(el);
    this.texts.forget(el);
    if (el instanceof HTMLVideoElement) {
      this.frames.cancel(el);
      this.pictures.reset(el);
    }
  }

  /** Chrome tells a page nothing when an extension is updated or removed, so look now and then. */
  private watchExtension(): void {
    const busy = this.repeater.busy || this.pictures.busy || this.texts.busy || this.speeds.busy;
    if (busy)
      this.aliveTimer ??= setInterval(() => {
        if (!this.isAlive()) this.retire();
      }, ALIVE_CHECK);
    else {
      clearInterval(this.aliveTimer);
      this.aliveTimer = undefined;
    }
  }

  private news(): void {
    this.eventSeen = true;
    this.schedule();
  }

  private players(): HTMLMediaElement[] {
    return [...this.roots]
      .flatMap((root) => [...root.querySelectorAll<HTMLMediaElement>('audio, video')])
      .filter((el) => el.isConnected);
  }

  /** Empty unless the script in the page's own world is there to answer. */
  private readTracks(): FrameReport['tracks'] {
    this.asking = true;
    this.tracks = '';
    document.dispatchEvent(new CustomEvent(TRACK_EVENTS.ask));
    this.asking = false;
    return { previous: this.tracks.includes('p'), next: this.tracks.includes('n') };
  }

  private readonly onTracks = (event: Event): void => {
    const detail: unknown = event instanceof CustomEvent ? event.detail : null;
    if (detail !== '' && detail !== 'p' && detail !== 'n' && detail !== 'pn') return;
    this.tracks = detail;
    if (!this.asking) this.schedule();
  };

  /** Runs the site's own command, then waits until something about what is playing really changes. */
  private async changeTrack(action: 'previous' | 'next'): Promise<ActionResult> {
    if (!this.readTracks()[action]) return { ok: false, code: 'unsupported' };
    const players = this.players();
    const el = players.find((p) => !p.paused) ?? players[0];
    if (!el) return { ok: false, code: 'stale-target' };
    const look = () => {
      const now = navigator.mediaSession.metadata;
      return [this.identify(el), el.isConnected, now?.title, now?.artist, now?.album, location.href].join(
        '\n',
      );
    };
    const before = look();
    const time = el.currentTime;
    document.dispatchEvent(new CustomEvent(TRACK_EVENTS.run, { detail: `${action}track` }));
    const deadline = performance.now() + TRACK_WAIT;
    while (performance.now() < deadline) {
      // Many players answer "previous" by starting the current item again.
      const restarted = action === 'previous' && time > 1 && el.currentTime < time - 0.5;
      if (look() !== before || restarted) return { ok: true };
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return { ok: false, code: 'track-unchanged' };
  }

  private matches(el: HTMLMediaElement, mediaId: string): boolean {
    return el.isConnected && this.identify(el) === mediaId;
  }

  private identify(el: HTMLMediaElement): string {
    const current = el.currentSrc;
    const src = el.getAttribute('src');
    const stream = el.srcObject;
    const page = location.href;
    const previous = this.ids.get(el);
    if (
      previous &&
      previous.page === page &&
      previous.current === current &&
      previous.src === src &&
      previous.stream === stream
    ) {
      return previous.id;
    }
    if (previous) this.forget(el, previous.id);
    const id = `${this.generation}-${(this.nextId++).toString(36)}`;
    this.ids.set(el, { id, page, current, src, stream });
    this.elements.set(id, new WeakRef(el));
    return id;
  }

  private describe(el: HTMLMediaElement, at: number): ElementState {
    const mediaId = this.identify(el);
    const video = el instanceof HTMLVideoElement ? el : null;
    const rect = video?.getBoundingClientRect();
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
      pitch: el.preservesPitch,
      loop: el.loop,
      range: this.repeater.get(el),
      look: this.pictures.get(el),
      step: this.stepOf(el),
      visible: Boolean(
        rect &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < innerHeight &&
        rect.left < innerWidth,
      ),
      activeAt: this.starts.get(el) ?? 0,
      advancing:
        this.repeater.isJumping(el) ||
        (!el.seeking && !this.waiting.has(el) && el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA),
      time: el.currentTime,
      at,
      duration: Number.isFinite(el.duration) ? el.duration : null,
      seekable: seekRanges(el),
      pip: !video
        ? 'none'
        : isInPip(video)
          ? 'active'
          : video.disablePictureInPicture || !document.pictureInPictureEnabled
            ? 'disabled'
            : video.readyState > 0 && video.videoWidth > 0
              ? 'available'
              : 'none',
      textTracks: this.texts.describe(el),
      textBlock: this.files.textBlock(el),
      layer: this.texts.layer(el),
      saving: this.files.describe(el),
    };
  }

  private watch(root: Document | ShadowRoot): void {
    if (this.roots.has(root)) return;
    this.roots.add(root);
    this.observer.observe(root, OBSERVE);
    // Media events do not bubble, but they can be captured on the way down.
    for (const type of EVENTS) root.addEventListener(type, this.onEvent, true);
    root.addEventListener('load', this.onLoad, true);
    this.watchShadowRoots(root);
  }

  private watchShadowRoots(root: ParentNode): void {
    for (const el of root.querySelectorAll<HTMLElement>('*')) this.watchShadow(el);
  }

  private watchShadow(el: Element): void {
    if (el.localName === CAPTIONS_TAG || el.localName === SPEED_TAG) return;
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
    if (event.target instanceof HTMLMediaElement) {
      const el = event.target;
      if (event.type === 'play') this.starts.set(el, sampleTime());
      if (event.type === 'waiting') this.waiting.add(el);
      if (event.type === 'playing') this.waiting.delete(el);
      if (event.type === 'encrypted') this.files.sawEncryption(el);
      if (event.type === 'emptied') {
        const old = this.ids.get(el);
        if (old) this.forget(el, old.id);
        this.ids.delete(el);
        this.starts.delete(el);
        this.waiting.delete(el);
      }
    }
    if (
      event.target instanceof HTMLMediaElement &&
      JUMP_EVENTS.has(event.type) &&
      this.repeater.isJumping(event.target) &&
      sampleTime() - this.lastSentAt < REPEAT_REPORT
    )
      return;
    if (event.type === 'progress') {
      this.schedule();
      return;
    }
    this.eventSeen = true;
    this.schedule();
    if (event.type === 'play' || event.type === 'loadedmetadata') {
      setTimeout(() => this.schedule(), METADATA_DELAY);
    }
  };

  /** Images and scripts announce this too. Only a loaded text track is news here. */
  private readonly onLoad = (event: Event): void => {
    if (event.target instanceof HTMLTrackElement) this.schedule();
  };

  private readonly onScroll = (): void => {
    if (this.sentElements) this.schedule();
  };

  offer(): void {
    this.schedule(0);
  }

  private schedule(delay = REPORT_DELAY): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      let detached = false;
      for (const root of this.roots) {
        if (root instanceof ShadowRoot && !root.host.isConnected) {
          for (const type of EVENTS) root.removeEventListener(type, this.onEvent, true);
          this.roots.delete(root);
          detached = true;
        }
      }
      if (detached) {
        this.observer.disconnect();
        for (const root of this.roots) this.observer.observe(root, OBSERVE);
      }
      const here = (el: HTMLMediaElement) => el.isConnected;
      this.repeater.sweep(here);
      this.pictures.sweep(here);
      this.texts.sweep(here);
      if (!this.released) this.speeds.sync(this.players().filter((el) => el instanceof HTMLVideoElement));
      this.watchExtension();
      const report = this.observe();
      // Playback moves the position all the time, and a busy page changes all the time. Neither is news.
      const summary = JSON.stringify(report, (key, value: unknown) =>
        key === 'observedAt' || key === 'at' || key === 'time' ? undefined : value,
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
    this.lastSentAt = sampleTime();
    chrome.runtime.sendMessage({ to: 'worker', type: 'agent.report', params: report }).catch(() => undefined);
  }

  private retire(): void {
    this.letGo();
    // Chrome takes the storage events of a removed extension away by itself, and its API may be gone.
    this.observer.disconnect();
    removeEventListener('scroll', this.onScroll, true);
    removeEventListener('pageshow', this.onEvent);
    document.removeEventListener(TRACK_EVENTS.tell, this.onTracks);
    for (const root of this.roots) {
      root.removeEventListener('load', this.onLoad, true);
      for (const type of EVENTS) root.removeEventListener(type, this.onEvent, true);
    }
    this.roots.clear();
  }
}

const isInPip = (video: HTMLVideoElement) =>
  (video.getRootNode() as Document | ShadowRoot).pictureInPictureElement === video;

/** Returns false when the element accepted the request but did not follow it, as live streams do with seeks. */
async function act(
  el: HTMLMediaElement,
  action: Exclude<MediaAction, 'previous' | 'next' | 'frame' | 'mark-start' | 'mark-end'>,
  value: number | null,
): Promise<boolean> {
  switch (action) {
    case 'play':
      // A player with no data yet never answers. It counts as started, and its state says it is loading.
      await Promise.race([el.play(), new Promise((resolve) => setTimeout(resolve, PLAY_WAIT))]);
      return !el.paused;
    case 'pause':
      el.pause();
      return el.paused;
    case 'seek-exact':
      return (
        value !== null &&
        Number.isFinite(value) &&
        seekRanges(el).some(({ start, end }) => value >= start && value <= end) &&
        observeSeek(el, value, EXACT_SEEK_CONFIRM_MS)
      );
    case 'skip':
    case 'seek': {
      if (value === null) return false;
      const wanted = action === 'skip' ? el.currentTime + value : value;
      const target = seekPosition(seekRanges(el), wanted);
      return target !== null && observeSeek(el, target);
    }
    case 'rate':
      if (value === null || value < PLAYBACK_RATE.min || value > PLAYBACK_RATE.max) return false;
      el.playbackRate = value;
      return el.playbackRate === value;
    case 'pitch':
      el.preservesPitch = value !== 0;
      return el.preservesPitch === (value !== 0);
    case 'loop':
      el.loop = value !== 0;
      return el.loop === (value !== 0);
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
  // Left behind by an earlier version of the extension. It may still hold a picture or a repeat.
  (page.alloyAgentApi as Partial<AgentApi> | undefined)?.letGo?.();
  const agent = new Agent();
  page.alloyAgentApi = agent;
  // When Chrome injects this on a granted site nobody asks for the first report, so offer it.
  agent.offer();
}
const sampleTime = () => performance.timeOrigin + performance.now();

function seekRanges(el: HTMLMediaElement) {
  const ranges = el.seekable;
  return Array.from({ length: Math.min(ranges.length, MAX_SEEK_RANGES) }, (_, index) => {
    const i = index + Math.max(0, ranges.length - MAX_SEEK_RANGES);
    return { start: ranges.start(i), end: ranges.end(i) };
  }).filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start);
}
