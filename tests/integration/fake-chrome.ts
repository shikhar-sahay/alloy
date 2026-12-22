// A small stand-in for the Chrome APIs the worker uses, faithful to what M1 observed in the real browser.
// It checks Alloy's own logic. It proves nothing about Chrome: tests/browser does that.
import { vi } from 'vitest';

interface FakeTab {
  id: number;
  windowId: number;
  url: string;
  title: string;
  audible: boolean;
  mutedInfo: { muted: boolean };
  /** The user invoked Alloy here, which reveals the address and allows capture until the tab leaves the site. */
  invoked: boolean;
}

class Event<A extends unknown[]> {
  private readonly listeners: ((...args: A) => unknown)[] = [];
  addListener = (l: (...args: A) => unknown) => void this.listeners.push(l);
  emit = (...args: A) => this.listeners.map((l) => l(...args));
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
  };
}

interface OffscreenParams {
  tabId: number;
  origin: string;
  volume: number;
  muted: boolean;
}

export const ID = 'alloytest';

export function createChrome() {
  const tabs = new Map<number, FakeTab>();
  const session = area();
  const local = area();
  /** Streams held by the audio page, or null when there is no such page. */
  let audio: Map<number, { origin: string; volume: number; muted: boolean }> | null = null;
  const faults = { attach: null as string | null, hang: false };
  const log: string[] = [];
  let origins: string[] = [];
  let reports = new Map<number, unknown[]>();

  const events = {
    onMessage: new Event<[unknown, unknown, (r: unknown) => void]>(),
    onUpdated: new Event<[number, Record<string, unknown>, unknown]>(),
    onRemoved: new Event<[number]>(),
    onStatusChanged: new Event<[{ status: string; tabId: number }]>(),
    onCommand: new Event<[string, unknown]>(),
    onAdded: new Event<[]>(),
    onPermissionRemoved: new Event<[]>(),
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
    const channel = () => audio?.get(p.tabId) ?? null;
    switch (type) {
      case 'audio.attach':
        if (faults.attach) return { ok: false, code: 'capture-failed', detail: faults.attach };
        audio.set(p.tabId, { origin: p.origin, volume: p.volume, muted: p.muted });
        break;
      case 'audio.detach':
        audio.delete(p.tabId);
        break;
      case 'audio.volume':
      case 'audio.mute': {
        const c = channel();
        if (!c) return { ok: false, code: 'not-captured', detail: '' };
        Object.assign(c, type === 'audio.volume' ? { volume: p.volume } : { muted: p.muted });
        break;
      }
      case 'audio.list':
        return { ok: true, value: [...audio].map(([tabId, c]) => ({ tabId, ...c })) };
    }
    return { ok: true, value: null };
  }

  const chrome = {
    runtime: {
      id: ID,
      ContextType: { OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT' },
      onMessage: events.onMessage,
      onInstalled: new Event(),
      onStartup: new Event(),
      getContexts: () => Promise.resolve(audio ? [{}] : []),
      sendMessage: (m: { to: string; type: string; params: OffscreenParams }) =>
        faults.hang
          ? new Promise(() => undefined)
          : Promise.resolve().then(() => offscreen(m.type, m.params)),
    },
    offscreen: {
      Reason: { USER_MEDIA: 'USER_MEDIA' },
      createDocument: () => {
        if (audio) return Promise.reject(new Error('Only a single offscreen document may be created.'));
        audio = new Map();
        return Promise.resolve();
      },
      closeDocument: () => {
        audio = null;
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
      update: (id: number, change: { muted?: boolean }) =>
        Promise.resolve().then(() => {
          const t = need(id);
          if (change.muted !== undefined && change.muted !== t.mutedInfo.muted) {
            t.mutedInfo = { muted: change.muted };
            events.onUpdated.emit(id, { mutedInfo: { muted: change.muted, reason: 'extension' } }, view(t));
          }
          return view(t);
        }),
    },
    windows: { update: vi.fn(() => Promise.resolve()) },
    scripting: {
      executeScript: ({ target, files }: { target: { tabId: number }; files?: string[] }) =>
        Promise.resolve().then(() => {
          if (!visible(need(target.tabId))) throw new Error('Cannot access contents of the page.');
          if (files) return [];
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
    },
    commands: { onCommand: events.onCommand },
    action: {
      setBadgeText: vi.fn(() => Promise.resolve()),
      setTitle: vi.fn(() => Promise.resolve()),
      setBadgeBackgroundColor: vi.fn(() => Promise.resolve()),
      setBadgeTextColor: vi.fn(() => Promise.resolve()),
    },
    storage: { session, local },
  };

  return {
    chrome,
    log,
    faults,
    session,
    local,
    events,
    audio: () => audio,
    loseAudioPage: () => (audio = null),
    setReport: (tabId: number, frames: unknown[]) => (reports = new Map(reports).set(tabId, frames)),
    grant: (next: string[]) => (origins = next),
    addTab(id: number, change: Partial<FakeTab> = {}) {
      tabs.set(id, {
        id,
        windowId: 1,
        url: `https://site${id}.test/`,
        title: `Site ${id}`,
        audible: true,
        mutedInfo: { muted: false },
        invoked: false,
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
      new Promise<{ ok: boolean; code?: string }>((resolve) => {
        events.onMessage.emit(
          { to: 'worker', type, params },
          { id: ID, url: `chrome-extension://${ID}/${from}` },
          resolve as (r: unknown) => void,
        );
      }),
  };
}
