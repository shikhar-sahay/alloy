import { expect, test } from 'vitest';
import {
  BANDS,
  EMPTY_LIBRARY,
  FLAT,
  freeName,
  headroomDb,
  isActiveSound,
  isProcessing,
  isProcessingPatch,
  logSpace,
  MAX_DB,
  MAX_PROFILES,
  NEUTRAL,
  parseLibrary,
  presetOf,
  PRESETS,
  SOUND_PRESETS,
  VOICE_BOOST,
  readProfileFile,
  responseDb,
  serializeLibrary,
  writeProfileFile,
  cleanName,
  type Tone,
} from '../../src/core/sound.ts';

const tone = (change: Partial<Tone>): Tone => ({ ...FLAT, ...change });
const band = (i: number, gain: number) => tone({ bands: BANDS.map((_, k) => (k === i ? gain : 0)) });

test('flat is exactly nothing', () => {
  for (const hz of logSpace(20, 20_000, 40)) expect(responseDb(FLAT, hz)).toBe(0);
  expect(headroomDb(FLAT)).toBe(0);
  expect(isActiveSound(NEUTRAL)).toBe(false);
});

test('each band moves its own region', () => {
  BANDS.forEach((hz, i) => {
    expect(responseDb(band(i, 9), hz)).toBeCloseTo(9, 1);
    expect(Math.abs(responseDb(band(i, 9), hz * 8 > 20_000 ? hz / 8 : hz * 8))).toBeLessThan(0.6);
    expect(responseDb(band(i, -9), hz)).toBeCloseTo(-9, 1);
  });
  expect(responseDb(tone({ bass: 6 }), 25)).toBeCloseTo(6, 0);
  expect(Math.abs(responseDb(tone({ bass: 6 }), 3000))).toBeLessThan(0.1);
  expect(responseDb(tone({ treble: 6 }), 18_000)).toBeCloseTo(6, 0);
  expect(Math.abs(responseDb(tone({ treble: 6 }), 300))).toBeLessThan(0.1);
});

test('headroom keeps every curve at or below the level that came in', () => {
  const curves = [
    ...PRESETS.map((p) => p.tone),
    band(0, MAX_DB),
    tone({ bass: MAX_DB, treble: MAX_DB, bands: BANDS.map(() => MAX_DB) }),
    tone({ bass: -MAX_DB, treble: 7 }),
    band(3, -8),
  ];
  for (const c of curves)
    for (const rate of [44_100, 48_000, 96_000]) {
      const headroom = headroomDb(c, rate);
      for (const hz of logSpace(20, 20_000, 500))
        expect(responseDb(c, hz, rate) + headroom).toBeLessThan(0.05);
    }
  expect(headroomDb(band(3, -8))).toBeCloseTo(0, 5);
});

test('the presets differ by an amount that can be heard, and only Flat is neutral', () => {
  const at = logSpace(50, 12_000, 60);
  for (const a of PRESETS)
    for (const b of PRESETS)
      if (a !== b)
        expect(
          Math.max(...at.map((hz) => Math.abs(responseDb(a.tone, hz) - responseDb(b.tone, hz)))),
          `${a.name} and ${b.name}`,
        ).toBeGreaterThan(2);
});

test('settings outside their range are not settings', () => {
  expect(isProcessing(NEUTRAL)).toBe(true);
  for (const bad of [
    { ...NEUTRAL, balance: 1.1 },
    { ...NEUTRAL, tone: { ...FLAT, bass: 13 } },
    { ...NEUTRAL, tone: { ...FLAT, bands: [0] } },
    { ...NEUTRAL, tone: { ...FLAT, bands: BANDS.map(() => Number.NaN) } },
    { ...NEUTRAL, compressor: { on: true, threshold: 0, ratio: 3 } },
    { ...NEUTRAL, compressor: { on: true, threshold: -20, ratio: 1000 } },
    { ...NEUTRAL, extra: 1 },
  ])
    expect(isProcessing(bad)).toBe(false);
  expect(isProcessingPatch({ mono: true })).toBe(true);
  expect(isProcessingPatch({ gain: 4 })).toBe(false);
});

const mine = { id: 'a1', name: 'Evening', tone: band(2, 4) };

