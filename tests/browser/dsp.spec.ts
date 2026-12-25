// The production graph inside Chrome, rendered offline: exact samples, no sound card, the same on every system.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { build } from 'vite';
import type { MasterSound, Processing, Tone } from '../../src/core/sound.ts';
import type { GraphApi } from '../fixtures/graph.ts';
import { SITE } from '../fixtures/server.ts';
import { DIST } from './support/desktop.ts';

let script = '';
base.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      write: false,
      lib: {
        entry: resolve(import.meta.dirname, '../fixtures/graph.ts'),
        formats: ['iife'],
        name: 'fixture',
        fileName: 'graph',
      },
    },
  });
  const bundle = Array.isArray(result) ? result[0] : result;
  if (bundle && 'output' in bundle) script = bundle.output[0].code;
});

const test = base.extend<{ lab: Page }>({
  lab: async ({ page }, provide) => {
    await page.goto(`${SITE}/sound-only.html`);
    await page.addScriptTag({ content: script });
    // The worklet is the built file, exactly as it ships.
    await page.evaluate(
      (code) => {
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        (globalThis as { worklet?: string }).worklet = url;
      },
      readFileSync(join(DIST, 'worklet.js'), 'utf8'),
    );
    await provide(page);
  },
});

interface Step {
  at: number;
  volume?: number;
  muted?: boolean;
  duck?: number;
  processing?: Partial<Processing>;
  master?: Partial<MasterSound>;
  level?: number;
  /** Lets a tone that has been flat long enough take its next step towards rest, as a timer does in the product. */
  settle?: boolean;
}
interface Plan {
  seconds: number;
  rate?: number;
  /** Each source: tones as [Hz, left peak, right peak], or one impulse, or a sweep. */
  sources: {
    tones?: [number, number, number][];
    impulse?: number;
    sweep?: number;
    noise?: number;
    processing?: Partial<Processing>;
    volume?: number;
  }[];
  master?: Partial<MasterSound>;
  /** Applied to the first source and the mix while rendering. */
  steps?: Step[];
  /** Tones to measure in the last half second. */
  measure?: number[];
}

