// Works out which direct files a player offers. It reads what the page already loaded or declared. It never
// requests anything, and never looks into streams, network traffic or the page's own scripts.
import { judgeFile, MAX_FILES, type Format, type SaveBlock } from '../core/downloads.ts';
import type { ElementState } from '../core/model.ts';

interface Found {
  url: string;
  type: string | null;
  format: Format;
  loaded: boolean;
}

/** The type the page declared for an address, or the one the server sent if Chrome recorded it. */
function typeOf(el: HTMLMediaElement, url: string): string | null {
  const declared = [...el.querySelectorAll('source')].find((s) => s.src === url)?.type;
  if (declared) return declared;
  const entry = performance.getEntriesByName(url, 'resource').at(-1) as
    (PerformanceResourceTiming & { contentType?: string }) | undefined;
  return entry?.contentType || null;
}

export class FileFinder {
  private readonly encrypted = new WeakSet<HTMLMediaElement>();
  private readonly ids = new WeakMap<HTMLMediaElement, Map<string, string>>();
  private nextId = 1;

  sawEncryption(el: HTMLMediaElement): void {
    this.encrypted.add(el);
  }

  describe(el: HTMLMediaElement): ElementState['saving'] {
    const found = this.find(el);
    if ('block' in found) return { block: found.block, files: [] };
    const video = el as HTMLVideoElement;
    return {
      block: null,
      files: found.files.map(({ url, format, loaded }) => ({
        fileId: this.idOf(el, url),
        format,
        width: loaded && video.videoWidth > 0 ? video.videoWidth : null,
        height: loaded && video.videoHeight > 0 ? video.videoHeight : null,
      })),
    };
  }

  /** The address behind an earlier description, if the player still offers it. */
  resolve(el: HTMLMediaElement, fileId: string): { url: string; type: string | null; format: Format } | null {
    const found = this.find(el);
    if ('block' in found) return null;
    const file = found.files.find((f) => this.idOf(el, f.url) === fileId);
    return file ? { url: file.url, type: file.type, format: file.format } : null;
  }

  private find(el: HTMLMediaElement): { block: SaveBlock } | { files: Found[] } {
    if (el.srcObject) return { block: 'stream' };
    if (!el.currentSrc || el.error) return { block: 'nothing' };
    if (el.mediaKeys || this.encrypted.has(el)) return { block: 'protected' };
    const current = judgeFile(el.currentSrc, typeOf(el, el.currentSrc));
    const audio = !(el instanceof HTMLVideoElement);
    if (!current.ok) return { block: audio && current.block === 'format' ? 'audio' : current.block };
    if (audio) return { block: 'audio' };
    // Until the player has read the file's header, a file name is only a claim.
    if (el.readyState === 0) return { block: 'loading' };
    if (!Number.isFinite(el.duration)) return { block: 'live' };
    if (el.getAttribute('controlslist')?.toLowerCase().includes('nodownload'))
      return { block: 'site-disabled' };
    const files: Found[] = [
      { url: el.currentSrc, type: typeOf(el, el.currentSrc), format: current.format, loaded: true },
    ];
    // Alternatives the page itself lists for this player, on the same sites as the file that works.
    for (const source of el.querySelectorAll('source')) {
      const other = judgeFile(source.src, source.type || null);
      if (!other.ok || files.some((f) => f.url === source.src) || files.length === MAX_FILES) continue;
      if (other.url.origin !== current.url.origin && other.url.origin !== location.origin) continue;
      files.push({ url: source.src, type: source.type || null, format: other.format, loaded: false });
    }
    return { files };
  }

  private idOf(el: HTMLMediaElement, url: string): string {
    let ids = this.ids.get(el);
    if (!ids) this.ids.set(el, (ids = new Map<string, string>()));
    let id = ids.get(url);
    if (!id) ids.set(url, (id = `f${this.nextId++}`));
    return id;
  }
}
