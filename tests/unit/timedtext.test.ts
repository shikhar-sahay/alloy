import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { textExportCapability, trackCapability } from '../../src/core/capabilities.ts';
import {
  cuesAt,
  formatStamp,
  indexCues,
  isCues,
  isTrackInfo,
  languageTag,
  parseSrt,
  parseText,
  parseVtt,
  plainText,
  revisionOf,
  runsOf,
  searchCues,
  serializeSrt,
  serializeTranscript,
  serializeVtt,
  shiftCues,
  srtLosses,
  TEXT_LIMITS,
  toCues,
  type Cue,
  type Parsed,
  type TrackInfo,
} from '../../src/core/timedtext.ts';
import { element } from '../support.ts';

const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, '../fixtures/captions', name), 'utf8');
const cues = (parsed: Parsed): Cue[] => {
  if (!parsed.ok) throw new Error(parsed.code);
  return parsed.cues;
};
const cue = (start: number, end: number, text = 'Text', settings = ''): Cue => ({
  start,
  end,
  text,
  settings,
});
const ABOUT = { title: 'Harbour film', track: 'English, en, captions', offset: 0 };
/** What a cue means, whatever format it is in. */
const meaning = (list: readonly Cue[]) => list.map((c) => [c.start, c.end, plainText(c.text)]);

const ENGLISH = [
  [0.5, 1.5, 'The harbour wakes up.'],
  [1.5, 2.5, 'Mara: Two boats are leaving,\none of them early.'],
  [2, 3.2, '[A bell rings]'],
  [3.2, 4, 'Fish & chips <later>'],
  [4.25, 5.75, 'The harbour is quiet again.'],
];

describe('reading WebVTT', () => {
  test('times, text, speakers, entities and settings come out as written', () => {
    const list = cues(parseVtt(fixture('en.vtt')));
    expect(meaning(list)).toEqual(ENGLISH);
    expect(list[0]?.settings).toBe('line:10% align:start');
  });

  test('a bad entry costs only itself', () => {
    const parsed = parseVtt(fixture('broken.vtt'));
    expect(parsed).toMatchObject({ ok: true, dropped: 4 });
    expect(meaning(cues(parsed))).toEqual([[1, 2, 'The only good one']]);
  });

  test('other files are refused, and an empty one is not called broken', () => {
    expect(parseVtt(fixture('wrong.vtt'))).toEqual({ ok: false, code: 'text-format' });
    expect(parseVtt('WEBVTTX\n\n00:00.000 --> 00:01.000\nx')).toEqual({ ok: false, code: 'text-format' });
    expect(parseVtt(fixture('empty.vtt'))).toEqual({ ok: false, code: 'text-empty' });
    expect(parseVtt('WEBVTT\n' + ' '.repeat(TEXT_LIMITS.file))).toEqual({ ok: false, code: 'text-too-long' });
  });

  test('a byte mark, Windows line ends, long hours and a cue under the header are read', () => {
    const list = cues(
      parseVtt('\ufeffWEBVTT\r\n00:01.000 --> 00:02.000\r\nA\r\n\r\n100:00:00.000 --> 100:00:01.500\r\nB'),
    );
    expect(meaning(list)).toEqual([
      [1, 2, 'A'],
      [360_000, 360_001.5, 'B'],
    ]);
  });
});

describe('reading SubRip', () => {
  test('the ways files in circulation write it', () => {
    const parsed = parseSrt(
      [
        '1',
        '00:00:01,000 --> 00:00:02,500 X1:10 X2:20',
        '{\\an8}<font color="red">Red</font> & <I>slanted</I> <br>',
        '',
        '2',
        '0:0:3.5 --> 0:0:4',
        'Dots and few digits',
        '  ',
        '00:00:05,000 --> 00:00:06,000',
        'No number',
      ].join('\r\n'),
    );
    expect(meaning(cues(parsed))).toEqual([
      [1, 2.5, 'Red & slanted <br>'],
      [3.5, 4, 'Dots and few digits'],
      [5, 6, 'No number'],
    ]);
    expect(cues(parsed)[0]?.text).toBe('Red &amp; <i>slanted</i> &lt;br&gt;');
  });

  test('prose and web pages are not subtitles', () => {
    for (const text of ['', 'Hello.\n\nHow are you?', '<html><script>alert(1)</script></html>'])
      expect(parseText(text)).toMatchObject({ ok: false, code: 'text-format' });
    expect(parseSrt('1\nlater --> soon\nx')).toEqual({ ok: false, code: 'text-empty' });
  });
});