/** Renders a plan and measures it in the page, because whole buffers are slow to hand over. */
const render = (lab: Page, plan: Plan) =>
  lab.evaluate(async (p) => {
    const A = (globalThis as unknown as { alloyGraph: GraphApi }).alloyGraph;
    const rate = p.rate ?? 48_000;
    const context = new OfflineAudioContext(2, Math.round(p.seconds * rate), rate);
    await context.audioWorklet.addModule((globalThis as unknown as { worklet: string }).worklet);
    const master = { ...A.NEUTRAL_MASTER, ...p.master };
    const output = new A.OutputGraph(context, 1, master);
    const channels = p.sources.map((s) => {
      const buffer = new AudioBuffer({ numberOfChannels: 2, length: context.length, sampleRate: rate });
      let seed = 1;
      for (const side of [0, 1]) {
        const data = buffer.getChannelData(side);
        for (let i = 0; i < data.length; i++) {
          let x = 0;
          for (const [hz, l, r] of s.tones ?? [])
            x += (side ? r : l) * Math.sin((2 * Math.PI * hz * i) / rate);
          if (s.impulse && i === Math.round(rate / 4)) x += s.impulse;
          if (s.sweep) {
            const k = Math.log(1000) / p.seconds;
            x += s.sweep * Math.sin(((2 * Math.PI * 20) / k) * (Math.exp((k * i) / rate) - 1));
          }
          if (s.noise) {
            seed = (seed * 48_271) % 2_147_483_647;
            x += s.noise * ((2 * seed) / 2_147_483_647 - 1);
          }
          data[i] = x;
        }
      }
      const source = new AudioBufferSourceNode(context, { buffer });
      const settings = {
        volume: s.volume ?? 1,
        muted: false,
        duck: 1,
        processing: { ...A.NEUTRAL, ...s.processing },
      };
      const graph = new A.ChannelGraph(context, settings, 0.05);
      graph.play(source);
      graph.output.connect(output.input);
      source.start();
      return { graph, settings };
    });
    let level = 1;
    const resting: boolean[] = [];
    for (const { at, master: m, level: next, processing, settle, ...change } of p.steps ?? [])
      void context.suspend(at).then(() => {
        if (settle) for (const g of [output, ...channels.map((c) => c.graph)]) g.settle();
        const first = channels[0];
        if (first) {
          Object.assign(first.settings, change);
          Object.assign(first.settings.processing, processing);
          first.graph.set(first.settings, 0.05);
        }
        Object.assign(master, m);
        output.set((level = next ?? level), master);
        resting.push(first?.graph.resting ?? false);
        void context.resume();
      });
    const out = await context.startRendering();
    const data = [out.getChannelData(0), out.getChannelData(1)] as const;
    const amplitude = (x: Float32Array, hz: number) => {
      const from = x.length - rate / 2;
      let re = 0;
      let im = 0;
      let sum = 0;
      for (let i = from; i < x.length; i++) {
        const w = 1 - Math.cos((2 * Math.PI * (i - from)) / (rate / 2));
        re += (x[i] ?? 0) * w * Math.cos((2 * Math.PI * hz * i) / rate);
        im += (x[i] ?? 0) * w * Math.sin((2 * Math.PI * hz * i) / rate);
        sum += w;
      }
      return 20 * Math.log10((2 * Math.hypot(re, im)) / sum + 1e-9);
    };
    const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    let step = 0;
    for (let i = 1; i < data[0].length; i++)
      step = Math.max(step, Math.abs((data[0][i] ?? 0) - (data[0][i - 1] ?? 0)));
    return {
      peak: data.map(peak),
      resting,
      step,
      finite: data.every((x) => x.every(Number.isFinite)),
      levels: data.map((x) => (p.measure ?? []).map((hz) => amplitude(x, hz))),
      first: data[0].findIndex((v) => Math.abs(v) > 1e-4),
      at: Array.from({ length: Math.floor(p.seconds * 20) }, (_, i) =>
        peak(data[0].subarray((i * rate) / 20, ((i + 1) * rate) / 20)),
      ),
    };
  }, plan);

const FLAT: Tone = { bass: 0, treble: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0] };
const HZ = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
const band = (i: number, gain: number): Tone => ({ ...FLAT, bands: HZ.map((_, k) => (k === i ? gain : 0)) });
const CEILING = 10 ** (-0.3 / 20) + 1e-6;
const db = (x: number) => 20 * Math.log10(x);

test('flat is neutral: every tone comes out at its own level', async ({ lab }) => {
  const hz = [40, 100, 1000, 5000, 15_000];
  const { levels, first } = await render(lab, {
    seconds: 1,
    sources: [{ tones: hz.map((f) => [f, 0.1, 0.05]) }],
    measure: hz,
  });
  for (const v of levels[0] ?? []) expect(v).toBeCloseTo(-20, 1);
  for (const v of levels[1] ?? []) expect(v).toBeCloseTo(-26.02, 1);
  // The whole graph delays sound by the limiter's look-ahead and nothing else.
  expect(first / 48_000).toBeLessThan(0.002);
});

