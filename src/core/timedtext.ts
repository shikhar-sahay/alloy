// Timed text: one cue model, and what goes in and out of it. Pure, so the page agent, the worker, the views
// and the tests share it. Cue text is markup from a page or a file. It is only ever read as text, never as HTML.
import {
  bool,
  finite,
  int,
  list,
  nullable,
  object,
  oneOf,
  range,
  text,
  type Check,
  type Checked,
} from './validate.ts';

export const TEXT_LIMITS = {
  tracks: 32,
  cues: 20_000,
  /** Characters in one cue, and in all of them together. */
  cue: 4000,
  total: 4_000_000,
  file: 5 * 1024 * 1024,
} as const;
/** Nobody shifts captions by more than an hour, and a limit keeps a typing mistake harmless. */
export const MAX_OFFSET = 3600;

export const TRACK_KINDS = ['subtitles', 'captions', 'descriptions', 'chapters', 'metadata'] as const;
export const TRACK_STATES = ['unread', 'loading', 'ready', 'failed'] as const;
/** Why the text of a player may be read but not saved. */
export const TEXT_BLOCKS = ['protected', 'site-disabled'] as const;

export const isTrackInfo = object({
  trackId: text(20),
  kind: oneOf(TRACK_KINDS),
  /** As the page declares it. Null when it says nothing, or nothing that is a language. */
  language: nullable(text(35)),
  label: nullable(text(120)),
  /** Whether the site shows it now. */
  showing: bool,
  state: oneOf(TRACK_STATES),
  /** Null until the browser lets anyone see the cues, which it does not while a track is off. */
  cues: nullable(int),
  /** 'file' for one the user opened. Those exist in Alloy only. */
  origin: oneOf(['page', 'file']),
});
export type TrackInfo = Checked<typeof isTrackInfo>;

const isTime = range(0, 1e7);
export interface Cue {
  start: number;
  end: number;
  /** WebVTT cue markup. */
  text: string;
  /** WebVTT cue settings, such as "line:10% align:start". Empty for none. */
  settings: string;
}
const hasCueShape = object({ start: isTime, end: isTime, text: text(TEXT_LIMITS.cue), settings: text(200) });
export const isCue: Check<Cue> = (v): v is Cue => hasCueShape(v) && v.end > v.start && v.text !== '';
const someCues = list(isCue, TEXT_LIMITS.cues);
export const isCues: Check<Cue[]> = (v): v is Cue[] =>
  someCues(v) && v.reduce((sum, c) => sum + c.text.length, 0) <= TEXT_LIMITS.total;

/** What the page agent answers when a track is opened. */
export const isCueSet = object({
  trackId: text(20),
  /** Changes with the content, so two reads can be compared. */
  revision: text(40),
  cues: isCues,
  /** Entries that had no usable time or text, or went over a limit. */
  dropped: int,
});
export type CueSet = Checked<typeof isCueSet>;

export const CAPTION_STYLE = {
  size: { min: 0.5, max: 3 },
  colors: ['white', 'yellow', 'black'],
  backgrounds: ['solid', 'dim', 'none'],
  places: ['bottom', 'top'],
} as const;
export const isCaptionStyle = object({
  size: range(CAPTION_STYLE.size.min, CAPTION_STYLE.size.max),
  color: oneOf(CAPTION_STYLE.colors),
  background: oneOf(CAPTION_STYLE.backgrounds),
  place: oneOf(CAPTION_STYLE.places),
});
export type CaptionStyle = Checked<typeof isCaptionStyle>;
export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  size: 1,
  color: 'white',
  background: 'dim',
  place: 'bottom',
};

export const isOffset = range(-MAX_OFFSET, MAX_OFFSET);
/** Alloy's own captions on a video. */
export const isLayer = object({
  trackId: text(20),
  /** Seconds added to every time. The whole shift, never a step on top of the last one. */
  offset: isOffset,
  style: isCaptionStyle,
  /** Alloy keeps the site's own captions hidden meanwhile. */
  hidesSite: bool,
});
export type Layer = Checked<typeof isLayer>;

const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i;
export const languageTag = (value: string): string | null => {
  const tag = value.trim();
  return tag.length <= 35 && LANGUAGE.test(tag) ? tag : null;
};

