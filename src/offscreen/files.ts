// Holds a file between the page that reads it and Chrome's download manager. The bytes go straight to disk, into
// storage that belongs to the extension and that no site can see, so a long film needs no more memory than a short
// one. A file is here only while it is being saved.
import { fromText } from '../core/bytes.ts';
import {
  FILE_FOLDER,
  FILE_PIECE_BYTES,
  FILE_SILENCE_MS,
  FORMATS,
  factsOf,
  HEAD_BYTES,
  MAX_SAVE_BYTES,
  mimeOf,
  type Format,
  type Part,
} from '../core/downloads.ts';
import { AlloyError, ERROR_CODES, toAlloyError, type ErrorCode } from '../core/errors.ts';
import { Mp4Error, soundOf } from '../core/mp4.ts';
import { finite, nullable, object, oneOf, text } from '../core/validate.ts';

/** Room to leave on the disk, for Chrome's own copy the same amount again is needed. */
const COPIES = 2;

interface Held {
  tabId: number;
  documentId: string;
  /** Connected once. A second page cannot add to the same file. */
  taken: boolean;
  received: number;
  total: number | null;
  file: FileSystemFileHandle | null;
  url: string | null;
  dropping: Promise<void> | null;
  /** Ends the reading, and resolves when nothing is being written any more. */
  stop: () => Promise<void>;
}

/** One message is about a megabyte, which is 1.4 million characters. */
const isBegin = object({ begin: object({ format: oneOf(FORMATS), total: nullable(finite) }) });
const isData = object({ data: text(4 * Math.ceil(FILE_PIECE_BYTES / 3)) });
const isEnd = object({ end: finite });
const isFail = object({ fail: oneOf(ERROR_CODES) });

export class FileShelf {
  private readonly held = new Map<string, Held>();
  private readonly tell: (key: string, code: ErrorCode | null) => void;
  private folder: Promise<FileSystemDirectoryHandle> | null = null;

  constructor(tell: (key: string, code: ErrorCode | null) => void) {
    this.tell = tell;
  }

