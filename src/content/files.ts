// Passive discovery reads the loaded player. Only an explicit, document-targeted Save reads the file.
import {
  agrees,
  FILE_PIECE_BYTES,
  FILE_SILENCE_MS,
  judgeFile,
  MAX_FILES,
  MAX_SAVE_BYTES,
  streamOf,
  type FileFacts,
  type Format,
  type SaveBlock,
  type Stream,
} from '../core/downloads.ts';
import { AlloyError } from '../core/errors.ts';
import type { ElementState } from '../core/model.ts';

interface Found {
  url: string;
  format: Format;
  crossOrigin: boolean;
  /** False for a file the page only lists next to the one that is loaded. */
  current: boolean;
  label: string | null;
}

interface Transfer {
  abort: AbortController;
  source: string;
  done: boolean;
}

/** A slow site's bytes go sooner, so that progress can be seen. */
const EVERY = 250;

/** The type the page declared for an address, or the one the server sent if Chrome recorded it. */
function typeOf(el: HTMLMediaElement, url: string): string | null {
  const declared = [...el.querySelectorAll('source')].find((s) => s.src === url)?.type;
  if (declared) return declared;
  const entry = performance.getEntriesByName(url, 'resource').at(-1) as
    (PerformanceResourceTiming & { contentType?: string }) | undefined;
  return entry?.contentType || null;
}

/** What a page writes next to a file to tell it from the others. Players use several names for it. */
function labelOf(source: HTMLSourceElement): string | null {
  const said = ['label', 'title', 'res', 'size']
    .map((name) => source.getAttribute(name)?.replace(/\s+/g, ' ').trim())
    .find(Boolean);
  if (!said) return null;
  return (/^\d{3,4}$/.test(said) ? `${said}p` : said).slice(0, 40);
}

/** Smooth playback shows every frame, so the time between frames is the frame rate. */
function frameRateOf(el: HTMLMediaElement): Promise<number | null> {
  if (!(el instanceof HTMLVideoElement) || el.paused || el.playbackRate !== 1) return Promise.resolve(null);
  if (typeof (el.requestVideoFrameCallback as unknown) !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    const times: number[] = [];
    let handle = 0;
    const finish = () => {
      clearTimeout(timer);
      el.cancelVideoFrameCallback(handle);
      const gaps = times.slice(1).map((t, i) => t - (times[i] ?? t));
      const usual = [...gaps].sort((a, b) => a - b)[gaps.length >> 1] ?? 0;
      // A dropped frame makes one gap longer. If many differ, there is no one rate to tell.
      const even = gaps.filter((g) => Math.abs(g - usual) < usual * 0.1).length;
      const close = gaps.filter((g) => Math.abs(g - usual) < usual * 0.1);
      const mean = close.reduce((a, b) => a + b, 0) / close.length;
      resolve(
        gaps.length >= 8 && usual > 0 && even >= gaps.length * 0.7 ? Math.round(100 / mean) / 100 : null,
      );
    };
    const timer = setTimeout(finish, 1500);
    const next = () => {
      handle = el.requestVideoFrameCallback((_, { mediaTime }) => {
        times.push(mediaTime);
        if (times.length > 24) finish();
        else next();
      });
    };
    next();
  });
}

/** Text is the only thing a message can carry in every Chrome Alloy supports. */
function toText(piece: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve((reader.result as string).slice((reader.result as string).indexOf(',') + 1));
    reader.onerror = () => reject(new AlloyError('file-network'));
    reader.readAsDataURL(piece);
  });
}

/** A small still of what the player shows, for the list. Null where the site or the browser does not allow it. */
export function pictureOf(el: HTMLMediaElement): string | null {
  if (!(el instanceof HTMLVideoElement) || el.readyState < 2 || !el.videoWidth || el.mediaKeys) return null;
  const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 90 });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const scale = Math.max(160 / el.videoWidth, 90 / el.videoHeight);
  const [w, h] = [el.videoWidth * scale, el.videoHeight * scale];
  try {
    context.drawImage(el, (160 - w) / 2, (90 - h) / 2, w, h);
    // Many films begin with black. That says less than a symbol does.
    const { data } = context.getImageData(0, 0, 160, 90);
    let lit = 0;
    for (let i = 0; i < data.length; i += 64)
      if ((data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0) > 60) lit++;
    return lit > 20 ? canvas.toDataURL('image/jpeg', 0.6) : null;
  } catch {
    // Pictures from another site may be shown here but not read.
    return null;
  }
}

const refusesSaving = (el: HTMLMediaElement) =>
  el.getAttribute('controlslist')?.toLowerCase().split(/\s+/).includes('nodownload') ?? false;

export class FileFinder {
  private readonly encrypted = new WeakSet<HTMLMediaElement>();
  private readonly ids = new WeakMap<HTMLMediaElement, Map<string, string>>();
  private readonly transfers = new Map<string, Transfer>();
  private nextId = 1;