test('Chrome’s filters do what the drawn curve says, for each band, both shelves and combinations', async ({
  lab,
}) => {
  test.setTimeout(120_000);
  const probe = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 14_000];
  const curves: Tone[] = [
    ...HZ.map((_, i) => band(i, 9)),
    band(4, -12),
    { ...FLAT, bass: 8 },
    { ...FLAT, treble: 8 },
    { ...FLAT, bass: -12, treble: -12 },
    { bass: 5, treble: -4, bands: [3, 4, 3, 1, 0, -2, -3, -4] },
    { bass: 12, treble: 12, bands: HZ.map(() => 12) },
  ];
  for (const tone of curves)
    for (const rate of tone === curves[0] ? [44_100, 48_000] : [48_000]) {
      const [{ levels }, drawn] = await Promise.all([
        render(lab, {
          seconds: 1,
          rate,
          sources: [{ tones: probe.map((f) => [f, 0.01, 0.01]), processing: { tone } }],
          measure: probe,
        }),
        lab.evaluate(
          ([t, at, r]) => {
            const A = (globalThis as unknown as { alloyGraph: GraphApi }).alloyGraph;
            return at.map((hz) => A.responseDb(t, hz, r));
          },
          [tone, probe, rate] as const,
        ),
      ]);
      const heard = (levels[0] ?? []).map((v) => v + 40);
      // What is left between them is the headroom: the same for every tone, and never a boost.
      const headroom = (heard[5] ?? 0) - (drawn[5] ?? 0);
      expect(headroom).toBeLessThan(0.05);
      heard.forEach((v, i) =>
        expect(Math.abs(v - (drawn[i] ?? 0) - headroom), `${probe[i]} Hz`).toBeLessThan(0.15),
      );
      expect(Math.max(...heard)).toBeLessThan(0.1);
    }
});

test('two tabs with different sound do not touch each other, and the shared tone reaches both', async ({
  lab,
}) => {
  const sources: Plan['sources'] = [
    {
      tones: [
        [1000, 0.1, 0.1],
        [125, 0.1, 0.1],
      ],
      processing: { tone: band(4, -12) },
    },
    {
      tones: [
        [2000, 0.1, 0.1],
        [500, 0.1, 0.1],
      ],
      processing: { balance: -1 },
    },
  ];
  const measure = [1000, 125, 2000, 500];
  const { levels } = await render(lab, { seconds: 1, sources, measure });
  const [l = [], r = []] = levels;
  expect(l[0]).toBeCloseTo(-32, 0);
  expect(l[1]).toBeCloseTo(-20, 0);
  expect(l[2]).toBeCloseTo(-20, 0);
  expect(l[3]).toBeCloseTo(-20, 0);
  expect(r[2]).toBeLessThan(-90);
  expect(r[1]).toBeCloseTo(-20, 0);
  const shared = await render(lab, { seconds: 1, sources, measure, master: { tone: band(1, -12) } });
  expect((shared.levels[0]?.[1] ?? 0) - (l[1] ?? 0)).toBeCloseTo(-12, 0);
  expect((shared.levels[0]?.[2] ?? 0) - (l[2] ?? 0)).toBeCloseTo(0, 0);
});

test('nothing passes the ceiling, whatever is boosted, summed or switched meanwhile', async ({ lab }) => {
  test.setTimeout(120_000);
  const everything: Tone = { bass: 12, treble: 12, bands: HZ.map(() => 12) };
  const full: [number, number, number][] = [[60, 1, 1]];
  const plans: [string, Plan][] = [
    ['four coherent tabs', { seconds: 1, sources: Array.from({ length: 4 }, () => ({ tones: full })) }],
    [
      'two tabs with every band up, and the mix as well',
      {
        seconds: 1,
        sources: Array.from({ length: 2 }, () => ({ tones: full, processing: { tone: everything } })),
        master: { tone: everything },
      },
    ],
    [
      'an impulse through boosted bass',
      { seconds: 1, sources: [{ impulse: 1, processing: { tone: band(0, 12) } }] },
    ],
    [
      'a sweep through a boosted band',
      { seconds: 2, sources: [{ sweep: 1, processing: { tone: band(3, 12) } }] },
    ],
    [
      'noise, compressed, evened out and boosted',
      {
        seconds: 3,
        sources: [
          {
            noise: 1,
            processing: {
              tone: everything,
              normalize: true,
              compressor: { on: true, threshold: -40, ratio: 8 },
            },
          },
          { noise: 1 },
        ],
      },
    ],
    [
      'tone switched from cut to boost and back, fast',
      {
        seconds: 2,
        sources: [{ noise: 1 }, { noise: 1 }],
        steps: Array.from({ length: 30 }, (_, i) => ({
          at: 0.2 + i * 0.05,
          processing: { tone: i % 2 ? everything : band(2, -12) },
          master: { tone: i % 3 ? everything : FLAT },
          volume: (i % 5) / 4,
        })),
      },
    ],
  ];
  for (const [name, plan] of plans) {
    const { peak, finite } = await render(lab, plan);
    expect(finite, name).toBe(true);
    expect(Math.max(...peak), name).toBeLessThanOrEqual(CEILING);
    expect(Math.max(...peak), name).toBeGreaterThan(0.01);
  }
});

