// A small stand-in for the Chrome APIs the worker uses, faithful to what M1 observed in the real browser.
// It checks Alloy's own logic. It proves nothing about Chrome: tests/browser does that.
import { isRecord } from '../../src/core/validate.ts';
import { isChannelInfo, type ChannelInfo } from '../../src/core/messaging.ts';
import { mimeOf, type Format } from '../../src/core/downloads.ts';
import { vi } from 'vitest';

interface FakeTab {
  id: number;
  windowId: number;
  url: string;
  title: string;
  audible: boolean;
  mutedInfo: chrome.tabs.MutedInfo;
  /** The user invoked Alloy here, which reveals the address and allows capture until the tab leaves the site. */
  invoked: boolean;
  incognito: boolean;
}

class Event<A extends unknown[]> {
  private readonly listeners: ((...args: A) => unknown)[] = [];
  addListener = (l: (...args: A) => unknown) => void this.listeners.push(l);
  emit = (...args: A) => this.listeners.map((l) => l(...args));
  clear = () => void this.listeners.splice(0);
}

function area(initial: Record<string, unknown> = {}) {
  const data = structuredClone(initial);
  return {
    data,
    get: (key: string) => Promise.resolve(key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: (values: Record<string, unknown>) => {
      Object.assign(data, structuredClone(values));
      return Promise.resolve();
    },
    remove: (key: string) => {
      Reflect.deleteProperty(data, key);
      return Promise.resolve();
    },
  };
}

/** Chrome's stand-in below plays the audio page too. */
type OffscreenParams = ChannelInfo & {
  streamId?: string;
  level?: number;
  key: string;
  keys: string[];
  format: Format;
  part: string;
};

export const ID = 'alloytest';

/** Chrome's own record of a download, with the fields the worker reads. */
export interface FakeItem {
  id: number;
  url: string;
  finalUrl: string;
  filename: string;
  mime: string;
  state: 'in_progress' | 'interrupted' | 'complete';
  error?: string;
  paused: boolean;
  danger: string;
  canResume: boolean;
  bytesReceived: number;
  totalBytes: number;
  startTime: string;
  endTime?: string;
  byExtensionId?: string;
  exists: boolean;
}

export function createChrome() {
  const tabs = new Map<number, FakeTab>();
  const session = area();
  const local = area();
  /** Streams held by the audio page, or null when there is no such page. */
  let audio: Map<number, ChannelInfo> | null = null;
  /** Files the hidden page holds, and what the last one it handed out is. */
  const shelf = new Set<string>();
  let published: Format = 'mp4';
  /** The last master level, tone and fade the worker asked for. */
  let mix: unknown = null;
  const faults = {
    attach: null as string | null,
    hang: false,
    /** Requests that wait for a promise before the audio page sees them. */
    hold: {} as Record<string, Promise<void> | undefined>,
    /** How many more requests of a type fail before one works again. */
    refuse: {} as Record<string, number | undefined>,
  };
  /** Pages of the extension that are open in windows of their own. */
  const pages: { documentUrl: string; tabId: number; windowId: number }[] = [];
  const badges = new Map<number, string>();
  const log: string[] = [];
  let origins: string[] = [];
  let reports = new Map<number, unknown[]>();
  /** Lets a test answer the commands a page agent would. */
  let agent: (tabId: number, args: unknown[]) => unknown = () => null;
  let mayDownload = false;
  const items: FakeItem[] = [];
  const downloadFaults = {
    refuseNames: /[^ -~]/,
    hold: null as Promise<void> | null,
    next: {} as Partial<FakeItem>,
  };

  const events = {
    onMessage: new Event<[unknown, unknown, (r: unknown) => void]>(),
    onUpdated: new Event<[number, Record<string, unknown>, unknown]>(),
    onRemoved: new Event<[number]>(),
    onStatusChanged: new Event<[{ status: string; tabId: number }]>(),
    onCommand: new Event<[string, unknown]>(),
    onAdded: new Event<[]>(),
    onPermissionRemoved: new Event<[]>(),
    onDownloadChanged: new Event<[{ id: number }]>(),
  };

  const covered = (t: FakeTab) =>
    origins.some(
      (o) => o.startsWith('http://*') || o.startsWith('https://*') || t.url.startsWith(o.replace('*', '')),
    );
  const visible = (t: FakeTab) => (t.invoked && !t.url.startsWith('chrome:')) || covered(t);
  const view = (t: FakeTab) => ({
    id: t.id,
    windowId: t.windowId,
    audible: t.audible,
    status: 'complete',
    incognito: t.incognito,
    mutedInfo: t.mutedInfo,
    url: visible(t) ? t.url : undefined,
    title: visible(t) ? t.title : undefined,
  });
  const need = (tabId: number) => {
    const t = tabs.get(tabId);
    if (!t) throw new Error(`No tab with id: ${tabId}.`);
    return t;
  };

  function offscreen(type: string, p: OffscreenParams): unknown {
    if (!audio) throw new Error('Could not establish connection. Receiving end does not exist.');
    log.push(type);
    const refusals = faults.refuse[type] ?? 0;
    if (refusals > 0) {
      faults.refuse[type] = refusals - 1;
      return { ok: false, code: 'internal', detail: 'Refused by the test' };
    }
    const channel = () => audio?.get(p.tabId) ?? null;
    switch (type) {
      case 'audio.attach': {
        if (faults.attach) return { ok: false, code: 'capture-failed', detail: faults.attach };
        // The real page keeps exactly this, and refuses anything else.
        const { streamId, ...info } = p;
        if (!streamId || !isChannelInfo(info)) return { ok: false, code: 'invalid-message', detail: type };
        audio.set(p.tabId, info);
        break;
      }
      case 'audio.prepare':
      case 'audio.master':
        mix = p;
        break;
      case 'audio.detach':
        audio.delete(p.tabId);
        break;
      case 'audio.volume':
      case 'audio.sound':
      case 'audio.duck':
      case 'audio.mute': {
        const c = channel();
        if (!c) return { ok: false, code: 'not-captured', detail: '' };
        if (type === 'audio.volume') c.volume = p.volume;
        if (type === 'audio.mute') c.muted = p.muted;
        if (type === 'audio.sound') c.processing = p.processing;
        if (type === 'audio.duck') c.duck = p.level ?? c.duck;
        break;
      }
      case 'file.expect':
        shelf.add(p.key);
        break;
      case 'file.progress':
        return { ok: true, value: shelf.has(p.key) ? { received: 0, total: null } : null };
      case 'file.publish':
        published = p.part === 'sound' ? 'm4a' : p.format;
        return shelf.has(p.key)
          ? { ok: true, value: { url: `blob:chrome-extension://${ID}/${p.key}`, format: published } }
          : { ok: false, code: 'file-network', detail: '' };
      case 'file.keep':
        for (const key of shelf) if (!p.keys.includes(key)) shelf.delete(key);
        break;
      case 'audio.list':
        return { ok: true, value: [...audio.values()] };
    }
    return { ok: true, value: null };
  }

  const item = (id: number) => {
    const found = items.find((i) => i.id === id);
    if (!found) throw new Error('Invalid download id');
    return found;
  };
  const downloads = {
    onChanged: events.onDownloadChanged,
    download: vi.fn(async ({ url, filename }: { url: string; filename: string }) => {
      if (downloadFaults.hold) await downloadFaults.hold;
      if (downloadFaults.refuseNames.test(filename)) throw new Error('Invalid filename');
      const made: FakeItem = {
        id: items.length + 1,
        url,
        finalUrl: url,
        filename: `/home/user/Downloads/${filename}`,
        mime: mimeOf(published),
        state: 'in_progress',
        paused: false,
        danger: 'safe',
        canResume: false,
        bytesReceived: 0,
        totalBytes: 1000,
        startTime: `2026-01-01T00:00:0${items.length}.000Z`,
        byExtensionId: ID,
        exists: true,
        ...downloadFaults.next,
      };
      items.push(made);
      return made.id;
    }),
    search: (q: { id?: number; state?: string }) =>
      Promise.resolve(
        items
          .filter((i) => (q.id === undefined || i.id === q.id) && (!q.state || i.state === q.state))
          .map((i) => structuredClone(i)),
      ),
    cancel: vi.fn((id: number) =>
      Promise.resolve().then(() => {
        const i = item(id);
        if (i.state === 'in_progress') Object.assign(i, { state: 'interrupted', error: 'USER_CANCELED' });
      }),
    ),
    removeFile: vi.fn((id: number) => Promise.resolve(void (item(id).exists = false))),
    erase: vi.fn(() => Promise.resolve([])),
    show: vi.fn(),
  };

  const chrome = {
    // Like Chrome, the namespace exists only while the permission does.
    get downloads() {
      return mayDownload ? downloads : undefined;
    },
    runtime: {
      id: ID,
      ContextType: { OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT', TAB: 'TAB' },
      getURL: (path: string) => `chrome-extension://${ID}/${path}`,
      onMessage: events.onMessage,
      onInstalled: new Event(),
      onStartup: new Event(),
      getContexts: ({ contextTypes }: { contextTypes: string[] }) =>
        Promise.resolve(contextTypes.includes('TAB') ? pages : audio ? [{}] : []),
      sendMessage: (m: { to: string; type: string; params: OffscreenParams }) =>
        faults.hang
          ? new Promise(() => undefined)
          : Promise.resolve()
              .then(() => faults.hold[m.type])
              .then(() => offscreen(m.type, m.params)),
    },
    offscreen: {
      Reason: { USER_MEDIA: 'USER_MEDIA', BLOBS: 'BLOBS' },
      createDocument: () => {
        if (audio) return Promise.reject(new Error('Only a single offscreen document may be created.'));
        audio = new Map();
        return Promise.resolve();
      },
      closeDocument: () => {
        audio = null;
        shelf.clear();
        return Promise.resolve();
      },
    },
    tabCapture: {
      onStatusChanged: events.onStatusChanged,
      getMediaStreamId: ({ targetTabId }: { targetTabId: number }) =>
        need(targetTabId).invoked
          ? audio?.has(targetTabId)
            ? Promise.reject(new Error('Cannot capture a tab with an active stream.'))
            : Promise.resolve('stream')
          : Promise.reject(
              new Error('Extension has not been invoked for the current page (see activeTab permission).'),
            ),
    },
    tabs: {
      onUpdated: events.onUpdated,
      onRemoved: events.onRemoved,
      get: (id: number) => Promise.resolve().then(() => view(need(id))),
      query: () => Promise.resolve([...tabs.values()].map(view)),
      sendMessage: vi.fn<(tabId: number, message: unknown) => Promise<void>>(() => Promise.resolve()),
      create: vi.fn<(tab: { url: string }) => Promise<unknown>>(() =>
        Promise.reject(new Error('Not prepared by the test')),
      ),
      update: (id: number, change: { muted?: boolean; url?: string }) =>
        Promise.resolve().then(() => {
          const page = pages.find((p) => p.tabId === id);
          if (page && change.url) return void (page.documentUrl = change.url);
          const t = need(id);
          if (change.muted !== undefined && change.muted !== t.mutedInfo.muted) {
            t.mutedInfo = { muted: change.muted, reason: 'extension', extensionId: ID };
            events.onUpdated.emit(id, { mutedInfo: t.mutedInfo }, view(t));
          }
          return view(t);
        }),
    },
    windows: {
      update: vi.fn(() => Promise.resolve()),
      create: vi.fn(({ url }: { url: string }) => {
        pages.push({ documentUrl: url, tabId: 900, windowId: 90 });
        return Promise.resolve();
      }),
    },
    scripting: {
      executeScript: ({
        target,
        files,
        args,
      }: {
        target: { tabId: number; documentIds?: string[] };
        files?: string[];
        args?: unknown[];
      }) =>
        Promise.resolve().then(async () => {
          if (!visible(need(target.tabId))) throw new Error('Cannot access contents of the page.');
          if (files) return [];
          const documentId = target.documentIds?.[0];
          if (documentId) {
            const result = await agent(target.tabId, args ?? []);
            // Once a site has begun to send a file, all of it arrives on disk a moment later.
            const key = String(args?.[2]);
            if (args?.length === 4 && isRecord(result) && result.ok === true && shelf.has(key))
              queueMicrotask(() => void tell('file.arrived', { key, code: null }));
            return [{ frameId: 0, documentId, result }];
          }
          return (reports.get(target.tabId) ?? []).map((result, i) => ({
            frameId: i,
            documentId: `D${target.tabId}-${i}`,
            result,
          }));
        }),
      getRegisteredContentScripts: vi.fn(() => Promise.resolve([] as unknown[])),
      registerContentScripts: vi.fn(() => Promise.resolve()),
      unregisterContentScripts: vi.fn(() => Promise.resolve()),
    },
    permissions: {
      onAdded: events.onAdded,
      onRemoved: events.onPermissionRemoved,
      getAll: () => Promise.resolve({ origins }),
      contains: () => Promise.resolve(mayDownload),
    },
    commands: { onCommand: events.onCommand },
    action: {
      setBadgeText: vi.fn(({ tabId, text }: { tabId: number; text: string }) => {
        badges.set(tabId, text);
        return Promise.resolve();
      }),
      setTitle: vi.fn(() => Promise.resolve()),
      setBadgeBackgroundColor: vi.fn(() => Promise.resolve()),
      setBadgeTextColor: vi.fn(() => Promise.resolve()),
    },
    storage: { session, local },
  };

  /** What the hidden page says to the worker. */
  const tell = (type: string, params: unknown) =>
    events.onMessage.emit(
      { to: 'worker', type, params },
      { id: ID, url: `chrome-extension://${ID}/offscreen.html` },
      () => undefined,
    );

  return {
    chrome,
    log,
    faults,
    session,
    local,
    events,
    resetWorkerListeners() {
      for (const event of Object.values(events)) event.clear();
      chrome.runtime.onInstalled.clear();
      chrome.runtime.onStartup.clear();
    },
    audio: () => audio,
    /** Chrome ended the worker. Whatever it was listening to, it hears no more. */
    endWorker: () => Object.values(events).forEach((e) => e.clear()),
    mix: () => mix,
    loseAudioPage: () => {
      audio = null;
      shelf.clear();
    },
    shelf,
    badge: (tabId: number) => badges.get(tabId) ?? '',
    /** The user presses mute in Chrome's own tab menu. */
    userMute(id: number, muted: boolean) {
      const t = need(id);
      t.mutedInfo = { muted, reason: 'user' };
      events.onUpdated.emit(id, { mutedInfo: t.mutedInfo }, view(t));
    },
    /**
     * What an update leaves behind, as lifecycle.spec.ts saw it: Chrome clears session storage, the audio page goes
     * with the old version, and so does every mute that the extension made.
     */
    update() {
      audio = null;
      badges.clear();
      Reflect.deleteProperty(session.data, 'state');
      for (const t of tabs.values())
        if (t.mutedInfo.extensionId === ID) t.mutedInfo = { ...t.mutedInfo, muted: false };
    },
    pages,
    /** What Chrome does when the user takes site access back. */
    revoke() {
      origins = [];
      for (const t of tabs.values()) t.invoked = false;
      events.onPermissionRemoved.emit();
    },
    setReport: (tabId: number, frames: unknown[]) => (reports = new Map(reports).set(tabId, frames)),
    grant: (next: string[]) => (origins = next),
    answer: (next: typeof agent) => (agent = next),
    downloads,
    downloadFaults,
    items,
    allowDownloads(allowed: boolean) {
      mayDownload = allowed;
      (allowed ? events.onAdded : events.onPermissionRemoved).emit();
    },
    /** Something happened to a download in Chrome. */
    progress(id: number, change: Partial<FakeItem>) {
      Object.assign(item(id), change);
      events.onDownloadChanged.emit({ id });
    },
    addTab(id: number, change: Partial<FakeTab> = {}) {
      tabs.set(id, {
        id,
        windowId: 1,
        url: `https://site${id}.test/`,
        title: `Site ${id}`,
        audible: true,
        mutedInfo: { muted: false },
        invoked: false,
        incognito: false,
        ...change,
      });
    },
    navigate(id: number, url: string) {
      const t = need(id);
      if (new URL(url).origin !== new URL(t.url).origin) t.invoked = false;
      t.url = url;
      events.onUpdated.emit(id, { status: 'loading' }, view(t));
    },
    closeTab(id: number) {
      tabs.delete(id);
      audio?.delete(id);
      events.onRemoved.emit(id);
    },
    tab: need,
    /** Sends a request the way a page would, and waits for the reply. */
    send: (type: string, params: unknown = {}, from = 'popup.html') =>
      new Promise<{ ok: boolean; code?: string; value?: unknown }>((resolve) => {
        events.onMessage.emit(
          { to: 'worker', type, params },
          { id: ID, url: `chrome-extension://${ID}/${from}` },
          resolve as (r: unknown) => void,
        );
      }),
  };
}