describe('writing', () => {
  const list = cues(parseVtt(fixture('en.vtt')));

  test('WebVTT comes back with the same meaning, markup and settings', () => {
    const file = serializeVtt(list, ABOUT);
    expect(file.startsWith('WEBVTT\n\nNOTE\n')).toBe(true);
    expect(file).toContain(
      '00:00:00.500 --> 00:00:01.500 line:10% align:start\nThe <b>harbour</b> wakes up.\n',
    );
    expect(cues(parseVtt(file))).toEqual(list);
  });

  test('SubRip comes back with the same meaning, and says what it loses', () => {
    const file = serializeSrt(list);
    expect(file.split('\r\n\r\n')[0]).toBe(
      '1\r\n00:00:00,500 --> 00:00:01,500\r\nThe <b>harbour</b> wakes up.',
    );
    expect(file).toContain('Fish & chips ‹later>');
    const back = cues(parseSrt(file));
    expect(meaning(back)).toEqual(ENGLISH.map(([a, b, t]) => [a, b, String(t).replace('<', '‹')]));
    expect(srtLosses(list)).toEqual(['position', 'angle brackets']);
    expect(srtLosses(back)).toEqual([]);
    // From there on nothing changes any more.
    expect(serializeSrt(cues(parseVtt(serializeVtt(back, ABOUT))))).toBe(file);
  });

  test('other scripts survive both formats', () => {
    for (const name of ['hi.vtt', 'de.vtt']) {
      const source = cues(parseVtt(fixture(name)));
      expect(meaning(cues(parseSrt(serializeSrt(source))))).toEqual(meaning(source));
    }
  });

  test('text from a page cannot break out of its entry', () => {
    const { cues: hostile } = toCues([
      {
        start: 0,
        end: 1,
        text: 'One\n\n00:05.000 --> 00:06.000\nInjected',
        settings: 'line:1 onload=x --> 9',
      },
    ]);
    const file = serializeVtt(hostile, { ...ABOUT, title: 'A\n\n00:00.000 --> 99:00.000\nB' });
    expect(cues(parseVtt(file))).toHaveLength(1);
    expect(hostile[0]?.settings).toBe('line:1');
    expect(cues(parseSrt(serializeSrt(hostile)))).toHaveLength(1);
  });

  test('the transcript is a time and the words', () => {
    expect(serializeTranscript(list, ABOUT).split('\n').slice(0, 6)).toEqual([
      'Harbour film',
      'English, en, captions',
      '',
      '[00:00:00] The harbour wakes up.',
      '[00:00:01] Mara: Two boats are leaving,',
      '           one of them early.',
    ]);
  });

  test('times carry over instead of showing sixty', () => {
    expect(formatStamp(59.9996)).toBe('00:01:00.000');
    expect(formatStamp(3723.4, true)).toBe('01:02:03,400');
  });
});

describe('markup', () => {
  test('is read as text, never as HTML', () => {
    expect(plainText('<img src=x onerror=alert(1)>Hi <b.loud>there</b> &lt;b&gt;')).toBe('Hi there <b>');
    expect(plainText('<ruby>漢<rt>kan</rt></ruby>字 <00:01.000>now <v.first Mara &amp; Jo>Hello')).toBe(
      '漢字 now Mara & Jo: Hello',
    );
    expect(plainText('1 < 2 and </b></b>on')).toBe('1 < 2 and on');
    expect(runsOf('a<b>b<i>c</i></b>d').map((r) => [r.text, r.b, r.i])).toEqual([
      ['a', false, false],
      ['b', true, false],
      ['c', true, true],
      ['d', false, false],
    ]);
  });
});

describe('the shift', () => {
  const list = [cue(1, 3), cue(2, 4), cue(5, 6)];

  test('moves every time once, and zero is the original', () => {
    expect(shiftCues(list, 0)).toEqual(list);
    expect(shiftCues(list, 0.1).map((c) => c.start)).toEqual([1.1, 2.1, 5.1]);
    // Overlaps stay overlaps. What ends before the beginning goes, what reaches over it starts there.
    expect(shiftCues(list, -3.5).map((c) => [c.start, c.end])).toEqual([
      [0, 0.5],
      [1.5, 2.5],
    ]);
  });

  test('every cue of a moment is found, also a long one behind many short ones', () => {
    expect(cuesAt(list, 2.5)).toEqual([0, 1]);
    expect(cuesAt(list, 3)).toEqual([1]);
    expect(cuesAt(list, 4.5)).toEqual([]);
    expect(cuesAt([cue(0, 100), ...Array.from({ length: 50 }, (_, i) => cue(i + 1, i + 1.5))], 40.2)).toEqual(
      [0, 40],
    );
  });
});

