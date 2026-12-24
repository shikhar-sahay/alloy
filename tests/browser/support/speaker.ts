import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { SPEAKER } from './desktop.ts';

const RATE = 48_000;
const KEEP_BYTES = RATE * 2 * 30;

/** Listens to what the output device really receives. */
export class Speaker {
  private readonly chunks: { at: number; data: Buffer }[] = [];
  private bytes = 0;
  private readonly process = spawn(
    'parec',
    ['-d', `${SPEAKER}.monitor`, '--format=s16le', `--rate=${RATE}`, '--channels=1', '--latency-msec=20'],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  );

  constructor() {
    this.process.stdout.on('data', (data: Buffer) => {
      this.chunks.push({ at: Date.now(), data });
      this.bytes += data.length;
      while (this.bytes > KEEP_BYTES) this.bytes -= this.chunks.shift()?.data.length ?? this.bytes;
    });
  }

  since(from: number): Int16Array {
    const b = Buffer.concat(this.chunks.filter((c) => c.at >= from).map((c) => c.data));
    return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)));
  }

  /** Steady level of each tone, in dBFS, over the next 0.6 s. */
  async levels(tones: readonly number[]): Promise<number[]> {
    await sleep(350);
    const from = Date.now();
    await sleep(660);
    const pcm = this.since(from);
    return tones.map((hz) => steadyLevel(pcm, hz));
  }

  close(): void {
    this.process.kill();
  }
}

/** Strength of one tone in a short stretch of sound, in dBFS. */
export function level(pcm: Int16Array, hz: number): number {
  const w = (2 * Math.PI * hz) / RATE;
  let re = 0;
  let im = 0;
  for (const [i, sample] of pcm.entries()) {
    const x = sample * (1 - Math.cos((2 * Math.PI * i) / pcm.length));
    re += x * Math.cos(w * i);
    im += x * Math.sin(w * i);
  }
  return Math.max(-120, 20 * Math.log10((2 * Math.hypot(re, im)) / pcm.length / 32_768 + 1e-9));
}

/** The median of 50 ms frames, because a looping file jumps phase where it wraps. */
function steadyLevel(pcm: Int16Array, hz: number): number {
  const size = RATE / 20;
  const frames: number[] = [];
  for (let i = 0; i + size <= pcm.length; i += size) frames.push(level(pcm.subarray(i, i + size), hz));
  return frames.sort((a, b) => a - b)[frames.length >> 1] ?? -120;
}

/** Level of one tone on the left and on the right speaker, in dBFS. */
export async function sides(hz: number): Promise<[number, number]> {
  await sleep(350);
  const recorder = spawn(
    'parec',
    ['-d', `${SPEAKER}.monitor`, '--format=s16le', `--rate=${RATE}`, '--channels=2', '--latency-msec=20'],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const chunks: Buffer[] = [];
  recorder.stdout.on('data', (data: Buffer) => chunks.push(data));
  await sleep(1000);
  recorder.kill();
  const b = Buffer.concat(chunks);
  const both = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
  // The first tenth of a second is the recorder starting up.
  const side = (offset: number) => both.filter((_, i) => i % 2 === offset).subarray(RATE / 10);
  return [steadyLevel(side(0), hz), steadyLevel(side(1), hz)];
}
