import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { Mp4Error, soundOf, type Readable } from '../../src/core/mp4.ts';

const MEDIA = join(import.meta.dirname, '../fixtures/media');
const load = (name: string) => new Blob([readFileSync(join(MEDIA, name))]);
const problem = (file: Readable) =>
  soundOf(file).then(
    () => null,
    (e: unknown) => (e instanceof Mp4Error ? e.problem : String(e)),
  );
const build = async (file: Blob) => {
  const { head, ranges } = await soundOf(file);
  return new Blob([head, ...ranges.map((r) => file.slice(r.from, r.to))]);
};
const u32 = (...v: number[]) => {
  const view = new DataView(new ArrayBuffer(v.length * 4));
  v.forEach((x, i) => view.setUint32(i * 4, x));
  return new Uint8Array(view.buffer);
};
const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const box = (type: string, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const size = parts.reduce((n, p) => n + p.length, 8);
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of [u32(size), text(type), ...parts]) {
    all.set(p, at);
    at += p.length;
  }
  return all;
};
/** The smallest file with one sound track of the given chunks, with parts that can be bent. */
function tiny(
  change: { entry?: string; stco?: Uint8Array; stsc?: Uint8Array; stsz?: Uint8Array; dref?: number } = {},
) {
  const hdlr = box('hdlr', u32(0, 0), text('soun'), new Uint8Array(13));
  const dinf = box('dinf', box('dref', u32(0, 1), box('url ', u32(change.dref ?? 1))));
  const stbl = box(
    'stbl',
    box('stsd', u32(0, 1), box(change.entry ?? 'mp4a', new Uint8Array(28))),
    change.stsc ?? box('stsc', u32(0, 1, 1, 2, 1)),
    change.stsz ?? box('stsz', u32(0, 0, 4, 3, 1, 2, 2)),
    change.stco ?? box('stco', u32(0, 2, 8, 20)),
  );
  const trak = box('trak', box('tkhd', new Uint8Array(84)), box('mdia', hdlr, box('minf', dinf, stbl)));
  return [box('mdat', text('AAAB........CCDD....')), box('moov', box('mvhd', new Uint8Array(100)), trak)];
}

describe('taking the sound out of an MP4', () => {
  test('copies exactly the samples of the sound track, in order', async () => {
    const [sound] = [await build(new Blob(tiny()))];
    const all = await sound.text();
    expect(all.endsWith('mdatAAABCCDD')).toBe(true);
    // And the new index points at them: taking the sound out of it again changes nothing.
    const again = await build(sound);
    expect(await again.text()).toBe(all);
  });

  test('real files, with the index at either end', async () => {
    for (const [name, size] of [
      ['clip.mp4', 20_512],
      ['clip.mov', 20_616],
      ['frames24.mp4', 39_210],
    ] as const) {
      const file = load(name);
      const { duration, ranges } = await soundOf(file);
      expect(duration, name).toBeCloseTo(6, 2);
      expect(
        ranges.every((r, i) => r.from >= (ranges[i - 1]?.to ?? 0)),
        name,
      ).toBe(true);
      const sound = await build(file);
      expect(sound.size, name).toBe(size);
      expect(await (await build(sound)).text(), name).toBe(await sound.text());
    }
  });

  test('says what is wrong with a file it cannot do this for', async () => {
    expect(await problem(load('inband.mp4'))).toBe('no-sound');
    for (const name of ['clip.webm', 'tone.mp3', 'tone.ogg', 'en.vtt'])
      expect(await problem(load(name)), name).toBe('sound-layout');
    expect(await problem(new Blob([]))).toBe('sound-layout');
    expect(await problem(new Blob(tiny({ entry: 'enca' })))).toBe('sound-protected');
    expect(await problem(new Blob(tiny({ entry: 'sowt' })))).toBe('sound-layout');
    // The media is in another file.
    expect(await problem(new Blob(tiny({ dref: 0 })))).toBe('sound-layout');
    // Made of fragments.
    expect(await problem(new Blob([...tiny(), box('moof')]))).toBe('sound-layout');
  });

  test('an index that lies leads nowhere, and never out of the file', async () => {
    const lies = {
      'chunks after the end': { stco: box('stco', u32(0, 2, 8, 0xfffffff0)) },
      'more chunks than fit': { stco: box('stco', u32(0, 1000, 8, 20)) },
      'more samples than fit': { stsz: box('stsz', u32(0, 0, 1_000_000, 3)) },
      'samples no chunk holds': { stsz: box('stsz', u32(0, 0, 5, 3, 1, 2, 2, 1)) },
      'no runs': { stsc: box('stsc', u32(0, 0)) },
      'more runs than fit': { stsc: box('stsc', u32(0, 9999, 1, 2, 1)) },
      'huge samples': { stsz: box('stsz', u32(0, 0xffffffff, 4)) },
      'no samples': { stsz: box('stsz', u32(0, 0, 0)) },
    };
    for (const [name, change] of Object.entries(lies))
      expect(await problem(new Blob(tiny(change))), name).toBe('sound-layout');
    const whole = new Uint8Array(await load('clip.mp4').arrayBuffer());
    for (const cut of [4, 8, 100, 30_000, whole.length - 1])
      expect(await problem(new Blob([whole.slice(0, cut)])), String(cut)).toBe('sound-layout');
  });

  test('a file with random damage is refused or copied within its bounds, and never hangs', async () => {
    const whole = new Uint8Array(await load('clip.mp4').arrayBuffer());
    let seed = 7;
    const next = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const from = Buffer.from(whole).indexOf('moov') - 4;
    let copied = 0;
    for (let i = 0; i < 300; i++) {
      const bad = whole.slice();
      for (let k = 0; k < 3; k++) bad[from + next(bad.length - from)] = next(256);
      const plan = await soundOf(new Blob([bad])).catch((e: unknown) => {
        expect(e).toBeInstanceOf(Mp4Error);
        return null;
      });
      if (!plan) continue;
      copied++;
      expect(plan.ranges.every((r) => r.from >= 0 && r.to <= bad.length && r.from < r.to)).toBe(true);
    }
    expect(copied).toBeGreaterThan(0);
  });
});
