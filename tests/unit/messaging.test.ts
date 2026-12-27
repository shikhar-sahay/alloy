import { afterEach, describe, expect, test, vi } from 'vitest';
import { AlloyError } from '../../src/core/errors.ts';
import {
  call,
  identify,
  offscreenContract,
  serve,
  workerContract,
  type Handlers,
} from '../../src/core/messaging.ts';

const ID = 'abcdefgh';
const page = (path: string) => ({ id: ID, url: `chrome-extension://${ID}${path}` });
const fromPage = { id: ID, url: 'https://example.com/', tab: { id: 1 } } as chrome.runtime.MessageSender;

afterEach(() => vi.unstubAllGlobals());

describe('identify', () => {
  test.each([
    ['/popup.html', 'ui'],
    ['/sidepanel.html', 'ui'],
    ['/floating.html', 'ui'],
    ['/offscreen.html', 'offscreen'],
    ['/background.js', 'worker'],
    ['/other.html', null],
  ])('%s is %s', (path, expected) => {
    expect(identify(page(path), ID)).toBe(expected);
  });

  test('a content script is never mistaken for an extension page', () => {
    expect(identify(fromPage, ID)).toBe('content');
    expect(identify({ ...fromPage, url: `https://evil.test/chrome-extension://${ID}/popup.html` }, ID)).toBe(
      'content',
    );
  });

  test('other extensions and senders without a URL are unknown', () => {
    expect(identify({ ...page('/popup.html'), id: 'other' }, ID)).toBeNull();
    expect(identify({ id: ID, url: 'chrome-extension://other/popup.html' }, ID)).toBeNull();
    expect(identify({ id: ID }, ID)).toBeNull();
  });
});

describe('contracts', () => {
  test('page content may only report, and say which corner the speed control was dragged to', () => {
    const open = Object.entries({ ...workerContract, ...offscreenContract }).filter(([, r]) =>
      (r.from as readonly string[]).includes('content'),
    );
    expect(open.map(([name]) => name)).toEqual(['agent.report', 'agent.corner']);
  });

  test.each([
    [{ tabId: 1, volume: 0.5 }, true],
    [{ tabId: 1, volume: 6 }, true],
    [{ tabId: 1, volume: 6.01 }, false],
    [{ tabId: 1, volume: Number.NaN }, false],
    [{ tabId: '1', volume: 0.5 }, false],
    [{ tabId: 1 }, false],
    [{ tabId: 1, volume: 0.5, extra: true }, false],
    [null, false],
  ])('tab.volume accepts %j: %s', (params, ok) => {
    expect(workerContract['tab.volume'].params(params)).toBe(ok);
  });

  test('media commands name a known action and an exact target', () => {
    const target = { tabId: 1, documentId: 'D', mediaId: 'm1' };
    const { params } = workerContract['media.command'];
    expect(params({ target, action: 'play', value: null })).toBe(true);
    expect(params({ target, action: 'constructor', value: null })).toBe(false);
    expect(params({ target: { tabId: 1 }, action: 'play', value: null })).toBe(false);
  });
});

type Listener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  respond: (r: unknown) => void,
) => boolean;

function listen(handlers: Partial<Handlers<'worker'>>): Listener {
  let listener: Listener | undefined;
  vi.stubGlobal('chrome', {
    runtime: { id: ID, onMessage: { addListener: (l: Listener) => (listener = l) } },
  });
  serve('worker', handlers as Handlers<'worker'>);
  if (!listener) throw new Error('No listener');
  return listener;
}

const ask = (
  listener: Listener,
  message: unknown,
  sender: chrome.runtime.MessageSender = page('/popup.html'),
) =>
  new Promise((resolve) => {
    if (!listener(message, sender, resolve)) setTimeout(() => resolve('silent'));
  });

describe('serve', () => {
  test('runs the handler and returns its value', async () => {
    const start = vi.fn(() => Promise.resolve('done'));
    const listener = listen({ 'capture.start': start });
    expect(await ask(listener, { to: 'worker', type: 'capture.start', params: { tabId: 3 } })).toEqual({
      ok: true,
      value: 'done',
    });
    expect(start).toHaveBeenCalledWith({ tabId: 3 }, expect.anything());
  });

  test('ignores messages for other contexts', async () => {
    expect(await ask(listen({}), { to: 'offscreen', type: 'audio.list', params: {} })).toBe('silent');
    expect(await ask(listen({}), 'hello')).toBe('silent');
  });

  test.each([
    ['unknown request', { type: 'nope', params: {} }, 'invalid-message'],
    ['inherited name', { type: 'toString', params: {} }, 'invalid-message'],
    ['bad payload', { type: 'capture.start', params: { tabId: 'x' } }, 'invalid-message'],
  ])('rejects %s', async (_, message, code) => {
    const start = vi.fn();
    expect(await ask(listen({ 'capture.start': start }), { to: 'worker', ...message })).toMatchObject({
      ok: false,
      code,
    });
    expect(start).not.toHaveBeenCalled();
  });

  test('rejects a privileged request from a web page', async () => {
    const start = vi.fn();
    const reply = await ask(
      listen({ 'capture.start': start }),
      { to: 'worker', type: 'capture.start', params: { tabId: 1 } },
      fromPage,
    );
    expect(reply).toMatchObject({ ok: false, code: 'not-allowed' });
    expect(start).not.toHaveBeenCalled();
  });

  test('carries structured errors and wraps unexpected ones', async () => {
    const message = { to: 'worker', type: 'capture.start', params: { tabId: 1 } };
    const known = listen({ 'capture.start': () => Promise.reject(new AlloyError('activation-required')) });
    expect(await ask(known, message)).toMatchObject({ ok: false, code: 'activation-required' });
    const surprise = listen({
      'capture.start': () => {
        throw new TypeError('boom');
      },
    });
    expect(await ask(surprise, message)).toMatchObject({ ok: false, code: 'internal', detail: 'boom' });
  });
});

describe('call', () => {
  const reply = (sendMessage: () => Promise<unknown>) =>
    vi.stubGlobal('chrome', { runtime: { sendMessage } });

  test('unwraps a value and rethrows a structured error', async () => {
    reply(() => Promise.resolve({ ok: true, value: 7 }));
    expect(await call('offscreen', 'audio.list', {})).toBe(7);
    reply(() => Promise.resolve({ ok: false, code: 'not-captured', detail: '' }));
    await expect(call('offscreen', 'audio.list', {})).rejects.toMatchObject({ code: 'not-captured' });
  });

  test('a missing or malformed reply is an error, not a success', async () => {
    for (const bad of [undefined, {}, { ok: 'yes' }, { ok: false, code: 'made-up', detail: '' }]) {
      reply(() => Promise.resolve(bad));
      await expect(call('offscreen', 'audio.list', {})).rejects.toMatchObject({ code: 'internal' });
    }
  });

  test('gives up after the timeout', async () => {
    reply(() => new Promise(() => undefined));
    await expect(call('offscreen', 'audio.list', {}, 10)).rejects.toMatchObject({ code: 'timeout' });
  });
});
