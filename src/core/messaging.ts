// One protocol for every context. A contract names each request, who may send it, and what it carries.
import { AlloyError, ERROR_CODES, toAlloyError, type ErrorCode } from './errors.ts';
import { isFrameReport, isMediaTarget, LIMITS, MEDIA_ACTIONS } from './model.ts';
import { isLook, isRepeatRange, PROFILE_PARTS } from './playback.ts';
import { FORMATS, PARTS } from './downloads.ts';
import { isSettingsPatch } from './settings.ts';
import {
  FADES,
  isLevel,
  isMasterSound,
  isProcessing,
  isProcessingPatch,
  isSharedProfile,
  isTone,
  MAX_PROFILES,
} from './sound.ts';
import { CORNERS } from './speed.ts';
import { EXPORT_FORMATS, isCues, isOffset } from './timedtext.ts';
import {
  bool,
  finite,
  int,
  isRecord,
  list,
  nullable,
  object,
  oneOf,
  parseUrl,
  range,
  text,
  type Check,
  type Checked,
} from './validate.ts';

export type Context = 'ui' | 'worker' | 'offscreen' | 'content';

interface Request<P> {
  from: readonly Context[];
  params: Check<P>;
}
const request = <P>(from: readonly Context[], params: Check<P>): Request<P> => ({ from, params });

const UI = ['ui'] as const;
const tab = object({ tabId: int });
export const volume = range(0, 1);

export const workerContract = {
  'state.refresh': request(UI, object({})),
  'capture.start': request(UI, tab),
  'capture.stop': request(UI, tab),
  /** Up to 1 a volume, above it a boost. */
  'tab.volume': request(UI, object({ tabId: int, volume: isLevel })),
  /** Changes only what it names. */
  'tab.sound': request(UI, object({ tabId: int, change: isProcessingPatch })),
  /** Puts one managed tab in front of the others, or null for none. */
  'focus.set': request(UI, object({ tabId: nullable(int) })),
  /** A new profile without an id, or a change to an existing one. Answers with its id. */
  'profile.save': request(UI, object({ id: nullable(text(40)), name: text(200), tone: isTone })),
  'profile.delete': request(UI, object({ id: text(40) })),
  'profile.import': request(UI, object({ profiles: list(isSharedProfile, MAX_PROFILES) })),
  /** Keeps a managed tab's volume and sound for its site. */
  'site.save': request(UI, tab),
  'site.forget': request(UI, object({ origin: text(300) })),
  'tab.mute': request(UI, object({ tabId: int, muted: bool })),
  'tab.focus': request(UI, tab),
  'media.command': request(
    UI,
    object({ target: isMediaTarget, action: oneOf(MEDIA_ACTIONS), value: nullable(finite) }),
  ),
  /** The marks of a repeated part, or null to clear them. */
  'media.range': request(UI, object({ target: isMediaTarget, range: nullable(isRepeatRange) })),
  'media.look': request(UI, object({ target: isMediaTarget, look: isLook })),
  /** Goes to the tab that holds this player, and brings the player into view. */
  'media.source': request(UI, object({ target: isMediaTarget })),
  /** Keeps the player's present speed or picture for its site. */
  'playback.keep': request(UI, object({ target: isMediaTarget, part: oneOf(PROFILE_PARTS) })),
  /** Forgets one part for a site, or all of it. */
  'playback.forget': request(UI, object({ origin: text(300), part: nullable(oneOf(PROFILE_PARTS)) })),
  'bookmark.preview': request(UI, object({ target: isMediaTarget })),
  'bookmark.add': request(UI, object({ target: isMediaTarget, address: text(1000) })),
  'bookmark.select': request(UI, object({ operation: text(40), target: isMediaTarget })),
  'bookmark.open': request(UI, object({ id: text(40) })),
  'bookmark.delete': request(UI, object({ id: nullable(text(40)) })),
  /** Opens the small window with controls for one tab, or points it at another tab. */
  'floating.open': request(UI, tab),
  /** Reads the cues of one track. The answer goes to the view that asked and is kept nowhere else. */
  'text.open': request(UI, object({ target: isMediaTarget, trackId: text(20) })),
  /** Gives a player the cues of a file the user opened, for as long as it holds this media. */
  'text.import': request(UI, object({ target: isMediaTarget, name: text(300), cues: isCues })),
  /** Alloy's own captions on a video. The offset is the whole shift, so sending it twice changes nothing. */
  'text.show': request(
    UI,
    object({ target: isMediaTarget, trackId: text(20), offset: isOffset, hidesSite: bool }),
  ),
  'text.hide': request(UI, object({ target: isMediaTarget })),
  'text.export': request(
    UI,
    object({
      target: isMediaTarget,
      trackId: text(20),
      revision: text(40),
      format: oneOf(EXPORT_FORMATS),
      offset: isOffset,
    }),
  ),
  // The view names every player or tab it means, so nothing outside what the user saw is touched.
  'group.playback': request(
    UI,
    object({ action: oneOf(['play', 'pause']), targets: list(isMediaTarget, LIMITS.group) }),
  ),
  'group.mute': request(UI, object({ tabIds: list(int, LIMITS.group), muted: bool })),
  'download.start': request(
    UI,
    object({
      target: isMediaTarget,
      fileId: text(20),
      name: nullable(text(LIMITS.text)),
      part: oneOf(PARTS),
    }),
  ),
  /** Size and frame rate of one file. The size takes a request to the site, so only when someone asks. */
  'download.facts': request(UI, object({ target: isMediaTarget, fileId: text(20) })),
  /** A small still of a player for a list. Goes to the view that asked and is kept nowhere. */
  'media.picture': request(UI, object({ target: isMediaTarget })),
  /** Asks for a file again that did not arrive. Only while its player still holds it. */
  'download.retry': request(UI, object({ key: text(64) })),
  'download.refresh': request(UI, object({})),
  'download.cancel': request(UI, object({ key: text(64) })),
  'download.show': request(UI, object({ key: text(64) })),
  /** Finished records, by name, or all of them. Never a file, and never Chrome's own list. */
  'download.clear': request(UI, object({ keys: nullable(list(text(64), 200)) })),
  'settings.update': request(UI, isSettingsPatch),
  'settings.reset': request(UI, object({})),
  'agent.report': request(['content'], isFrameReport),
  /** The user dragged the speed control of a page to another corner. */
  'agent.corner': request(['content'], object({ corner: oneOf(CORNERS) })),
  'audio.ended': request(['offscreen'], tab),
  /** All of a file is on disk, or why it is not. */
  'file.arrived': request(['offscreen'], object({ key: text(64), code: nullable(oneOf(ERROR_CODES)) })),
};

