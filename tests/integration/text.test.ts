import { beforeEach, expect, test, vi } from 'vitest';
import type { AlloyState, ElementState } from '../../src/core/model.ts';
import { DEFAULT_CAPTION_STYLE, parseVtt, type TrackInfo } from '../../src/core/timedtext.ts';
import { element } from '../support.ts';
import { createChrome } from './fake-chrome.ts';

let fake: ReturnType<typeof createChrome>;
let asked: { action: string }[];
let player: ElementState;
/** What the page answers to a request for text. */
let answer: (request: { action: string }) => unknown;

const CUES = [
  { start: 1, end: 2, text: 'Hello <b>there</b>', settings: '' },
  { start: 3, end: 4, text: 'Bye', settings: 'align:start' },
];
const track: TrackInfo = {
  trackId: 't1',
  kind: 'captions',
  language: 'en',
  label: 'English',
  showing: false,
  state: 'ready',
  cues: 2,
  origin: 'page',
};
const set = { trackId: 't1', revision: '2-abc', cues: CUES, dropped: 0 };
const report = () => ({
  observedAt: performance.timeOrigin + performance.now(),
  title: 'Film: "one"',
  artist: null,
  artwork: null,
  elements: [player],
  tracks: { previous: false, next: false },
});
const target = { tabId: 1, documentId: 'D1-0', mediaId: 'm1' };
const exported = { target, trackId: 't1', revision: '2-abc', format: 'vtt', offset: 0 };

beforeEach(async () => {
  fake = createChrome();
  vi.stubGlobal('chrome', fake.chrome);
  fake.grant(['https://*/*', 'http://*/*']);
  asked = [];
  player = element({ kind: 'video', textTracks: [track] });
  answer = ({ action }) => ({
    ok: true,
    changed: true,
    report: report(),
    text: action === 'open' ? set : null,
  });
  fake.answer((_, args) => {
    if (args.length === 0) return report();
    const request = args[1] as { action: string };
    asked.push(request);
    return answer(request);
  });
  fake.addTab(1);
  fake.setReport(1, [report()]);
  fake.endWorker();
  vi.resetModules();
  await import('../../src/background/index.ts');
  await fake.send('state.refresh');
});

test('text goes to the view that asked, and is kept nowhere', async () => {
  expect(await fake.send('text.open', { target, trackId: 't1' })).toMatchObject({ ok: true, value: set });
  await fake.send('text.export', exported);
  await fake.send('text.show', { target, trackId: 't1', offset: 1, hidesSite: true });
  expect(JSON.stringify([fake.session.data, fake.local.data])).not.toMatch(/Hello|Bye/);
});

test('what the page sends is checked before anyone sees it', async () => {
  for (const text of [
    { ...set, cues: [{ ...CUES[0], end: 0 }] },
    { ...set, html: '<b>' },
    { ...set, cues: 'x' },
    'x',
  ]) {
    answer = () => ({ ok: true, changed: true, report: report(), text });
    expect(await fake.send('text.open', { target, trackId: 't1' })).toMatchObject({ code: 'text-format' });
  }
  // An answer about another track than the one asked for.
  answer = () => ({ ok: true, changed: true, report: report(), text: { ...set, trackId: 't2' } });
  expect(await fake.send('text.open', { target, trackId: 't1' })).toMatchObject({ code: 'track-gone' });
  answer = () => null;
  expect(await fake.send('text.open', { target, trackId: 't1' })).toMatchObject({ code: 'stale-target' });
});

test.each(['track-gone', 'track-failed', 'track-loading', 'track-empty', 'stale-target'])(
  'the page’s reason %s reaches the view',
  async (code) => {
    answer = () => ({ ok: false, code, changed: true, report: report(), text: null });
    expect(await fake.send('text.open', { target, trackId: 't1' })).toMatchObject({ ok: false, code });
  },
);