/** The position after shifting. What would fall before the beginning starts at it. */
export const shifted = (time: number, offset: number) => Math.max(0, time + offset);

/** Cues with every time moved once. Those that end before the beginning are left out. */
export const shiftCues = (cues: readonly Cue[], offset: number): Cue[] =>
  cues.flatMap((c) =>
    c.end + offset > 0 ? [{ ...c, start: tidy(shifted(c.start, offset)), end: tidy(c.end + offset) }] : [],
  );
/** Timed text has milliseconds. This only takes the noise of adding fractions away. */
const tidy = (time: number) => Math.round(time * 1000) / 1000;

/** The cues to show at a moment, in order. Overlapping ones are all there. */
export function cuesAt(cues: readonly Cue[], time: number): number[] {
  const found: number[] = [];
  // Sorted by start, so everything after this index starts later.
  let last = firstAfter(cues, time) - 1;
  // A long cue may have started far back. Look at a bounded number, which no real file comes near.
  for (const stop = Math.max(0, last - 200); last >= stop; last--) {
    const cue = cues[last];
    if (cue && cue.end > time) found.unshift(last);
  }
  return found;
}

/** The first index whose cue starts after the moment. */
export function firstAfter(cues: readonly Cue[], time: number): number {
  let low = 0;
  let high = cues.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((cues[middle]?.start ?? Infinity) <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

// Markup

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: '\u00a0',
  lrm: '\u200e',
  rlm: '\u200f',
  quot: '"',
};
const decode = (value: string) =>
  value.replace(/&(amp|lt|gt|nbsp|lrm|rlm|quot);/g, (_, name: string) => ENTITIES[name] ?? '');
const encode = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface Run {
  text: string;
  b: boolean;
  i: boolean;
  u: boolean;
}
// Only a letter, a digit or a slash after it makes an angle bracket the start of a tag.
const TOKEN = /<(\/?)([a-z0-9][a-z0-9:.]*)([^>]*)>|[^<]+|</gi;

/** Reads cue markup as pieces of plain text with their emphasis. Other tags disappear, a speaker's name stays. */
export function runsOf(markup: string): Run[] {
  const open = { b: 0, i: 0, u: 0 };
  const runs: Run[] = [];
  let quiet = 0;
  const push = (value: string) => {
    if (value === '') return;
    const [b, i, u] = [open.b > 0, open.i > 0, open.u > 0];
    const last = runs.at(-1);
    if (last && last.b === b && last.i === i && last.u === u) last.text += value;
    else runs.push({ text: value, b, i, u });
  };
  for (const [whole, slash, name = '', rest = ''] of markup.matchAll(TOKEN)) {
    if (!whole.startsWith('<') || whole === '<') {
      if (quiet === 0) push(decode(whole));
      continue;
    }
    const tag = name.split('.')[0]?.toLowerCase() ?? '';
    const step = slash ? -1 : 1;
    if (tag === 'b' || tag === 'i' || tag === 'u') open[tag] = Math.max(0, open[tag] + step);
    // The reading aid above a word would run into the word itself.
    if (tag === 'rt') quiet = Math.max(0, quiet + step);
    const speaker = decode(rest).trim();
    if (tag === 'v' && !slash && speaker) push(`${speaker}: `);
  }
  return runs;
}

/** The words alone, as the transcript shows them and as search sees them. */
export const plainText = (markup: string): string =>
  runsOf(markup)
    .map((r) => r.text)
    .join('')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();

/** Writes runs back with the three tags both formats know. */
function markupOf(runs: readonly Run[], escape: (value: string) => string): string {
  return runs
    .map(({ text: value, b, i, u }) => {
      const tags = [b && 'b', i && 'i', u && 'u'].filter((t) => t !== false);
      return (
        tags.map((t) => `<${t}>`).join('') +
        escape(value) +
        tags
          .reverse()
          .map((t) => `</${t}>`)
          .join('')
      );
    })
    .join('');
}

// Reading files

export type ParseProblem = 'text-format' | 'text-empty' | 'text-too-long';
export type Parsed = { ok: true; cues: Cue[]; dropped: number } | { ok: false; code: ParseProblem };
export const TEXT_FORMATS = ['vtt', 'srt'] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];