  sawEncryption(el: HTMLMediaElement): void {
    this.encrypted.add(el);
  }

  describe(el: HTMLMediaElement): ElementState['saving'] {
    const found = this.find(el);
    if (typeof found === 'string') return { block: found, stream: this.streamOf(el, found), files: [] };
    const video = el instanceof HTMLVideoElement ? el : null;
    return {
      block: null,
      stream: null,
      files: found.map(({ url, format, current, label }) => ({
        fileId: this.idOf(el, url),
        format,
        current,
        label,
        width: (current && video?.videoWidth) || null,
        height: (current && video?.videoHeight) || null,
      })),
    };
  }

  /** Names the kind of streaming only if the page or the player says so. */
  private streamOf(el: HTMLMediaElement, block: SaveBlock): Stream | null {
    if (el.srcObject) return 'device';
    if (!['stream', 'segmented', 'live'].includes(block)) return null;
    const named = [
      streamOf(el.currentSrc, typeOf(el, el.currentSrc)),
      ...[...el.querySelectorAll('source')].map((s) => streamOf(s.src, s.type || null)),
    ].find(Boolean);
    return named ?? (block === 'live' ? 'live' : 'pieces');
  }

  /** The same two refusals, for text that belongs to the media. */
  textBlock(el: HTMLMediaElement): ElementState['textBlock'] {
    if (el.mediaKeys || this.encrypted.has(el)) return 'protected';
    return refusesSaving(el) ? 'site-disabled' : null;
  }

  private resolve(el: HTMLMediaElement, fileId: string): Found | null {
    const found = this.find(el);
    if (typeof found === 'string') return null;
    return found.find((f) => this.idOf(el, f.url) === fileId) ?? null;
  }

  /** The files of a player, the loaded one first, or why there are none. */
  private find(el: HTMLMediaElement): SaveBlock | Found[] {
    if (el.srcObject) return 'stream';
    if (!el.currentSrc || el.error) return 'nothing';
    if (el.mediaKeys || this.encrypted.has(el)) return 'protected';
    const current = judgeFile(el.currentSrc, typeOf(el, el.currentSrc));
    if (!current.ok) return current.block;
    // Until the player has read the file's header, a file name is only a claim.
    if (el.readyState === 0) return 'loading';
    if (!Number.isFinite(el.duration)) return 'live';
    if (refusesSaving(el)) return 'site-disabled';
    const crossOrigin = current.url.origin !== location.origin;
    if (crossOrigin && (el.crossOrigin !== 'anonymous' || current.url.search || current.url.hash))
      return 'cross-origin-file';
    const sources = [...el.querySelectorAll('source')];
    const own = sources.find((s) => s.src === el.currentSrc);
    const files: Found[] = [
      {
        url: current.url.href,
        format: current.format,
        crossOrigin,
        current: true,
        label: own ? labelOf(own) : null,
      },
    ];
    if (crossOrigin) return files;
    // Other versions of the same film, which the page itself lists in this player. The same rules for each.
    for (const source of sources) {
      const other = judgeFile(source.src, source.type || null);
      if (!other.ok || other.url.origin !== location.origin || source.media) continue;
      if (files.length >= MAX_FILES || files.some((f) => f.url === other.url.href)) continue;
      files.push({
        url: other.url.href,
        format: other.format,
        crossOrigin: false,
        current: false,
        label: labelOf(source),
      });
    }
    return files;
  }