describe('limits and page data', () => {
  test('cues with impossible times are left out, and the rest is put in order', () => {
    const { cues: kept, dropped } = toCues([
      cue(5, 6, 'late'),
      cue(1, 2, 'early'),
      cue(2, 2),
      cue(-1, 2),
      cue(Number.NaN, 2),
      cue(1, Infinity),
      cue(1, 2, '<b></b>'),
      cue(1, 2, 'x'.repeat(TEXT_LIMITS.cue + 1)),
    ]);
    expect(kept.map((c) => c.text)).toEqual(['early', 'late']);
    expect(dropped).toBe(6);
    expect(toCues(Array.from({ length: TEXT_LIMITS.cues + 3 }, () => cue(0, 1))).dropped).toBe(3);
  });

  test('a forged set is refused', () => {
    expect(isCues([cue(0, 1)])).toBe(true);
    expect(isCues([{ ...cue(0, 1), html: '<b>' }])).toBe(false);
    expect(isCues([cue(1, 0)])).toBe(false);
    expect(isCues(Array.from({ length: 1100 }, () => cue(0, 1, 'x'.repeat(4000))))).toBe(false);
  });

  test('a language is a language tag or not known', () => {
    expect(languageTag('pt-BR')).toBe('pt-BR');
    for (const tag of ['', 'English (US)', '<b>', 'x'.repeat(40)]) expect(languageTag(tag)).toBeNull();
  });

  test('the revision follows the content', () => {
    expect(revisionOf([cue(0, 1)])).toBe(revisionOf([cue(0, 1)]));
    expect(revisionOf([cue(0, 1)])).not.toBe(revisionOf([cue(0, 1.1)]));
    expect(revisionOf([cue(0, 1)])).not.toBe(revisionOf([cue(0, 1, 'Other')]));
  });

  test('each reason a track or its export is not there has its own words', () => {
    const track: TrackInfo = {
      trackId: 't1',
      kind: 'subtitles',
      language: null,
      label: null,
      showing: false,
      state: 'unread',
      cues: null,
      origin: 'page',
    };
    expect(isTrackInfo(track)).toBe(true);
    expect(trackCapability(track).status).toBe('supported');
    expect(trackCapability({ ...track, state: 'failed' }).reason).toMatch(/could not load/);
    expect(trackCapability({ ...track, state: 'ready', cues: 0 }).reason).toMatch(/empty/);
    expect(trackCapability({ ...track, kind: 'metadata' }).status).toBe('unsupported');
    expect(textExportCapability(element(), false).status).toBe('supported');
    expect(textExportCapability(element(), true).reason).toMatch(/Incognito/);
    expect(textExportCapability(element({ textBlock: 'protected' }), false).reason).toMatch(/protected/);
    expect(textExportCapability(element({ textBlock: 'site-disabled' }), false).reason).toMatch(/turned off/);
  });
});

describe('search', () => {
  const texts = [
    'Die STRASSE ist ruhig',
    'Im Café Zoë, das',
    'Café bleibt zu 😀 heute',
    'कि किताब',
    'the end of',
    'the line',
  ];
  const index = indexCues(texts);
  const found = (query: string) =>
    searchCues(index, query).map((m) =>
      m.cue === m.lastCue
        ? (texts[m.cue] ?? '').slice(m.from, m.to)
        : [(texts[m.cue] ?? '').slice(m.from), (texts[m.lastCue] ?? '').slice(0, m.to)],
    );

  test('case, accents and composed letters do not matter, and the original is marked', () => {
    expect(found('straße')).toEqual(['STRASSE']);
    expect(found('cafe')).toEqual(['Café', 'Café']);
    expect(found('CAFÉ')).toEqual(['Café', 'Café']);
    expect(found('zoe')).toEqual(['Zoë']);
  });

  test('vowel signs of other scripts do matter', () => {
    expect(found('कि')).toEqual(['कि', 'कि']);
    expect(found('की')).toEqual([]);
  });

  test('places after an emoji are right, and a phrase may run over two segments', () => {
    expect(found('heute')).toEqual(['heute']);
    expect(found('end of the line')).toEqual([['end of', 'the line']]);
  });

  test('nothing, blanks and pattern characters find nothing by accident', () => {
    for (const query of ['', '   ', '.*', '(', 'missing']) expect(found(query)).toEqual([]);
  });
});