/** What the audio page knows about one managed tab. It reports the same back after a worker restart. */
const channel = {
  tabId: int,
  origin: text(300),
  volume: isLevel,
  muted: bool,
  duck: volume,
  processing: isProcessing,
};
export const isChannelInfo = object(channel);
export type ChannelInfo = Checked<typeof isChannelInfo>;
const isMix = object({ level: volume, sound: isMasterSound, fade: oneOf(FADES) });
export type Mix = Checked<typeof isMix>;

export const offscreenContract = {
  'audio.prepare': request(['worker'], isMix),
  'audio.attach': request(['worker'], object({ ...channel, streamId: text(500) })),
  'audio.detach': request(['worker'], tab),
  'audio.volume': request(['worker'], object({ tabId: int, volume: isLevel })),
  'audio.mute': request(['worker'], object({ tabId: int, muted: bool })),
  'audio.sound': request(['worker'], object({ tabId: int, processing: isProcessing })),
  'audio.duck': request(['worker'], object({ tabId: int, level: volume })),
  'audio.master': request(['worker'], isMix),
  'audio.list': request(['worker'], object({})),
  /** One document may now send one file. */
  'file.expect': request(['worker'], object({ key: text(64), tabId: int, documentId: text(100) })),
  'file.progress': request(['worker'], object({ key: text(64) })),
  'file.publish': request(['worker'], object({ key: text(64), format: oneOf(FORMATS), part: oneOf(PARTS) })),
  /** Every file but these can go. */
  'file.keep': request(['worker'], object({ keys: list(text(64), 200) })),
};