const VTT_TIME = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;
/** Files in circulation use a full stop, one digit for the hour, or fewer than three for the fraction. */
const SRT_TIME = /^(\d{1,3}):([0-5]?\d):([0-5]?\d)(?:[,.](\d{1,3}))?$/;

function seconds(match: RegExpExecArray | null): number {
  if (!match) return Number.NaN;
  const [, h = '0', m = '0', s = '0', f = '0'] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(f.padEnd(3, '0')) / 1000;
}

const SETTING =
  /^(vertical:(rl|lr)|line:-?\d{1,4}(\.\d{1,6})?%?(,(start|center|end))?|position:\d{1,3}(\.\d{1,6})?%(,(line-left|center|line-right))?|size:\d{1,3}(\.\d{1,6})?%|align:(start|center|end|left|right))$/;
/** Keeps the settings WebVTT defines and drops the rest. */
export const cleanSettings = (value: string) =>
  [...new Set(value.trim().split(/\s+/))]
    .filter((s) => SETTING.test(s))
    .join(' ')
    .slice(0, 200);

/** Cue text can neither hold an empty line nor an arrow, because both have a meaning in the file around it. */
export const cleanCueText = (value: string) =>
  value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- Files and pages may carry any character.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/\n\s*\n/g, '\n')
    .replace(/-->/g, '--&gt;')
    .trim();

interface RawCue {
  start: number;
  end: number;
  text: string;
  settings?: string;
}

/** Checks every entry on its own, so one bad one does not cost the others. Order is by start, then as given. */
export function toCues(raw: Iterable<RawCue>): { cues: Cue[]; dropped: number } {
  const cues: Cue[] = [];
  let dropped = 0;
  let total = 0;
  for (const { start, end, text: markup, settings = '' } of raw) {
    const cue = { start, end, text: cleanCueText(markup), settings: cleanSettings(settings) };
    total += cue.text.length;
    if (
      isCue(cue) &&
      plainText(cue.text) !== '' &&
      cues.length < TEXT_LIMITS.cues &&
      total <= TEXT_LIMITS.total
    )
      cues.push(cue);
    else dropped++;
  }
  return { cues: cues.sort((a, b) => a.start - b.start), dropped };
}

const blocksOf = (source: string) =>
  source
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .replaceAll('\0', '\ufffd')
    .split(/\n(?:[ \t]*\n)+/);

function finish(raw: RawCue[], broken: number): Parsed {
  const { cues, dropped } = toCues(raw);
  return cues.length > 0 ? { ok: true, cues, dropped: dropped + broken } : { ok: false, code: 'text-empty' };
}

export function parseVtt(source: string): Parsed {
  if (source.length > TEXT_LIMITS.file) return { ok: false, code: 'text-too-long' };
  const [head = '', ...blocks] = blocksOf(source);
  if (!/^WEBVTT(?:[ \t\n]|$)/.test(head)) return { ok: false, code: 'text-format' };
  const raw: RawCue[] = [];
  let broken = 0;
  // Some files put the first cue right under the header line.
  const first = head.split('\n').slice(1).join('\n');
  for (const block of [...(first.includes('-->') ? [first] : []), ...blocks]) {
    const lines = block.split('\n');
    while (lines[0]?.trim() === '') lines.shift();
    if (/^(NOTE|STYLE|REGION)(\s|$)/.test(lines[0] ?? '')) continue;
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0 || at > 1) {
      if (block.trim() !== '') broken++;
      continue;
    }
    const [from = '', to = ''] = (lines[at] ?? '').split('-->');
    const [until = '', ...settings] = to.trim().split(/\s+/);
    raw.push({
      start: seconds(VTT_TIME.exec(from.trim())),
      end: seconds(VTT_TIME.exec(until)),
      text: lines.slice(at + 1).join('\n'),
      settings: settings.join(' '),
    });
  }
  return finish(raw, broken);
}