test('bypass gives the untouched sound, keeps the volume, and switches without a click', async ({ lab }) => {
  const processing: Partial<Processing> = {
    tone: band(4, -12),
    compressor: { on: true, threshold: -40, ratio: 6 },
    balance: 0.8,
    mono: true,
  };
  const sources: Plan['sources'] = [{ tones: [[1000, 0.2, 0.1]], processing, volume: 0.5 }];
  const on = await render(lab, { seconds: 3, sources, measure: [1000] });
  const off = await render(lab, {
    seconds: 3,
    sources: [{ ...sources[0], processing: { ...processing, bypass: true } }],
    measure: [1000],
  });
  expect(on.levels[0]?.[0]).toBeLessThan(-35);
  expect(off.levels.map(([v]) => v)).toEqual([expect.closeTo(-20, 1), expect.closeTo(-26.02, 1)]);
  const steps = Array.from({ length: 12 }, (_, i) => ({
    at: 0.2 + i * 0.12,
    processing: { bypass: i % 2 === 0 },
  }));
  const toggled = await render(lab, { seconds: 3, sources, steps, measure: [1000] });
  // Ended switched on again, with every setting intact.
  expect(toggled.levels[0]?.[0]).toBeCloseTo(on.levels[0]?.[0] ?? 0, 0);
  // A 1 kHz tone of this size moves 0.0131 per sample at most by itself.
  expect(toggled.step).toBeLessThan(0.02);
  expect(Math.max(...toggled.at)).toBeLessThan(0.11);
});

test('tone moved like a slider, mute and focus change without a jump', async ({ lab }) => {
  const own = 0.25 * 2 * Math.sin((Math.PI * 200) / 48_000);
  const steps: Step[] = [
    ...Array.from({ length: 25 }, (_, i) => ({
      at: 0.1 + i * 0.03,
      processing: { tone: band(2, 12 * Math.sin(i / 2)) },
    })),
    // After a pause, which is when a ramp without a start of its own would jump.
    { at: 0.95, processing: { tone: FLAT } },
    { at: 1, duck: 0.2 },
    { at: 1.2, muted: true },
    { at: 1.4, muted: false },
    { at: 1.6, duck: 1 },
  ];
  const { step, at } = await render(lab, { seconds: 2, sources: [{ tones: [[200, 0.25, 0.25]] }], steps });
  expect(step).toBeLessThan(own * 1.6);
  expect(at[23]).toBeCloseTo(0.05, 2);
  expect(at[27]).toBe(0);
  expect(at[31]).toBeCloseTo(0.05, 2);
  expect(at[38]).toBeGreaterThan(0.2);
});