type Contract = Record<string, Request<never>>;
type Contracts = { worker: typeof workerContract; offscreen: typeof offscreenContract };
export type Target = keyof Contracts;
export type RequestType<T extends Target> = keyof Contracts[T] & string;
export type Params<T extends Target, K extends RequestType<T>> =
  Contracts[T][K] extends Request<infer P> ? P : never;

type Reply = { ok: true; value: unknown } | { ok: false; code: ErrorCode; detail: string };

function parseReply(reply: unknown): Reply {
  if (isRecord(reply)) {
    if (reply.ok === true) return { ok: true, value: reply.value };
    if (reply.ok === false && typeof reply.detail === 'string' && oneOf(ERROR_CODES)(reply.code)) {
      return { ok: false, code: reply.code, detail: reply.detail };
    }
  }
  return { ok: false, code: 'internal', detail: 'No valid reply' };
}

/** Chrome pairs each reply with its request, so no correlation id is needed. */
export async function call<T extends Target, K extends RequestType<T>>(
  to: T,
  type: K,
  params: Params<T, K>,
  timeoutMs = 8000,
): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new AlloyError('timeout', `${type} took longer than ${timeoutMs} ms`)),
      timeoutMs,
    );
  });
  try {
    const reply = parseReply(await Promise.race([chrome.runtime.sendMessage({ to, type, params }), timeout]));
    if (reply.ok) return reply.value;
    throw new AlloyError(reply.code, reply.detail);
  } catch (error) {
    throw toAlloyError(error);
  } finally {
    clearTimeout(timer);
  }
}

const PAGES: Record<string, Context> = {
  '/popup.html': 'ui',
  '/sidepanel.html': 'ui',
  '/floating.html': 'ui',
  '/offscreen.html': 'offscreen',
  '/background.js': 'worker',
};

/**
 * Content scripts carry the extension's id too, so the id alone proves nothing. Chrome fills in the
 * sender URL, and only the extension's own pages can have one of the paths above.
 */
export function identify(sender: chrome.runtime.MessageSender, extensionId: string): Context | null {
  if (sender.id !== extensionId || !sender.url) return null;
  const url = parseUrl(sender.url);
  if (!url) return null;
  if (url.protocol === 'chrome-extension:')
    return url.host === extensionId ? (PAGES[url.pathname] ?? null) : null;
  return sender.tab ? 'content' : null;
}

export type Handlers<T extends Target> = {
  [K in RequestType<T>]: (params: Params<T, K>, sender: chrome.runtime.MessageSender) => unknown;
};

export function serve<T extends Target>(target: T, handlers: Handlers<T>): void {
  const contract = (target === 'worker' ? workerContract : offscreenContract) as unknown as Contract;
  const table = handlers as Record<string, (params: never, sender: chrome.runtime.MessageSender) => unknown>;

  chrome.runtime.onMessage.addListener((message: unknown, sender, respond: (reply: Reply) => void) => {
    // Every context hears every message. Stay silent unless this one is addressed here.
    if (!isRecord(message) || message.to !== target) return false;
    const fail = (error: unknown) => {
      const { code, message: detail } = toAlloyError(error);
      respond({ ok: false, code, detail: detail.slice(0, 2000) });
    };
    const type =
      typeof message.type === 'string' && Object.hasOwn(contract, message.type) ? message.type : null;
    const spec = type === null ? undefined : contract[type];
    const handler = type === null ? undefined : table[type];
    if (!spec || !handler) {
      fail(new AlloyError('invalid-message', 'Unknown request'));
      return false;
    }
    const from = identify(sender, chrome.runtime.id);
    if (!from || !spec.from.includes(from)) {
      fail(new AlloyError('not-allowed', `${type ?? ''} is not accepted from ${from ?? 'this sender'}`));
      return false;
    }
    if (!spec.params(message.params)) {
      fail(new AlloyError('invalid-message', `Malformed ${type ?? ''}`));
      return false;
    }
    const params = message.params;
    void (async () => {
      try {
        respond({ ok: true, value: (await handler(params, sender)) ?? null });
      } catch (error) {
        fail(error);
      }
    })();
    return true;
  });
}
