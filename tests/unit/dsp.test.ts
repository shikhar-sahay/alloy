// Known signals through the production arithmetic, read back sample by sample.
import { expect, test } from 'vitest';
import {
  Booster,
  Compressor,
  Limiter,
  LoudnessMeter,
  Output,
  Ramp,
  Strip,
  type StripSettings,
} from '../../src/offscreen/dsp.ts';
import { BOOST, boostDb, CEILING_DB, LOUDNESS, toDb, toGain } from '../../src/core/sound.ts';

const RATE = 48_000;
const CEILING = toGain(CEILING_DB);
type Signal = (i: number) => number;
const sine =
  (hz: number, db = 0, rate = RATE): Signal =>
  (i) =>
    toGain(db) * Math.sin((2 * Math.PI * hz * i) / rate);
/** The same every run. */
function noise(db: number, seed = 1): Signal {
  let s = seed;
  return () => {
    s = (s * 48_271) % 2_147_483_647;
    return toGain(db) * ((2 * s) / 2_147_483_647 - 1);
  };
}

interface Unit {
  process(a?: Float32Array, b?: Float32Array, c?: Float32Array, d?: Float32Array): void;
}
function run(unit: Unit, seconds: number, l: Signal, r: Signal = l, each?: (i: number) => void) {
  const n = Math.ceil((seconds * RATE) / 128) * 128;
  const inL = Float32Array.from({ length: n }, (_, i) => l(i));
  const inR = Float32Array.from({ length: n }, (_, i) => r(i));
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i += 128) {
    each?.(i);
    const cut = (a: Float32Array) => a.subarray(i, i + 128);
    unit.process(cut(inL), cut(inR), cut(outL), cut(outR));
  }
  return { inL, inR, outL, outR };
}
const peak = (x: Float32Array, from = 0, to = x.length) =>
  x.subarray(from, to).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rmsDb = (x: Float32Array, from: number, to = x.length) =>
  10 * Math.log10(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
const biggestStep = (x: Float32Array, from = 1, to = x.length) => {
  let most = 0;
  for (let i = from; i < to; i++) most = Math.max(most, Math.abs((x[i] ?? 0) - (x[i - 1] ?? 0)));
  return most;
};

const plain: StripSettings = {
  volume: 1,
  muted: false,
  duck: 1,
  compressor: { on: false, threshold: -30, ratio: 3 },
  normalize: false,
  lift: 0,
  balance: 0,
  mono: false,
  fade: 0.05,
};
const strip = (change: Partial<StripSettings> = {}) => new Strip(RATE, { ...plain, ...change });

// Protection

const chirp: Signal = (i) => {
  const t = i / RATE;
  return 4 * Math.sin((2 * Math.PI * 20 * (1000 ** (t / 2) - 1) * 2) / Math.log(1000));
};
test.each<[string, Signal, Signal?]>([
  ['two coherent full-scale tones', (i) => 2 * sine(1000)(i)],
  ['four coherent full-scale tones', (i) => 4 * sine(60)(i)],
  ['a lone impulse 24 dB over', (i) => (i === 5000 ? 16 : 0)],
  ['impulses of both signs, close together', (i) => (i % 37 === 0 ? 8 : i % 41 === 0 ? -11 : 0.1)],
  ['a square wave 12 dB over', (i) => 4 * Math.sign(sine(200)(i))],
  ['a sweep from 20 Hz to 20 kHz, 12 dB over', chirp],
  ['noise 18 dB over', noise(18)],
  ['one side only', (i) => 5 * sine(300)(i), () => 0],
  ['a constant offset', () => 3],
  ['bursts that start at full level', (i) => (i % 9600 < 300 ? 6 : 0)],
])('no sample passes the ceiling: %s', (_, l, r) => {
  const { outL, outR } = run(new Output(RATE, 1), 2, l, r);
  expect(Math.max(peak(outL), peak(outR))).toBeLessThanOrEqual(Math.fround(CEILING));
});

test('what stays under the ceiling is only delayed, bit for bit', () => {
  const delay = new Limiter(RATE).delay;
  const { inL, outL } = run(new Output(RATE, 1), 1, (i) => 0.96 * sine(997)(i));
  expect(delay / RATE).toBeLessThan(0.0016);
  expect(outL.subarray(delay)).toEqual(inL.subarray(0, inL.length - delay));
});

test('limiting a steady tone keeps its shape and does not hold it far below the ceiling', () => {
  const { outL } = run(new Output(RATE, 1), 2, (i) => 2 * sine(1000)(i));
  expect(toDb(peak(outL, RATE))).toBeGreaterThan(CEILING_DB - 0.05);
  // Everything that is not the tone itself: harmonic distortion plus noise.
  let re = 0;
  let im = 0;
  let all = 0;
  for (let i = RATE; i < 2 * RATE; i++) {
    const v = outL[i] ?? 0;
    re += v * Math.cos((2 * Math.PI * 1000 * i) / RATE);
    im += v * Math.sin((2 * Math.PI * 1000 * i) / RATE);
    all += v * v;
  }
  const tone = (2 * (re * re + im * im)) / RATE;
  expect(10 * Math.log10((all - tone) / all)).toBeLessThan(-50);
});

test('the gain recovers after a peak, without a jump', () => {
  const { outL } = run(new Output(RATE, 1), 1, (i) => (i < 4800 ? 8 : 0.5) * sine(500)(i));
  expect(toDb(peak(outL, 0.6 * RATE))).toBeCloseTo(toDb(0.5), 1);
  // The steepest slope of the input tone at this level bounds any click.
  expect(biggestStep(outL, 5200)).toBeLessThan(0.05);
});

test('sources that join and leave at full scale stay under the ceiling', () => {
  const l: Signal = (i) =>
    sine(440)(i) + (i > 9000 ? sine(440)(i) : 0) + (i > 20_000 && i < 30_000 ? noise(6)(i) : 0);
  const out = new Output(RATE, 1);
  const { outL } = run(out, 1, l);
  expect(peak(outL)).toBeLessThanOrEqual(Math.fround(CEILING));
  expect(out.read()).toMatchObject({ before: expect.any(Number) as number });
});

test('readings say what came in, what went out and what was taken away', () => {
  const out = new Output(RATE, 1);
  run(out, 0.5, (i) => 2 * sine(1000)(i));
  const r = out.read();
  expect(toDb(r.before)).toBeCloseTo(6.02, 1);
  expect(toDb(r.peak[0])).toBeCloseTo(CEILING_DB, 1);
  expect(r.reduction).toBeCloseTo(6.02 - CEILING_DB, 1);
  run(out, 0.5, sine(1000, -20));
  expect(out.read().before).toBeCloseTo(0.1, 2);
  run(out, 0.5, () => 0);
  out.read();
  run(out, 0.1, () => 0);
  expect(out.read()).toEqual({ peak: [0, 0], before: 0, reduction: 0 });
});

test('broken samples cannot get stuck in the graph', () => {
  const s = strip({ normalize: true, compressor: { on: true, threshold: -30, ratio: 4 } });
  const bad = [Number.NaN, Infinity, -Infinity, 1e30];
  run(s, 0.5, (i) => (i < 400 ? (bad[i % 4] ?? 0) : sine(1000, -20)(i)));
  const { outL } = run(s, 2, sine(1000, -40));
  expect(outL.every(Number.isFinite)).toBe(true);
  expect(rmsDb(outL, RATE)).toBeGreaterThan(-60);
  expect(peak(run(new Output(RATE, 1), 0.1, (i) => bad[i % 4] ?? 0).outL)).toBeLessThanOrEqual(CEILING);
});

// Compression

test('compression follows its curve within half a decibel', () => {
  const settings = { on: true, threshold: -30, ratio: 4 };
  for (const level of [-50, -40, -30, -20, -10, 0]) {
    const s = strip({ compressor: settings });
    const { outL } = run(s, 1.5, sine(1000, level));
    const measured = toDb(peak(outL, RATE));
    const expected = level - Compressor.curve(level, settings);
    expect(Math.abs(measured - expected), `${level} dBFS came out at ${measured}`).toBeLessThan(0.5);
  }
  // 30 dB over the threshold at 4:1 leaves 7.5 dB over it.
  expect(0 - Compressor.curve(0, settings)).toBeCloseTo(-22.5, 5);
});

test('compression narrows the range, never adds level, and is exact when off', () => {
  const pulse: Signal = (i) => sine(400, i % 48_000 < 24_000 ? -6 : -36)(i);
  const range = (on: boolean) => {
    const { outL } = run(strip({ compressor: { on, threshold: -36, ratio: 6 } }), 4, pulse);
    return rmsDb(outL, 3.2 * RATE, 3.45 * RATE) - rmsDb(outL, 3.8 * RATE, 3.98 * RATE);
  };
  expect(range(false)).toBeCloseTo(30, 1);
  expect(range(true)).toBeLessThan(12);
  const { inL, outL } = run(strip({ compressor: { on: true, threshold: -50, ratio: 10 } }), 1, noise(-6));
  expect(outL.every((v, i) => Math.abs(v) <= Math.abs(inL[i] ?? 0) + 1e-6)).toBe(true);
  const off = run(strip(), 0.5, noise(-6));
  expect(off.outL).toEqual(off.inL);
});

test('compression takes hold and lets go without a click, and both sides move together', () => {
  const s = strip();
  const on = { on: true, threshold: -40, ratio: 8 };
  const { outL, outR } = run(s, 4, sine(200, -6), sine(200, -26), (i) => {
    if (i === 24_064) s.set({ ...plain, compressor: on });
    if (i === 60_032) s.set(plain);
  });
  expect(biggestStep(outL)).toBeLessThan(0.016);
  expect(rmsDb(outL, 50_000, 60_000) - rmsDb(outR, 50_000, 60_000)).toBeCloseTo(20, 1);
  expect(rmsDb(outL, 160_000)).toBeCloseTo(-9.01, 1);
});

// Loudness

test('loudness agrees with the reference values of BS.1770 and EBU Tech 3341', () => {
  const loud = (rate: number, l: Signal, r: Signal = l, seconds = 5) => {
    const m = new LoudnessMeter(rate);
    for (let i = 0; i < seconds * rate; i++) m.add(l(i), r(i));
    return m.value;
  };
  // A 1 kHz stereo tone peaking at -23 dBFS reads -23 LUFS. One side alone reads 3 less.
  expect(loud(RATE, sine(1000, -23))).toBeCloseTo(-23, 1);
  expect(loud(RATE, sine(1000, -33))).toBeCloseTo(-33, 1);
  expect(loud(44_100, sine(1000, -23, 44_100))).toBeCloseTo(-23, 1);
  expect(loud(RATE, sine(1000, -23), () => 0)).toBeCloseTo(-26, 1);
  // Low notes count for less and the presence region for more.
  expect(loud(RATE, sine(40, -23))).toBeLessThan(-27);
  expect(loud(RATE, sine(4000, -23))).toBeGreaterThan(-21);
  // Not enough sound to say anything.
  expect(loud(RATE, () => 0)).toBeNull();
  expect(loud(RATE, sine(1000, -80))).toBeNull();
  expect(loud(RATE, sine(1000, -20), sine(1000, -20), 0.8)).toBeNull();
});

test('pauses do not make speech seem quieter than it is', () => {
  const m = new LoudnessMeter(RATE);
  for (let i = 0; i < 9 * RATE; i++) {
    const x = i % (3 * RATE) < 1.5 * RATE ? sine(1000, -23)(i) : sine(1000, -55)(i);
    m.add(x, x);
  }
  expect(Math.abs((m.value ?? 0) + 23)).toBeLessThan(1);
});

const evened = (l: Signal, seconds = 12) => {
  const s = strip({ normalize: true });
  const { outL, outR } = run(s, seconds, l);
  const m = new LoudnessMeter(RATE);
  for (let i = Math.round((seconds - 3) * RATE); i < outL.length; i++) m.add(outL[i] ?? 0, outR[i] ?? 0);
  return { value: m.value ?? -120, reading: s.read(), outL };
};

test.each([
  ['tone at -8', sine(1000, -8)],
  ['tone at -20', sine(1000, -20)],
  ['bass at -6', sine(80, -6)],
  ['hiss at -10', noise(-10)],
] as const)('loudness normalization brings %s within 1 LU of the target', (_, source) => {
  expect(Math.abs(evened(source).value - LOUDNESS.target)).toBeLessThan(1);
});

test('loudness normalization leaves quiet audio and silence alone', () => {
  expect(evened(sine(1000, -35)).value).toBeCloseTo(-35, 1);
  expect(evened(() => 0).reading).toMatchObject({ loudness: null, cut: 0 });
});

test('the correction is bounded, and moves slowly enough not to startle', () => {
  const { reading, outL } = evened(sine(1000, 6), 8);
  expect(reading.cut).toBeLessThanOrEqual(LOUDNESS.maxCut);
  const levels = Array.from({ length: 70 }, (_, i) => rmsDb(outL, i * 4800, (i + 1) * 4800));
  for (let i = 1; i < levels.length; i++)
    expect(Math.abs((levels[i] ?? 0) - (levels[i - 1] ?? 0))).toBeLessThan(0.9);
});

test('a source that turns quiet comes back gradually, and a short loud noise is not chased', () => {
  const s = strip({ normalize: true });
  const { outL } = run(s, 30, (i) => sine(1000, i < 10 * RATE ? -8 : -23)(i));
  expect(rmsDb(outL, 29 * RATE)).toBeCloseTo(-26, 0);
  for (let i = 100; i < 299; i++)
    expect(
      rmsDb(outL, i * 4800 + 4800, i * 4800 + 9600) - rmsDb(outL, i * 4800, i * 4800 + 4800),
    ).toBeLessThan(0.3);
  const click = strip({ normalize: true });
  run(click, 6, (i) => sine(1000, i > 4 * RATE && i < 4 * RATE + 480 ? 0 : -23)(i));
  expect(click.read().cut).toBeLessThan(2);
});

// Levels, sides and fades

test('balance and mono do what their names say', () => {
  const sides = (change: Partial<StripSettings>, l: Signal, r: Signal) => {
    const { outL, outR } = run(strip(change), 0.5, l, r);
    return [peak(outL, 9600), peak(outR, 9600)].map((v) => Math.round(v * 1000) / 1000);
  };
  const L = sine(500, 0);
  const R = sine(900, 0);
  const none: Signal = () => 0;
  expect(sides({ balance: 0 }, L, R)).toEqual([1, 1]);
  expect(sides({ balance: -1 }, L, R)).toEqual([1, 0]);
  expect(sides({ balance: 1 }, L, R)).toEqual([0, 1]);
  expect(sides({ balance: 0.25 }, L, R)).toEqual([0.75, 1]);
  // Nothing crosses over: this is balance, not panning.
  expect(sides({ balance: 1 }, L, none)).toEqual([0, 0]);
  // Mono keeps both sides, each at half, and never sums above full scale.
  expect(sides({ mono: true }, L, none)).toEqual([0.5, 0.5]);
  expect(sides({ mono: true }, none, R)).toEqual([0.5, 0.5]);
  expect(sides({ mono: true }, L, L)).toEqual([1, 1]);
  expect(sides({ mono: true, balance: -1 }, none, R)).toEqual([0.5, 0]);
});

test('a source with one channel reaches both sides', () => {
  const out = [new Float32Array(128), new Float32Array(128)];
  strip().process(new Float32Array(128).fill(0.5), undefined, out[0], out[1]);
  expect(out.map((o) => o[64])).toEqual([0.5, 0.5]);
});

test('volume, mute and focus are separate levels that multiply', () => {
  const s = strip({ volume: 0.5, duck: 0.2 });
  const level = () => peak(run(s, 0.5, () => 1).outL, 12_000);
  expect(level()).toBeCloseTo(0.1, 5);
  s.set({ ...plain, volume: 0.8, duck: 0.2 });
  expect(level()).toBeCloseTo(0.16, 5);
  s.set({ ...plain, volume: 0.8, duck: 0.2, muted: true });
  expect(level()).toBe(0);
  // Focus ends while muted: the tab stays silent.
  s.set({ ...plain, volume: 0.8, duck: 1, muted: true });
  expect(level()).toBe(0);
  s.set({ ...plain, volume: 0.8 });
  expect(level()).toBeCloseTo(0.8, 5);
});

test.each([0.05, 0.3, 1])('a mute takes %d s, in a straight line, and ends in silence', (fade) => {
  const s = strip({ fade });
  const { outL } = run(
    s,
    2.5,
    () => 1,
    undefined,
    (i) => {
      if (i === 12_800) s.set({ ...plain, fade, muted: true });
    },
  );
  const end = 12_800 + fade * RATE;
  expect(outL[12_799]).toBe(1);
  expect(outL[Math.round(12_800 + (fade * RATE) / 2)]).toBeCloseTo(0.5, 2);
  expect(outL[Math.round(end) + 1]).toBe(0);
  expect(biggestStep(outL)).toBeLessThan(1.05 / (fade * RATE));
});

test('hurried changes never jump, and the last one wins', () => {
  const s = strip({ fade: 0.3 });
  let last = plain;
  const { outL } = run(
    s,
    3,
    () => 1,
    undefined,
    (i) => {
      if (i < 96_000 && i % 1280 === 0) {
        last = { ...plain, fade: 0.3, volume: ((i / 1280) % 7) / 7, muted: (i / 1280) % 3 === 0, duck: 0.2 };
        s.set(last);
      }
      if (i === 96_000) s.set({ ...plain, volume: 0.6 });
    },
  );
  expect(biggestStep(outL)).toBeLessThan(0.004);
  expect(outL.at(-1)).toBeCloseTo(0.6, 5);
});

test('repeating a target does not hold a ramp back', () => {
  const r = new Ramp(0);
  for (let i = 0; i < 100; i++) {
    r.to(1, 100);
    r.next();
  }
  expect(r.value).toBe(1);
});

// Shortcuts

test('a strip with nothing to do takes a shorter way to exactly the same samples', () => {
  const damaged: Signal = (i) =>
    i % 4001 === 0 ? Number.NaN : i % 5003 === 0 ? Infinity : sine(440, -12)(i);
  const states: Partial<StripSettings>[] = [
    {},
    { volume: 0.3 },
    { muted: true },
    { duck: 0.2 },
    { mono: true, balance: -0.4 },
    { compressor: { on: true, threshold: -40, ratio: 6 } },
    {},
    { normalize: true, volume: 0.8 },
    {},
    { volume: 0 },
    {},
  ];
  const play = (shortcut: boolean) => {
    const unit = strip();
    let still = 0;
    if (!shortcut) Object.defineProperty(unit, 'still', { get: () => false });
    const r = run(unit, states.length * 2, damaged, sine(97, -20), (i) => {
      if (i % (RATE * 2) < 128) unit.set({ ...plain, ...states[Math.floor(i / RATE / 2)] });
      if ((unit as unknown as { still: boolean }).still) still++;
    });
    return { ...r, still };
  };
  const [quick, slow] = [play(true), play(false)];
  expect(slow.still).toBe(0);
  // Most of the time really is spent on the short way.
  expect(quick.still).toBeGreaterThan(((states.length * 2 * RATE) / 128) * 0.6);
  let apart = 0;
  quick.outL.forEach((v, i) => (apart = Math.max(apart, Math.abs(v - (slow.outL[i] ?? 0)))));
  quick.outR.forEach((v, i) => (apart = Math.max(apart, Math.abs(v - (slow.outR[i] ?? 0)))));
  // -80 dB, and only in the first moments after compression comes on, because a resting compressor listens to
  // nothing. Before that, not one bit differs.
  expect(apart).toBeLessThan(1e-4);
  expect(quick.outL.subarray(0, 10 * RATE)).toEqual(slow.outL.subarray(0, 10 * RATE));
  expect(quick.outL.every(Number.isFinite)).toBe(true);
});

test('without anyone looking nothing is counted, and the limiter works all the same', () => {
  const loud = Float32Array.from({ length: 128 * 400 }, (_, i) => 4 * sine(300)(i));
  const both = [true, false].map((metering) => {
    const unit = new Output(RATE, 1);
    const out = new Float32Array(loud.length);
    const other = new Float32Array(loud.length);
    for (let i = 0; i < loud.length; i += 128) {
      const cut = (a: Float32Array) => a.subarray(i, i + 128);
      unit.process(cut(loud), cut(loud), cut(out), cut(other), metering);
    }
    return { out, reading: unit.read() };
  });
  expect(both[1]?.out).toEqual(both[0]?.out);
  expect(peak(both[1]?.out ?? loud)).toBeLessThanOrEqual(Math.fround(CEILING));
  expect(both[0]?.reading.before).toBeCloseTo(4, 1);
  expect(both[1]?.reading).toEqual({ peak: [0, 0], before: 0, reduction: 0 });
  const quiet = strip();
  quiet.process(loud, loud, new Float32Array(128), new Float32Array(128), false);
  expect(quiet.read().peak).toEqual([0, 0]);
});

/** Speech-like: bursts of noise with pauses between them, at a given loudness. */
function talk(target: number, seconds: number): Float32Array {
  const hiss = noise(0, 7);
  const raw = Float32Array.from({ length: seconds * RATE }, (_, i) => {
    const t = (i / RATE) % 0.5;
    return t < 0.35 ? hiss(i) * Math.sin((Math.PI * t) / 0.35) : 0;
  });
  const gain = toGain(target - loudnessOf(raw));
  return raw.map((x) => x * gain);
}
function loudnessOf(x: Float32Array, from = 0): number {
  const meter = new LoudnessMeter(RATE);
  for (let i = from; i < x.length; i++) meter.add(x[i] ?? 0, x[i] ?? 0);
  return meter.value ?? -120;
}
const through = (level: number, x: Float32Array, change: Partial<StripSettings> = {}) => {
  const s = strip({});
  s.set({ ...plain, volume: level, ...change });
  return run(s, x.length / RATE, (i) => x[i] ?? 0).outL;
};

test.each([2, 3, 6])('a boost lifts quiet sound by the requested %i×', (level) => {
  const quiet = talk(-40, 10);
  expect(loudnessOf(through(level, quiet), 3 * RATE)).toBeCloseTo(-40 + boostDb(level), 0);
});

test('a boost adds nothing to sustained audio above the loudness threshold', () => {
  const loud = talk(BOOST.loudest + 3, 10);
  const out = through(6, loud);
  const most = out.reduce((m, y, i) => (i < 3 * RATE ? m : Math.max(m, Math.abs(y - (loud[i] ?? 0)))), 0);
  expect(most).toBe(0);
});

test.each([-45, -30, -23, -16, -10])(
  'more boost is never less loud and respects its limit with %i LUFS input',
  (start) => {
    const x = talk(start, 8);
    const levels = [1, 1.5, 2, 3, 4, 6].map((level) => loudnessOf(through(level, x), 3 * RATE));
    levels.forEach((l, i) => expect(l).toBeGreaterThanOrEqual((levels[i - 1] ?? -120) - 0.05));
    expect(levels.at(-1)).toBeLessThan(Math.max(start, BOOST.loudest) + 0.2);
  },
);

test('a boost backs off within two tenths of a second when a quiet scene turns loud, and returns', () => {
  const booster = new Booster(RATE);
  booster.set(boostDb(6));
  const quiet = sine(500, -45);
  const loud = sine(500, -8);
  const added: number[] = [];
  for (let i = 0; i < 12 * RATE; i++) {
    const t = i / RATE;
    const x = (t >= 4 && t < 6 ? loud : quiet)(i);
    booster.next(x, x);
    if (i % 4800 === 0) added.push(booster.addedDb);
  }
  const at = (t: number) => added[Math.round(t * 10)] ?? NaN;
  expect(at(3.9)).toBeCloseTo(boostDb(6), 1);
  // What is left of it after 200 ms is less than the sound may rise above its limit for a moment.
  expect(at(4.3)).toBeLessThan(BOOST.moment);
  expect(at(5.9)).toBe(0);
  expect(at(11.9)).toBeCloseTo(boostDb(6), 1);
});

test('the first loud sample after a quiet passage cannot receive the quiet-passage gain', () => {
  const booster = new Booster(RATE);
  booster.set(boostDb(6));
  const quiet = sine(500, -45);
  for (let i = 0; i < 4 * RATE; i++) booster.next(quiet(i), quiet(i));
  expect(booster.addedDb).toBeCloseTo(boostDb(6), 1);

  // Use the louder channel for both sides so an asymmetric transient cannot shift the stereo balance.
  const transient = -0.55;
  expect(Math.abs(transient * booster.next(0.01, transient))).toBeLessThanOrEqual(toGain(-3) + 1e-9);
  // Already-loud input is left to the final limiter, with no lift from this stage.
  expect(booster.next(1, -1)).toBe(1);
});

test('turning a boost up, down and off makes no click, and off means untouched', () => {
  const tone = sine(200, -30);
  const s = strip({});
  const { inL, outL } = run(s, 6, tone, tone, (i) => {
    if (i === 48_000) s.set({ ...plain, volume: 6 });
    if (i === 144_000) s.set({ ...plain, volume: 2 });
    if (i === 192_000) s.set({ ...plain });
  });
  const steepest = biggestStep(inL) * toGain(boostDb(6));
  expect(biggestStep(outL)).toBeLessThan(steepest * 1.1);
  expect(outL.subarray(5 * RATE)).toEqual(inL.subarray(5 * RATE));
});

test('silence teaches a boost nothing, and the first sound after it is not a shock', () => {
  const s = strip({});
  s.set({ ...plain, volume: 6 });
  const { outL } = run(s, 6, (i) => (i < 3 * RATE ? 0 : sine(500, -6)(i)));
  expect(peak(outL, 0, 3 * RATE)).toBe(0);
  expect(peak(outL)).toBeLessThan(toGain(-6) * 1.02);
});