test('an export holds the track’s text, names what is known, and shifts it once', async () => {
  const reply = await fake.send('text.export', { ...exported, offset: 0.5 });
  const { name, text } = reply.value as { name: string; text: string };
  expect(name).toBe('Film one.en.vtt');
  expect(text).toContain('Film: "one"\nEnglish, en, captions\nTimes shifted by 0.5 s');
  const parsed = parseVtt(text);
  expect(parsed.ok && parsed.cues.map((c) => [c.start, c.end])).toEqual([
    [1.5, 2.5],
    [3.5, 4.5],
  ]);
  const srt = (await fake.send('text.export', { ...exported, format: 'srt' })).value as { text: string };
  expect(srt.text).toBe(
    '1\r\n00:00:01,000 --> 00:00:02,000\r\nHello <b>there</b>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nBye\r\n',
  );
  expect(await fake.send('text.export', { ...exported, offset: -100 })).toMatchObject({ code: 'text-empty' });
});

test('nothing is exported that changed, is protected, or comes from Incognito', async () => {
  expect(await fake.send('text.export', { ...exported, revision: '2-old' })).toMatchObject({
    code: 'track-gone',
  });
  for (const [textBlock, code] of [
    ['protected', 'text-protected'],
    ['site-disabled', 'text-disabled'],
  ] as const) {
    player = { ...player, textBlock };
    expect(await fake.send('text.export', exported)).toMatchObject({ code });
  }
  player = { ...player, textBlock: null };
  fake.tab(1).incognito = true;
  expect(await fake.send('text.export', exported)).toMatchObject({ code: 'text-incognito' });
  // Reading along is still fine there.
  expect(await fake.send('text.open', { target, trackId: 't1' })).toMatchObject({ ok: true });
  fake.tab(1).incognito = false;
  player = { ...player, mediaId: 'm2' };
  expect(await fake.send('text.export', exported)).toMatchObject({ code: 'stale-target' });
});

test('captions are shown with the user’s look, and those on screen follow a change of it', async () => {
  await fake.send('text.show', { target, trackId: 't1', offset: 0.3, hidesSite: false });
  const layer = { trackId: 't1', offset: 0.3, style: DEFAULT_CAPTION_STYLE, hidesSite: false };
  expect(asked.at(-1)).toEqual({ action: 'show', layer });
  player = { ...player, layer };
  await fake.send('text.open', { target, trackId: 't1' });
  const captions = { ...DEFAULT_CAPTION_STYLE, size: 1.4 };
  await fake.send('settings.update', { captions });
  expect(asked.at(-1)).toEqual({ action: 'style', style: captions });
  await fake.send('settings.reset');
  expect(asked.at(-1)).toEqual({ action: 'style', style: DEFAULT_CAPTION_STYLE });
  expect((fake.session.data.state as AlloyState).tabs[0]?.frames[0]?.elements[0]?.layer).toEqual(layer);
});

test('malformed and foreign requests never reach the page', async () => {
  for (const [type, params] of [
    ['text.open', { target }],
    ['text.open', { target, trackId: 'x'.repeat(21) }],
    ['text.show', { target, trackId: 't1', offset: Infinity, hidesSite: true }],
    ['text.show', { target, trackId: 't1', offset: 4000, hidesSite: true }],
    ['text.export', { ...exported, format: 'html' }],
    ['text.import', { target, name: 'x', cues: [{ start: 2, end: 1, text: 'x', settings: '' }] }],
    ['settings.update', { captions: { ...DEFAULT_CAPTION_STYLE, color: 'url(x)' } }],
  ] as const)
    expect(await fake.send(type, params), type).toMatchObject({ code: 'invalid-message' });
  for (const type of ['text.open', 'text.export', 'download.retry'])
    expect(await fake.send(type, {}, 'offscreen.html'), type).toMatchObject({ code: 'not-allowed' });
  expect(asked).toEqual([]);
});