test('compression after a boost, and evening out after compression, behave as one chain', async ({ lab }) => {
  const level = async (processing: Partial<Processing>, peak: number) => {
    const { levels } = await render(lab, {
      seconds: 6,
      sources: [{ tones: [[1000, peak, peak]], processing }],
      measure: [1000],
    });
    return levels[0]?.[0] ?? 0;
  };
  const compressor = { on: true, threshold: -30, ratio: 3 };
  expect(await level({ compressor }, 1)).toBeCloseTo(-20, 0);
  // The boost is held by its headroom, so the compressor sees the same level as before.
  expect(await level({ compressor, tone: band(4, 9) }, 1)).toBeCloseTo(-20, 0);
  expect(await level({ normalize: true }, 0.5)).toBeCloseTo(-23, 0);
  expect(await level({ normalize: true, compressor }, 1)).toBeCloseTo(-23, 0);
  expect(await level({ normalize: true }, 0.03)).toBeCloseTo(db(0.03), 0);
});

/** Curve on, flat, rest, curve on again, and once a rest that the user cuts short. */
const resting = (tone: Tone): Step[] => [
  { at: 0.3, processing: { tone } },
  { at: 0.6, processing: { tone: FLAT } },
  { at: 1.2, settle: true },
  { at: 1.26, settle: true },
  { at: 1.5, processing: { tone } },
  { at: 1.8, processing: { tone: FLAT } },
  { at: 2.4, settle: true },
  // The swap is half done.
  { at: 2.415, processing: { tone } },
  { at: 2.7, processing: { tone: FLAT } },
  { at: 3.3, settle: true },
  { at: 3.36, settle: true },
];

test('a flat equalizer rests, wakes and is interrupted without a click or a change of level', async ({
  lab,
}) => {
  const steps = resting(band(1, -9));
  for (const [hz, size] of [
    [63, 0.5],
    [125, 0.5],
    [1000, 0.2],
  ] as const) {
    const own = size * 2 * Math.sin((Math.PI * hz) / 48_000);
    const sources: Plan['sources'] = [{ tones: [[hz, size, size]] }];
    const r = await render(lab, { seconds: 4, sources, steps, measure: [hz] });
    expect(r.resting).toEqual([false, false, false, true, false, false, false, false, false, false, true]);
    expect(r.step, `${hz} Hz`).toBeLessThan(own * 1.1);
    expect(r.levels[0]?.[0]).toBeCloseTo(db(size), 2);
    // Moving a filter lets it swing a little. Resting must add nothing to that.
    const never = await render(lab, { seconds: 4, sources, steps: steps.filter((s) => !s.settle) });
    expect(Math.max(...r.peak)).toBeLessThan(Math.max(...never.peak) * 1.002);
  }
});

test('a rested equalizer that wakes does what one that never slept does', async ({ lab }) => {
  const tone: Tone = { bass: 6, treble: -6, bands: [3, -4, 2, 6, -9, 0, 4, 12] };
  const sources: Plan['sources'] = [{ tones: HZ.map((hz) => [hz, 0.05, 0.05]) }];
  const measure = HZ;
  const never = await render(lab, {
    seconds: 4,
    sources: [{ ...sources[0], processing: { tone } }],
    measure,
  });
  const woken = await render(lab, {
    seconds: 4,
    sources,
    measure,
    steps: [...resting(tone).slice(0, 4), { at: 1.5, processing: { tone } }],
  });
  expect(woken.resting.slice(-2)).toEqual([true, false]);
  woken.levels[0]?.forEach((v, i) => expect(v, `${HZ[i]} Hz`).toBeCloseTo(never.levels[0]?.[i] ?? 0, 1));
});

test('the ceiling holds while equalizers rest and wake, for a tab and for the mix', async ({ lab }) => {
  const loud = { bass: 12, treble: 12, bands: HZ.map(() => 12) };
  const steps = resting(loud).map((s) =>
    s.processing ? { ...s, master: { tone: s.processing.tone ?? FLAT } } : s,
  );
  const { peak, finite } = await render(lab, {
    seconds: 4,
    sources: [{ tones: [[125, 1, 1]] }, { noise: 1 }, { sweep: 1 }],
    steps,
  });
  expect(finite).toBe(true);
  for (const p of peak) {
    expect(p).toBeLessThanOrEqual(CEILING);
    expect(p).toBeGreaterThan(0.9);
  }
});