  /** One request like the one that saves, with the same limits, before any bytes are taken. */
  private async ask(file: Found, method: 'GET' | 'HEAD', signal: AbortSignal): Promise<Response> {
    const reply = await fetch(file.url, {
      method,
      mode: file.crossOrigin ? 'cors' : 'same-origin',
      credentials: 'omit',
      redirect: 'manual',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (reply.type === 'opaqueredirect' || reply.redirected) throw new AlloyError('redirected-file');
    if (reply.type === 'opaque') throw new AlloyError('file-refused');
    if (reply.status === 401 || reply.status === 403) throw new AlloyError('file-refused');
    if (reply.status !== 200) throw new AlloyError('file-unavailable');
    if (!agrees(file.format, reply.headers.get('content-type'))) throw new AlloyError('wrong-type');
    return reply;
  }

  /** What can be found out about a file without reading it. Only for a person who asked. */
  async facts(el: HTMLMediaElement, fileId: string): Promise<FileFacts | null> {
    const file = this.resolve(el, fileId);
    if (!file) return null;
    const [size, frameRate] = await Promise.all([
      // In CORS responses Content-Encoding can be hidden while wire Content-Length is exposed.
      file.crossOrigin ? null : this.ask(file, 'HEAD', AbortSignal.timeout(8000)).then(lengthOf, () => null),
      file.current ? frameRateOf(el) : null,
    ]);
    return { size, frameRate };
  }

  /**
   * Asks the site for a file. Resolves when the site has begun to send it. The bytes then go piece by piece to
   * the extension, which writes them to its own disk space and tells the worker how it went.
   */
  async stage(el: HTMLMediaElement, fileId: string, key: string, stillSelected: () => boolean) {
    const file = this.resolve(el, fileId);
    if (!file) return { ok: false, code: 'stale-target' } as const;
    if (this.transfers.size > 0) return { ok: false, code: 'already-saving' } as const;
    const transfer: Transfer = { abort: new AbortController(), source: file.url, done: false };
    this.transfers.set(key, transfer);
    // The disk receiver can time out only after the response headers and the transfer port arrive.
    const headersDeadline = setTimeout(() => transfer.abort.abort(), FILE_SILENCE_MS);
    try {
      const reply = await this.ask(file, 'GET', transfer.abort.signal);
      if (!reply.body) throw new AlloyError('file-unavailable');
      const total = file.crossOrigin ? null : lengthOf(reply);
      if ((total ?? 0) > MAX_SAVE_BYTES) throw new AlloyError('file-too-large');
      const still = () => stillSelected() && this.resolve(el, fileId)?.url === file.url;
      void this.send(key, transfer, reply.body, file.format, total, still);
      return { ok: true, format: file.format } as const;
    } catch (error) {
      this.release(key);
      return { ok: false, code: error instanceof AlloyError ? error.code : 'file-network' } as const;
    } finally {
      clearTimeout(headersDeadline);
    }
  }

  private async send(
    key: string,
    transfer: Transfer,
    body: ReadableStream<Uint8Array<ArrayBuffer>>,
    format: Format,
    total: number | null,
    still: () => boolean,
  ): Promise<void> {
    const { signal } = transfer.abort;
    const port = chrome.runtime.connect({ name: `file:${key}` });
    const stop = () => transfer.abort.abort();
    port.onDisconnect.addListener(stop);
    signal.addEventListener('abort', () => port.disconnect(), { once: true });
    let heard: () => void = () => undefined;
    let lost: () => void = () => undefined;
    port.onMessage.addListener(() => heard());
    signal.addEventListener('abort', () => lost(), { once: true });
    /** Sends one message and waits until it is dealt with. That is what bounds the memory. */
    const say = (message: object) =>
      new Promise<void>((resolve, reject) => {
        heard = resolve;
        lost = () => reject(new AlloyError('file-network'));
        if (signal.aborted) lost();
        else port.postMessage(message);
      });
    const reader = body.getReader();
    try {
      await say({ begin: { format, total } });
      let received = 0;
      let parts: Uint8Array<ArrayBuffer>[] = [];
      let held = 0;
      let last = Date.now();
      const flush = async () => {
        const piece = new Blob(parts);
        parts = [];
        held = 0;
        last = Date.now();
        // One read can bring several megabytes at once.
        for (let at = 0; at < piece.size; at += FILE_PIECE_BYTES)
          await say({ data: await toText(piece.slice(at, at + FILE_PIECE_BYTES)) });
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > MAX_SAVE_BYTES) throw new AlloyError('file-too-large');
        parts.push(value);
        held += value.byteLength;
        if (held >= FILE_PIECE_BYTES || Date.now() - last > EVERY) await flush();
      }
      if (held > 0) await flush();
      if (total !== null && received !== total) throw new AlloyError('file-network');
      if (!still()) throw new AlloyError('stale-target');
      transfer.done = true;
      port.onDisconnect.removeListener(stop);
      port.postMessage({ end: received });
    } catch (error) {
      if (!signal.aborted)
        port.postMessage({ fail: error instanceof AlloyError ? error.code : 'file-network' });
      await reader.cancel().catch(() => undefined);
      this.transfers.delete(key);
    }
  }

  confirmed(el: HTMLMediaElement, fileId: string, key: string): boolean {
    const transfer = this.transfers.get(key);
    return Boolean(transfer?.done && this.resolve(el, fileId)?.url === transfer.source);
  }

  release(key: string): void {
    const transfer = this.transfers.get(key);
    if (!transfer) return;
    this.transfers.delete(key);
    transfer.abort.abort();
  }

  releaseAll(): void {
    for (const key of this.transfers.keys()) this.release(key);
  }

  private idOf(el: HTMLMediaElement, url: string): string {
    const known = this.ids.get(el) ?? new Map<string, string>();
    this.ids.set(el, known);
    const id = known.get(url) ?? `f${this.nextId++}`;
    known.set(url, id);
    return id;
  }
}

/** With content encoding, Content-Length counts wire bytes, not what arrives here. */
function lengthOf(reply: Response): number | null {
  const length = Number(reply.headers.get('content-length'));
  return length > 0 && !reply.headers.has('content-encoding') ? length : null;
}
