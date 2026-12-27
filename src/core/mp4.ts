// Takes the sound out of an MP4 or QuickTime file without decoding it. The compressed frames are copied as they
// are, so nothing is lost and it takes a moment, not minutes. Only the index at the front is written anew.
// The file is never read as a whole: its index is, and the sound is referred to by position.

export interface Readable {
  readonly size: number;
  slice(from: number, to: number): { arrayBuffer(): Promise<ArrayBuffer> };
}
/** Stretches of the input to copy after `head`, in order. */
export interface SoundOnly {
  head: Uint8Array<ArrayBuffer>;
  ranges: { from: number; to: number }[];
  /** Seconds, from the index. */
  duration: number;
}
export type SoundProblem = 'no-sound' | 'sound-layout' | 'sound-protected';
export class Mp4Error extends Error {
  readonly problem: SoundProblem;
  constructor(problem: SoundProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** An index of a file of several hours is a few megabytes. */
const MAX_INDEX = 48 * 1024 * 1024;
const MAX_BOXES = 10_000;

interface Box {
  type: string;
  /** With its own header. */
  from: number;
  /** Where its content begins. */
  body: number;
  to: number;
}

const fail = (problem: SoundProblem): never => {
  throw new Mp4Error(problem);
};
const typeAt = (view: DataView, at: number) =>
  String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

/** The boxes directly inside a stretch of the index. */
function boxesIn(view: DataView, from: number, to: number): Box[] {
  const found: Box[] = [];
  for (let at = from; at + 8 <= to;) {
    let size = view.getUint32(at);
    let body = at + 8;
    if (size === 1) {
      if (at + 16 > to) return fail('sound-layout');
      size = Number(view.getBigUint64(at + 8));
      body = at + 16;
    } else if (size === 0) size = to - at;
    if (size < body - at || at + size > to || found.length > MAX_BOXES) return fail('sound-layout');
    found.push({ type: typeAt(view, at + 4), from: at, body, to: at + size });
    at += size;
  }
  return found;
}

/** Walks the top of the file, where the index may come before or after the media. */
async function findIndex(file: Readable): Promise<DataView<ArrayBuffer>> {
  let index: { from: number; to: number } | null = null;
  let steps = 0;
  for (let at = 0; at + 8 <= file.size;) {
    if (++steps > MAX_BOXES) fail('sound-layout');
    const head = new DataView(await file.slice(at, Math.min(at + 16, file.size)).arrayBuffer());
    let size = head.getUint32(0);
    if (size === 1 && head.byteLength === 16) size = Number(head.getBigUint64(8));
    else if (size === 0) size = file.size - at;
    const type = typeAt(head, 4);
    if (size < 8 || at + size > file.size) fail('sound-layout');
    if (type === 'moov') index ??= { from: at, to: at + size };
    // A file made of fragments keeps an index in every one of them.
    if (type === 'moof') fail('sound-layout');
    at += size;
  }
  if (!index || index.to - index.from > MAX_INDEX) return fail('sound-layout');
  return new DataView(await file.slice(index.from, index.to).arrayBuffer());
}

const u32 = (...values: number[]) => {
  const view = new DataView(new ArrayBuffer(values.length * 4));
  values.forEach((v, i) => view.setUint32(i * 4, v));
  return new Uint8Array(view.buffer);
};
const join = (parts: readonly Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
};
const box = (type: string, ...content: Uint8Array[]) => {
  const body = join(content);
  return join([u32(body.length + 8), Uint8Array.from(type, (c) => c.charCodeAt(0)), body]);
};

/** Sizes of the stretches in which the samples of a track are stored, and where each begins. */
function chunksOf(view: DataView, table: (type: string) => Box | undefined): { at: number; size: number }[] {
  const need = (type: string) => table(type) ?? fail('sound-layout');
  const [stsc, stsz] = [need('stsc'), need('stsz')];
  const wide = table('co64');
  const offsets = wide ?? need('stco');
  const count = view.getUint32(offsets.body + 4);
  const step = wide ? 8 : 4;
  if (offsets.body + 8 + count * step > offsets.to) fail('sound-layout');
  const same = view.getUint32(stsz.body + 4);
  const samples = view.getUint32(stsz.body + 8);
  if (same === 0 && stsz.body + 12 + samples * 4 > stsz.to) fail('sound-layout');
  const runs = view.getUint32(stsc.body + 4);
  if (runs === 0 || stsc.body + 8 + runs * 12 > stsc.to) fail('sound-layout');
  const chunks: { at: number; size: number }[] = [];
  let run = 0;
  let sample = 0;
  for (let i = 0; i < count; i++) {
    // Runs name the first chunk they apply to, counted from one.
    while (run + 1 < runs && view.getUint32(stsc.body + 8 + (run + 1) * 12) <= i + 1) run++;
    const each = view.getUint32(stsc.body + 8 + run * 12 + 4);
    const last = Math.min(sample + each, samples);
    let size = same === 0 ? 0 : (last - sample) * same;
    if (same === 0) for (let s = sample; s < last; s++) size += view.getUint32(stsz.body + 12 + s * 4);
    sample = last;
    const at = offsets.body + 8 + i * step;
    chunks.push({ at: wide ? Number(view.getBigUint64(at)) : view.getUint32(at), size });
  }
  if (sample !== samples || samples === 0) fail('sound-layout');
  return chunks;
}

/** Plans a file that holds the first sound track of `file` and nothing else. */
export async function soundOf(file: Readable): Promise<SoundOnly> {
  try {
    return plan(await findIndex(file), file.size);
  } catch (error) {
    if (error instanceof Mp4Error) throw error;
    // Reading past the end of a damaged index.
    throw new Mp4Error('sound-layout');
  }
}

function plan(view: DataView<ArrayBuffer>, fileSize: number): SoundOnly {
  const bytes = (b: { from: number; to: number }) => new Uint8Array(view.buffer, b.from, b.to - b.from);
  const [moov] = boxesIn(view, 0, view.byteLength);
  if (!moov) return fail('sound-layout');
  const top = boxesIn(view, moov.body, moov.to);
  const mvhd = top.find((b) => b.type === 'mvhd') ?? fail('sound-layout');
  const inside = (parent: Box, type: string) =>
    boxesIn(view, parent.body, parent.to).find((b) => b.type === type);
  const path = (from: Box, ...types: string[]) =>
    types.reduce<Box | undefined>((b, type) => b && inside(b, type), from);

  const track = top.find((trak) => {
    const hdlr = trak.type === 'trak' ? path(trak, 'mdia', 'hdlr') : undefined;
    return hdlr && typeAt(view, hdlr.body + 8) === 'soun';
  });
  if (!track) return fail('no-sound');
  const stbl = path(track, 'mdia', 'minf', 'stbl') ?? fail('sound-layout');
  const tables = boxesIn(view, stbl.body, stbl.to);
  const table = (type: string) => tables.find((b) => b.type === type);
  const stsd = table('stsd') ?? fail('sound-layout');
  const entry = typeAt(view, stsd.body + 12);
  if (entry === 'enca') fail('sound-protected');
  // One description, of a kind that players expect in an M4A file.
  if (view.getUint32(stsd.body + 4) !== 1 || !['mp4a', 'alac'].includes(entry)) fail('sound-layout');
  // The media has to be in this file, not in another one it points to.
  const dref = path(track, 'mdia', 'minf', 'dinf', 'dref');
  if (dref && !boxesIn(view, dref.body + 8, dref.to).every((b) => (view.getUint32(b.body) & 1) === 1))
    fail('sound-layout');

  const chunks = chunksOf(view, table);
  if (chunks.some((c) => c.at + c.size > fileSize)) fail('sound-layout');
  const total = chunks.reduce((n, c) => n + c.size, 0);
  if (total + view.byteLength + 1024 > 0xffff_ffff) fail('sound-layout');

  /** Copies a box, with one box deep inside replaced. */
  const replace = (b: Box, types: string[], by: Uint8Array): Uint8Array =>
    box(
      b.type,
      ...boxesIn(view, b.body, b.to).map((child) => {
        if (child.type !== types[0]) return bytes(child);
        return types.length === 1 ? by : replace(child, types.slice(1), by);
      }),
    );
  const ftyp = box(
    'ftyp',
    Uint8Array.from('M4A \x00\x00\x02\x00M4A mp42isom', (c) => c.charCodeAt(0)),
  );
  const oldTable = table('co64') ? 'co64' : 'stco';
  const build = (start: number) => {
    let at = start;
    const places = chunks.map((c) => (at += c.size) - c.size);
    const stco = box('stco', u32(0, places.length), placesTable(places));
    // A longer picture would otherwise leave silence at the end of the time line.
    const header = bytes(mvhd).slice();
    const wide = view.getUint8(mvhd.body) === 1;
    const tkhd = inside(track, 'tkhd') ?? fail('sound-layout');
    const from = tkhd.body + (view.getUint8(tkhd.body) === 1 ? 28 : 20);
    const length = view.getUint8(tkhd.body) === 1 ? Number(view.getBigUint64(from)) : view.getUint32(from);
    const own = new DataView(header.buffer);
    const place = mvhd.body - mvhd.from + (wide ? 24 : 16);
    if (wide) own.setBigUint64(place, BigInt(length));
    else own.setUint32(place, length);
    const scale = view.getUint32(mvhd.body + (wide ? 20 : 12));
    return {
      moov: box('moov', header, replace(track, ['mdia', 'minf', 'stbl', oldTable], stco)),
      duration: scale > 0 ? length / scale : 0,
    };
  };
  // The index is as long whatever numbers it holds, so one try tells where the sound will begin.
  const size = build(0).moov.length;
  const { moov: index, duration } = build(ftyp.length + size + 8);
  const ranges: { from: number; to: number }[] = [];
  for (const { at, size: length } of chunks) {
    const last = ranges.at(-1);
    if (last?.to === at) last.to += length;
    else if (length > 0) ranges.push({ from: at, to: at + length });
  }
  const mdat = join([u32(total + 8), Uint8Array.from('mdat', (c) => c.charCodeAt(0))]);
  return { head: join([ftyp, index, mdat]), ranges, duration };
}

function placesTable(places: readonly number[]): Uint8Array {
  const view = new DataView(new ArrayBuffer(places.length * 4));
  places.forEach((p, i) => view.setUint32(i * 4, p));
  return new Uint8Array(view.buffer);
}