test('a library survives a round trip, and loses only its damaged entries', () => {
  const site = { origin: 'https://a.test', volume: 0.5, processing: { ...NEUTRAL, mono: true } };
  const library = { profiles: [mine], sites: [site] };
  expect(parseLibrary(JSON.parse(JSON.stringify(serializeLibrary(library))))).toEqual(library);
  const damaged = {
    version: 1,
    profiles: [
      null,
      { ...mine, id: 'x', name: 'evening' },
      { ...mine, tone: { ...FLAT, bass: 99 } },
      { ...mine, id: 'flat', name: 'Other' },
      { ...mine, id: 'w', name: 'Warm' },
      { ...mine, id: 'z', name: ' padded ' },
      { ...mine, id: 'b', name: 'Kept' },
    ],
    sites: [site, site, { ...site, origin: 5 }, { ...site, origin: 'https://b.test', volume: 7 }],
  };
  expect(parseLibrary(damaged)).toEqual({
    profiles: [
      { ...mine, id: 'x', name: 'evening' },
      { ...mine, id: 'b', name: 'Kept' },
    ],
    sites: [site],
  });
  for (const raw of [undefined, null, 'x', [], { version: 9, profiles: [mine] }, { version: 1, profiles: 3 }])
    expect(parseLibrary(raw)).toEqual(EMPTY_LIBRARY);
});

test('profile files round trip, and refuse what is not a profile', () => {
  expect(readProfileFile(writeProfileFile([mine]))).toEqual({
    profiles: [{ name: mine.name, tone: mine.tone }],
    rejected: 0,
  });
  const file = (profiles: unknown, extra = {}) =>
    JSON.stringify({ kind: 'alloy-sound-profiles', version: 1, profiles, ...extra });
  const good = { name: 'Good', tone: FLAT };
  expect(
    readProfileFile(
      file([
        good,
        { ...good, tone: { ...FLAT, treble: 40 } },
        { ...good, name: '' },
        { ...good, name: 'x'.repeat(41) },
        { ...good, script: 'alert(1)' },
        { name: 'No tone' },
      ]),
    ),
  ).toEqual({ profiles: [good], rejected: 5 });
  expect(readProfileFile(file(Array(80).fill(good)))?.profiles).toHaveLength(MAX_PROFILES);
  for (const bad of ['', 'nope', '[]', '{}', file(5), file([], { more: 1 }), file([]).replace('1', '2')])
    expect(readProfileFile(bad)).toBeNull();
  expect(readProfileFile(' '.repeat(70_000) + file([good]))).toBeNull();
});

test('names are cleaned, and duplicates get a number', () => {
  expect(cleanName('  Late \n night\u0000 ')).toBe('Late night');
  expect(cleanName('\u200b ')).toBeNull();
  expect(cleanName('x'.repeat(41))).toBeNull();
  expect(freeName('Warm', ['warm', 'Warm (2)'])).toBe('Warm (3)');
  expect(freeName('x'.repeat(40), ['x'.repeat(40)])).toHaveLength(40);
});

test('presets are recognised by what they do, and leave balance and mono alone', () => {
  expect(presetOf(NEUTRAL)?.id).toBe('default');
  for (const p of SOUND_PRESETS) {
    const set = { ...NEUTRAL, ...p.sound, mono: true, balance: 0.3 };
    expect(isProcessing(set)).toBe(true);
    if (p.id !== 'default') expect(presetOf(set)?.id).toBe(p.id);
    expect(p.sound).not.toHaveProperty('mono');
  }
  expect(presetOf({ ...NEUTRAL, ...VOICE_BOOST.sound, lift: 3 })).toBeUndefined();
  expect(presetOf({ ...NEUTRAL, bypass: true })).toBeUndefined();
});

test('sites kept by an earlier version keep their sound', () => {
  const before: Partial<typeof NEUTRAL> = { ...NEUTRAL, mono: true };
  delete before.lift;
  const kept = parseLibrary({
    version: 1,
    profiles: [],
    sites: [{ origin: 'https://a.test', volume: 0.5, processing: before }],
  });
  expect(kept.sites).toEqual([
    { origin: 'https://a.test', volume: 0.5, processing: { ...NEUTRAL, mono: true } },
  ]);
});