  listen(): void {
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name.startsWith('file:')) void this.receive(port, port.name.slice(5));
    });
  }

  /** From now on this one document may send this one file. */
  async expect(key: string, tabId: number, documentId: string): Promise<void> {
    await this.open();
    this.held.set(key, {
      tabId,
      documentId,
      taken: false,
      received: 0,
      total: null,
      file: null,
      url: null,
      dropping: null,
      stop: () => Promise.resolve(),
    });
  }

  progress(key: string): { received: number; total: number | null } | null {
    const held = this.held.get(key);
    return held ? { received: held.received, total: held.total } : null;
  }

  /** Makes a finished file available to Chrome, under an address only this browser can use. */
  async publish(key: string, format: Format, part: Part): Promise<{ url: string; format: Format }> {
    const held = this.held.get(key);
    if (!held?.file || held.dropping || held.url) throw new AlloyError('file-network');
    const file = await held.file.getFile();
    if (file.size !== held.received) throw new AlloyError('file-disk');
    if (!factsOf(format).starts(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer())))
      throw new AlloyError('wrong-type');
    let ready: Blob = file.slice(0, file.size, mimeOf(format));
    let made = format;
    if (part === 'sound') {
      const sound = await soundOf(file).catch((error: unknown) => {
        throw error instanceof Mp4Error ? new AlloyError(error.problem) : error;
      });
      made = 'm4a';
      ready = new Blob([sound.head, ...sound.ranges.map(({ from, to }) => file.slice(from, to))], {
        type: mimeOf(made),
      });
    }
    const current = this.held.get(key);
    if (!current || current.dropping || current.url || current !== held) throw new AlloyError('file-network');
    held.url = URL.createObjectURL(ready);
    return { url: held.url, format: made };
  }

  async drop(key: string): Promise<void> {
    const held = this.held.get(key);
    if (!held) return;
    held.dropping ??= (async () => {
      if (held.url) URL.revokeObjectURL(held.url);
      // Chrome does not delete a file that is still being written.
      await held.stop();
      await this.remove(key);
      this.held.delete(key);
    })();
    await held.dropping;
  }

  /** Drops everything else. */
  async keep(keys: readonly string[]): Promise<void> {
    for (const key of [...this.held.keys()]) if (!keys.includes(key)) await this.drop(key);
  }

  private async remove(key: string): Promise<void> {
    await (await this.open()).removeEntry(key).catch(() => undefined);
  }

  /** The folder, emptied once for each life of this page: what an earlier one left behind belongs to nobody. */
  private open(): Promise<FileSystemDirectoryHandle> {
    this.folder ??= (async () => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(FILE_FOLDER, { recursive: true }).catch(() => undefined);
      return root.getDirectoryHandle(FILE_FOLDER, { create: true });
    })();
    return this.folder;
  }

  private async receive(port: chrome.runtime.Port, key: string): Promise<void> {
    const held = this.held.get(key);
    const { sender } = port;
    if (
      !held ||
      held.taken ||
      held.dropping ||
      sender?.id !== chrome.runtime.id ||
      sender.tab?.id !== held.tabId ||
      sender.documentId !== held.documentId
    ) {
      port.disconnect();
      return;
    }
    held.taken = true;
    // Chrome delivers messages whether or not the last one is dealt with, so they stand in line here.
    const line: unknown[] = [];
    let wake: () => void = () => undefined;
    const connection = { gone: false };
    let over: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => (over = resolve));
    held.stop = () => {
      connection.gone = true;
      line.length = 0;
      wake();
      return ended;
    };
    port.onMessage.addListener((message: unknown) => {
      if (connection.gone) return;
      // The sender waits for a disk-write acknowledgement before posting another chunk.
      if (line.length) connection.gone = true;
      else line.push(message);
      wake();
    });
    port.onDisconnect.addListener(() => {
      connection.gone = true;
      wake();
    });
    const next = async (): Promise<unknown> => {
      while (line.length === 0) {
        if (connection.gone) throw new AlloyError('file-network');
        let timer: ReturnType<typeof setTimeout> | undefined;
        await new Promise<void>((resolve, reject) => {
          wake = resolve;
          timer = setTimeout(() => reject(new AlloyError('file-network')), FILE_SILENCE_MS);
        }).finally(() => clearTimeout(timer));
      }
      if (connection.gone) throw new AlloyError('file-network');
      return line.shift();
    };
    /** Asks for the next piece. The page can close while the last one is being written. */
    const more = () => {
      try {
        port.postMessage(true);
      } catch {
        throw new AlloyError('file-network');
      }
    };
    let writer: FileSystemWritableFileStream | null = null;
    try {
      const first = await next();
      if (!isBegin(first)) throw new AlloyError('invalid-message');
      const { format, total } = first.begin;
      if (total !== null && (!Number.isSafeInteger(total) || total <= 0))
        throw new AlloyError('invalid-message');
      if ((total ?? 0) > MAX_SAVE_BYTES) throw new AlloyError('file-too-large');
      held.total = total;
      const { quota = 0, usage = 0 } = await navigator.storage.estimate();
      if ((total ?? 0) * COPIES > quota - usage) throw new AlloyError('disk-space');
      const file = await (await this.open()).getFileHandle(key, { create: true });
      writer = await file.createWritable();
      const prefix = new Uint8Array(HEAD_BYTES);
      let headLength = 0;
      const validHead = () => factsOf(format).starts(prefix.subarray(0, headLength));
      more();
      for (;;) {
        const message = await next();
        if (isFail(message)) throw new AlloyError(message.fail);
        if (isEnd(message)) {
          if (message.end !== held.received || (total !== null && total !== held.received))
            throw new AlloyError('file-network');
          if (headLength < HEAD_BYTES && !validHead()) throw new AlloyError('wrong-type');
          break;
        }
        if (!isData(message)) throw new AlloyError('invalid-message');
        const bytes = fromText(message.data);
        if (bytes.length === 0 || bytes.length > FILE_PIECE_BYTES) throw new AlloyError('invalid-message');
        if (held.received + bytes.length > MAX_SAVE_BYTES) throw new AlloyError('file-too-large');
        if (total !== null && held.received + bytes.length > total) throw new AlloyError('file-network');
        if (headLength < HEAD_BYTES) {
          const piece = bytes.subarray(0, HEAD_BYTES - headLength);
          prefix.set(piece, headLength);
          headLength += piece.length;
          if (headLength === HEAD_BYTES && !validHead()) throw new AlloyError('wrong-type');
        }
        await writer.write(bytes);
        held.received += bytes.length;
        more();
      }
      await writer.close();
      writer = null;
      if (connection.gone) throw new AlloyError('file-network');
      held.file = file;
      this.tell(key, null);
    } catch (error) {
      await writer?.abort().catch(() => undefined);
      // Only then is it forgotten: until its file is gone, this page must not be closed.
      await this.remove(key);
      this.held.delete(key);
      port.disconnect();
      const full = error instanceof DOMException && error.name === 'QuotaExceededError';
      const { code } = full ? new AlloyError('disk-space') : toAlloyError(error);
      this.tell(key, code === 'internal' ? 'file-disk' : code);
    } finally {
      over();
    }
  }
}