/** SubRip has no standard. This reads what players agree on. */
export function parseSrt(source: string): Parsed {
  if (source.length > TEXT_LIMITS.file) return { ok: false, code: 'text-too-long' };
  const raw: RawCue[] = [];
  let broken = 0;
  for (const block of blocksOf(source)) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    while (lines[0]?.trim() === '') lines.shift();
    if (lines.length === 0) continue;
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0 || at > 1) {
      broken++;
      continue;
    }
    const [from = '', to = ''] = (lines[at] ?? '').split('-->');
    raw.push({
      start: seconds(SRT_TIME.exec(from.trim())),
      end: seconds(SRT_TIME.exec(to.trim().split(/\s+/)[0] ?? '')),
      text: srtMarkup(lines.slice(at + 1).join('\n')),
    });
  }
  // Text without a single time is some other kind of file.
  if (raw.length === 0) return { ok: false, code: 'text-format' };
  return finish(raw, broken);
}

/** Keeps bold, italic and underline. Fonts, colors and positions have no counterpart and go. */
const srtMarkup = (value: string) =>
  value
    .replace(/\{\\[^}]*\}/g, '')
    .split(/(<\/?[biu]>|<\/?font[^>]*>)/i)
    .map((part) =>
      /^<\/?[biu]>$/i.test(part) ? part.toLowerCase() : /^<\/?font/i.test(part) ? '' : encode(part),
    )
    .join('');

export function parseText(source: string): Parsed & { format?: TextFormat } {
  const vtt = parseVtt(source);
  if (vtt.ok || vtt.code !== 'text-format') return { ...vtt, format: 'vtt' };
  return { ...parseSrt(source), format: 'srt' };
}

// Writing files

