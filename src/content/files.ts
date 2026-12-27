// Passive discovery reads the loaded player. Only an explicit, document-targeted Save reads the file.
import {
  FILE_PHASE_TIMEOUT_MS,
  judgeFile,
  MAX_SAVE_BYTES,
  VIDEO_MIME,
  type Format,
  type SaveBlock,
} from '../core/downloads.ts';
import { AlloyError } from '../core/errors.ts';
import type { ElementState } from '../core/model.ts';

interface Found {
  url: string;
  format: Format;
}

interface Transfer {
  abort: AbortController;
  timer: ReturnType<typeof setTimeout>;
  received: number;
  total: number | null;
  source: string;
  url: string | null;
}

/** The type the page declared for an address, or the one the server sent if Chrome recorded it. */
function typeOf(el: HTMLMediaElement, url: string): string | null {
  const declared = [...el.querySelectorAll('source')].find((s) => s.src === url)?.type;
  if (declared) return declared;
  const entry = performance.getEntriesByName(url, 'resource').at(-1) as
    (PerformanceResourceTiming & { contentType?: string }) | undefined;
  return entry?.contentType || null;
}

const refusesSaving = (el: HTMLMediaElement) =>
  el.getAttribute('controlslist')?.toLowerCase().split(/\s+/).includes('nodownload') ?? false;

export class FileFinder {
  private readonly encrypted = new WeakSet<HTMLMediaElement>();
  private readonly ids = new WeakMap<HTMLMediaElement, { url: string; id: string }>();
  private readonly transfers = new Map<string, Transfer>();
  private nextId = 1;

  sawEncryption(el: HTMLMediaElement): void {
    this.encrypted.add(el);
  }

  describe(el: HTMLMediaElement): ElementState['saving'] {
    const found = this.find(el);
    if (typeof found === 'string') return { block: found, files: [] };
    const video = el as HTMLVideoElement;
    return {
      block: null,
      files: [
        {
          fileId: this.idOf(el, found.url),
          format: found.format,
          width: video.videoWidth || null,
          height: video.videoHeight || null,
        },
      ],
    };
  }

  /** The same two refusals, for text that belongs to the media. */
  textBlock(el: HTMLMediaElement): ElementState['textBlock'] {
    if (el.mediaKeys || this.encrypted.has(el)) return 'protected';
    return refusesSaving(el) ? 'site-disabled' : null;
  }

  private resolve(el: HTMLMediaElement, fileId: string): Found | null {
    const found = this.find(el);
    return typeof found !== 'string' && this.idOf(el, found.url) === fileId ? found : null;
  }

  private find(el: HTMLMediaElement): SaveBlock | Found {
    if (el.srcObject) return 'stream';
    if (!el.currentSrc || el.error) return 'nothing';
    if (el.mediaKeys || this.encrypted.has(el)) return 'protected';
    const current = judgeFile(el.currentSrc, typeOf(el, el.currentSrc));
    const audio = !(el instanceof HTMLVideoElement);
    if (!current.ok) return audio && current.block === 'format' ? 'audio' : current.block;
    if (audio) return 'audio';
    // Until the player has read the file's header, a file name is only a claim.
    if (el.readyState === 0) return 'loading';
    if (!Number.isFinite(el.duration)) return 'live';
    if (refusesSaving(el)) return 'site-disabled';
    if (current.url.origin !== location.origin) return 'cross-origin-file';
    return { url: current.url.href, format: current.format };
  }

  async stage(el: HTMLMediaElement, fileId: string, key: string, stillSelected: () => boolean) {
    const file = this.resolve(el, fileId);
    if (!file) return { ok: false, code: 'stale-target' } as const;
    if (this.transfers.size > 0) return { ok: false, code: 'already-saving' } as const;
    const transfer: Transfer = {
      abort: new AbortController(),
      timer: setTimeout(() => this.release(key), FILE_PHASE_TIMEOUT_MS),
      received: 0,
      total: null,
      source: file.url,
      url: null,
    };
    this.transfers.set(key, transfer);
    try {
      const reply = await fetch(file.url, {
        mode: 'same-origin',
        credentials: 'omit',
        redirect: 'manual',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: transfer.abort.signal,
      });
      if (reply.type === 'opaqueredirect' || reply.redirected) throw new AlloyError('redirected-file');
      if (reply.status === 401 || reply.status === 403) throw new AlloyError('file-refused');
      if (reply.status !== 200 || !reply.body) throw new AlloyError('file-unavailable');
      const mime = VIDEO_MIME[file.format];
      if (reply.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== mime)
        throw new AlloyError('wrong-type');
      const length = Number(reply.headers.get('content-length'));
      if (length > MAX_SAVE_BYTES) throw new AlloyError('file-too-large');
      // With content encoding, Content-Length counts wire bytes, not the decoded browser stream.
      transfer.total = length > 0 && !reply.headers.has('content-encoding') ? length : null;
      const parts: Uint8Array<ArrayBuffer>[] = [];
      const reader = reply.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        transfer.received += value.byteLength;
        if (transfer.received > MAX_SAVE_BYTES) throw new AlloyError('file-too-large');
        parts.push(new Uint8Array(value));
      }
      if (transfer.total !== null && transfer.received !== transfer.total)
        throw new AlloyError('file-network');
      if (!stillSelected() || this.resolve(el, fileId)?.url !== file.url)
        throw new AlloyError('stale-target');
      const blob = new Blob(parts, { type: mime });
      const header = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      const signature = file.format === 'mp4' ? [0x66, 0x74, 0x79, 0x70] : [0x1a, 0x45, 0xdf, 0xa3];
      const offset = file.format === 'mp4' ? 4 : 0;
      if (!signature.every((byte, i) => header[i + offset] === byte)) throw new AlloyError('wrong-type');
      if (transfer.abort.signal.aborted) throw new AlloyError('file-network');
      transfer.url = URL.createObjectURL(blob);
      clearTimeout(transfer.timer);
      transfer.timer = setTimeout(() => this.release(key), FILE_PHASE_TIMEOUT_MS);
      return { ok: true, url: transfer.url, format: file.format } as const;
    } catch (error) {
      this.release(key);
      return {
        ok: false,
        code: error instanceof AlloyError ? error.code : 'file-network',
      } as const;
    }
  }

  progress(key: string) {
    const transfer = this.transfers.get(key);
    return transfer ? { received: transfer.received, total: transfer.total } : null;
  }

  confirmed(el: HTMLMediaElement, fileId: string, key: string): boolean {
    const transfer = this.transfers.get(key);
    return Boolean(transfer?.url && this.resolve(el, fileId)?.url === transfer.source);
  }

  release(key: string): void {
    const transfer = this.transfers.get(key);
    if (!transfer) return;
    this.transfers.delete(key);
    clearTimeout(transfer.timer);
    transfer.abort.abort();
    if (transfer.url) URL.revokeObjectURL(transfer.url);
  }

  releaseAll(): void {
    for (const key of this.transfers.keys()) this.release(key);
  }

  private idOf(el: HTMLMediaElement, url: string): string {
    const old = this.ids.get(el);
    if (old?.url === url) return old.id;
    const id = `f${this.nextId++}`;
    this.ids.set(el, { url, id });
    return id;
  }
}