export function formatStamp(time: number, comma = false): string {
  const ms = Math.round(time * 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const [h, m, s] = [Math.floor(ms / 3_600_000), Math.floor(ms / 60_000) % 60, Math.floor(ms / 1000) % 60];
  return `${two(h)}:${two(m)}:${two(s)}${comma ? ',' : '.'}${String(ms % 1000).padStart(3, '0')}`;
}

/** 'txt' is the transcript for reading. */
export const EXPORT_FORMATS = ['vtt', 'srt', 'txt'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const isExport = object({ name: text(400), text: text(3 * TEXT_LIMITS.total) });

export interface TextAbout {
  title: string;
  /** The track in words, with its language if that is known. */
  track: string;
  offset: number;
}
/** A line that says something about the file may not end the block it stands in. */
const oneLine = (value: string) => value.replace(/\s+/g, ' ').replace(/-->/g, '->').trim();

export function serializeVtt(cues: readonly Cue[], about: TextAbout): string {
  const note = [
    'NOTE',
    'Written by Alloy from the cues the browser read. Not a copy of the original file.',
    oneLine(about.title),
    oneLine(about.track),
    ...(about.offset !== 0 ? [`Times shifted by ${about.offset} s`] : []),
  ].filter((l) => l !== '');
  const body = cues.map(
    (c) =>
      `${formatStamp(c.start)} --> ${formatStamp(c.end)}${c.settings && ` ${c.settings}`}\n${cleanCueText(c.text)}`,
  );
  return `${['WEBVTT', note.join('\n'), ...body].join('\n\n')}\n`;
}

const LIKE_A_TAG = /<(?=\/?[a-z])/gi;

/** What SubRip can hold: times, text, line breaks, bold, italic and underline. */
export function serializeSrt(cues: readonly Cue[]): string {
  const body = cues.map((c, i) => {
    // SubRip has no way to write a tag that is only text, so an angle bracket becomes a similar sign.
    const value = markupOf(runsOf(c.text), (t) => t.replace(LIKE_A_TAG, '‹'))
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '')
      .join('\r\n');
    return `${i + 1}\r\n${formatStamp(c.start, true)} --> ${formatStamp(c.end, true)}\r\n${value}\r\n`;
  });
  return body.join('\r\n');
}

/** The transcript as people read it: a time, then the words. */
export function serializeTranscript(cues: readonly Cue[], about: TextAbout): string {
  const head = [oneLine(about.title), oneLine(about.track)];
  if (about.offset !== 0) head.push(`Times shifted by ${about.offset} s`);
  const body = cues.map(
    (c) => `[${formatStamp(c.start).slice(0, 8)}] ${plainText(c.text).replace(/\n/g, '\n           ')}`,
  );
  return `${[...head.filter((l) => l !== ''), '', ...body].join('\n')}\n`;
}

export const exportText = (cues: readonly Cue[], format: ExportFormat, about: TextAbout): string =>
  format === 'vtt'
    ? serializeVtt(cues, about)
    : format === 'srt'
      ? serializeSrt(cues)
      : serializeTranscript(cues, about);

/** What a conversion to SubRip loses in these cues, so that it can be said before saving. */
export function srtLosses(cues: readonly Cue[]): string[] {
  const losses: string[] = [];
  if (cues.some((c) => c.settings !== '')) losses.push('position');
  if (cues.some((c) => /<(c|lang|ruby|rt|\d)/i.test(c.text))) losses.push('styling');
  if (cues.some((c) => plainText(c.text).search(LIKE_A_TAG) >= 0)) losses.push('angle brackets');
  return losses;
}

/** A short number that changes with the content. It tells versions apart and proves nothing. */
export function revisionOf(cues: readonly Cue[]): string {
  let hash = 0x811c9dc5;
  for (const c of cues)
    for (const part of [`${c.start}|${c.end}|`, c.text, c.settings])
      for (let i = 0; i < part.length; i++) hash = Math.imul(hash ^ part.charCodeAt(i), 0x01000193);
  return `${cues.length}-${(hash >>> 0).toString(36)}`;
}

// Search

export interface Match {
  /** First and last cue it touches, with the place in the plain text of each. */
  cue: number;
  from: number;
  lastCue: number;
  to: number;
}
export const MAX_MATCHES = 5000;

export interface SearchIndex {
  folded: string;
  cueAt: Int32Array;
  placeAt: Int32Array;
  /** How long the original character is that a folded one stands for. */
  sizeAt: Uint8Array;
}

/**
 * Makes different ways to write the same letters equal: case, composed or not, and accents on Latin, Greek and
 * Cyrillic letters. Marks of other scripts, such as Devanagari vowels, carry meaning and stay.
 */
const fold = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .toLowerCase();

/** Built once for a set of cues. Cues are joined by a space, so a phrase is found across two of them. */
export function indexCues(texts: readonly string[]): SearchIndex {
  const parts: string[] = [];
  const cueAt: number[] = [];
  const placeAt: number[] = [];
  const sizeAt: number[] = [];
  texts.forEach((value, cue) => {
    let place = 0;
    for (const char of value) {
      const f = /\s/.test(char) ? ' ' : fold(char);
      parts.push(f);
      for (let i = 0; i < f.length; i++) {
        cueAt.push(cue);
        placeAt.push(place);
        sizeAt.push(char.length);
      }
      place += char.length;
    }
    parts.push(' ');
    cueAt.push(cue);
    placeAt.push(place);
    sizeAt.push(0);
  });
  return {
    folded: parts.join(''),
    cueAt: Int32Array.from(cueAt),
    placeAt: Int32Array.from(placeAt),
    sizeAt: Uint8Array.from(sizeAt),
  };
}

export function searchCues(index: SearchIndex, query: string): Match[] {
  const wanted = Array.from(query.trim().replace(/\s+/g, ' '))
    .map((c) => (c === ' ' ? ' ' : fold(c)))
    .join('');
  const matches: Match[] = [];
  if (wanted === '') return matches;
  for (
    let at = index.folded.indexOf(wanted);
    at >= 0 && matches.length < MAX_MATCHES;
    at = index.folded.indexOf(wanted, at + wanted.length)
  ) {
    const last = at + wanted.length - 1;
    matches.push({
      cue: index.cueAt[at] ?? 0,
      from: index.placeAt[at] ?? 0,
      lastCue: index.cueAt[last] ?? 0,
      to: (index.placeAt[last] ?? 0) + (index.sizeAt[last] ?? 0),
    });
  }
  return matches;
}

/** Any finite number of seconds the user can choose as a shift, in the steps the interface offers. */
export const roundOffset = (value: number) =>
  finite(value) ? Math.min(MAX_OFFSET, Math.max(-MAX_OFFSET, Math.round(value * 1000) / 1000)) : 0;
