// Coordinator. Holds no authoritative state: streams live offscreen, the last known view in session storage.
import { reconcile } from './shared/state.js';
import { isTrustedSender, isWorkerMessage } from './shared/messages.js';
import { explainTab } from './shared/classify.js';

/** @typedef {import('./shared/state.js').Session} Session */

const OFFSCREEN = 'offscreen.html';

// Start, stop and document teardown run one at a time, which removes duplicate-start races.
/** @type {Promise<unknown>} */
let queue = Promise.resolve();
/** @template T @param {() => Promise<T>} job @returns {Promise<T>} */
function serial(job) {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

/** Diagnostic log. Records tab ids and events only, never URLs or titles. @param {string} event @param {number|null} tabId @param {string} [detail] */
async function log(event, tabId, detail = '') {
  const { log: old = [] } = /** @type {{log?:unknown[]}} */ (await chrome.storage.session.get('log'));
  await chrome.storage.session.set({ log: [...old, { at: Date.now(), event, tabId, detail }].slice(-100) });
}

async function hasOffscreen() {
  const found = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  return found.length > 0;
}

/** @param {Record<string, unknown>} body */
async function toOffscreen(body) {
  const r = await chrome.runtime.sendMessage({ v: 1, target: 'offscreen', ...body });
  if (!r?.ok) throw new Error(r?.error ?? 'The audio document did not answer');
  return r.value;
}

/** @returns {Promise<Session[]>} */
async function stored() {
  const { sessions = [] } = /** @type {{sessions?:Session[]}} */ (await chrome.storage.session.get('sessions'));
  return sessions;
}

/** Rebuilds the view from what is really running. Safe to call at any time, including on wake. */
async function snapshot() {
  const live = (await hasOffscreen()) ? await toOffscreen({ type: 'list', tabId: -1 }) : null;
  const before = await stored();
  const sessions = reconcile(before, live?.sessions ?? []);
  await chrome.storage.session.set({ sessions });
  for (const s of sessions) {
    if (s.state === 'interrupted' && before.some((b) => b.tabId === s.tabId && b.state === 'processing')) {
      await log('interrupted', s.tabId, s.reason ?? '');
    }
    await badge(s);
  }
  return { sessions, context: live?.context ?? null };
}

/** @param {number} tabId @param {Session|null} session */
async function record(tabId, session) {
  const rest = (await stored()).filter((s) => s.tabId !== tabId);
  await chrome.storage.session.set({ sessions: session ? [...rest, session] : rest });
  await badge(session ?? { tabId, state: 'inactive', gain: 1, muted: false, reason: null });
}

/** @param {Session} s */
async function badge(s) {
  const [text, color] = /** @type {const} */ ({
    inactive: ['', '#555555'],
    capturing: ['...', '#8a6d00'],
    processing: ['ON', '#1a7f37'],
    interrupted: ['INT', '#9a6700'],
    error: ['ERR', '#b42318'],
  })[s.state];
  try {
    await chrome.action.setBadgeText({ tabId: s.tabId, text });
    await chrome.action.setBadgeBackgroundColor({ tabId: s.tabId, color });
  } catch {
    // The tab is gone, so there is no badge to show.
  }
}

async function closeIfIdle() {
  if (!(await hasOffscreen())) return;
  const { sessions } = await toOffscreen({ type: 'list', tabId: -1 });
  if (sessions.length === 0) await chrome.offscreen.closeDocument();
}

/** @param {number} tabId */
function start(tabId) {
  return serial(async () => {
    /** @type {Session} */
    const pending = { tabId, state: 'capturing', gain: 1, muted: false, reason: null };
    const { sessions } = await snapshot();
    if (sessions.some((s) => s.tabId === tabId && s.state === 'processing')) {
      throw new Error('This tab is already being captured');
    }
    await record(tabId, pending);
    try {
      if (!(await hasOffscreen())) {
        await chrome.offscreen.createDocument({
          url: OFFSCREEN,
          reasons: [chrome.offscreen.Reason.USER_MEDIA],
          justification: 'Adjust the volume of a tab the user chose to capture',
        });
      }
      // The id is single use and short lived, so ask for it last.
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
      const session = await toOffscreen({ type: 'attach', tabId, streamId });
      await record(tabId, session);
      await log('processing', tabId);
      return session;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await record(tabId, { ...pending, state: 'error', reason });
      await log('error', tabId, reason);
      await closeIfIdle();
      throw error;
    }
  });
}

/** @param {number} tabId @param {string} why */
function stop(tabId, why) {
  return serial(async () => {
    if (await hasOffscreen()) await toOffscreen({ type: 'detach', tabId });
    await record(tabId, null);
    await log('stopped', tabId, why);
    await closeIfIdle();
    return null;
  });
}

/** @param {number} tabId */
async function discover(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const injected = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true }, files: ['probe.js'],
  });
  const frames = injected.map((r) => ({ frameId: r.frameId, documentId: r.documentId, ...r.result }));
  const media = frames.flatMap((f) => (f.media ?? []).map((/** @type {object} */ m) => ({
    ...m, frameId: f.frameId, documentId: f.documentId,
  })));
  // The top frame can count child frames that this grant does not let us enter.
  const childFrames = frames.reduce((n, f) => n + (f.childFrames ?? 0), 0);
  return {
    audible: tab.audible ?? false,
    framesSeen: frames.length,
    framesTotal: childFrames + 1,
    session: frames.find((f) => f.frameId === 0)?.session ?? null,
    media,
    tabNote: explainTab({
      audible: tab.audible ?? false,
      playing: media.filter((m) => /** @type {{paused?:boolean}} */ (m).paused === false).length,
      framesSeen: frames.length,
      framesTotal: childFrames + 1,
    }),
  };
}

/** Addressing by documentId means a command can never reach the page that replaced its target.
 * @param {import('./shared/messages.js').MediaCommand} m */
async function mediaCommand(m) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId: m.tabId, documentIds: [m.documentId] },
    func: (id, action, value) => {
      const api = /** @type {any} */ (globalThis).__alloySpike;
      return api ? api.command(id, action, value) : { ok: false, error: 'Not discovered yet' };
    },
    args: [m.mediaId, m.action, m.value ?? null],
  });
  return r?.result;
}

/** @param {number} tabId */
async function togglePip(tabId) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId },
    func: async () => {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return { ok: true, active: false };
      }
      const video = [...document.querySelectorAll('video')].find((v) => v.readyState > 0 && !v.disablePictureInPicture);
      if (!video) return { ok: false, error: 'No eligible video' };
      try {
        await video.requestPictureInPicture();
        return { ok: true, active: true };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    },
  });
  await log('pip', tabId, JSON.stringify(r?.result));
  return r?.result;
}

/** @param {import('./shared/messages.js').WorkerMessage} m */
async function handle(m) {
  switch (m.type) {
    case 'snapshot': {
      const { log: entries = [] } = /** @type {{log?:unknown[]}} */ (await chrome.storage.session.get('log'));
      return { ...(await serial(snapshot)), log: entries };
    }
    case 'start': return start(m.tabId);
    case 'stop': return stop(m.tabId, 'user');
    case 'discover': return discover(m.tabId);
    case 'pip': return togglePip(m.tabId);
    case 'media': return mediaCommand(m);
    case 'gain':
    case 'mute':
      // Queued with start and stop: a late write could otherwise bring back a session that just ended.
      return serial(async () => {
        const session = await toOffscreen({ type: m.type, tabId: m.tabId, value: m.value });
        await record(m.tabId, session);
        return session;
      });
    case 'ended':
      return serial(async () => {
        await snapshot();
        await closeIfIdle();
      });
  }
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!isWorkerMessage(m)) return false;
  if (!isTrustedSender(sender, chrome.runtime.id)) {
    reply({ ok: false, error: 'Sender not allowed' });
    return false;
  }
  handle(m).then(
    (value) => reply({ ok: true, value }),
    (error) => reply({ ok: false, error: error instanceof Error ? error.message : String(error) }),
  );
  return true;
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (tab?.id === undefined) return;
  const tabId = tab.id;
  try {
    if (command === 'toggle-pip') await togglePip(tabId);
    if (command !== 'toggle-capture') return;
    const { sessions } = await serial(snapshot);
    const active = sessions.some((s) => s.tabId === tabId && s.state === 'processing');
    await (active ? stop(tabId, 'shortcut') : start(tabId));
  } catch (error) {
    // start() has already put the reason in the badge, the popup and the log.
    console.warn('Alloy spike:', error);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void serial(async () => {
    if (!(await stored()).some((s) => s.tabId === tabId)) return;
    if (await hasOffscreen()) await toOffscreen({ type: 'detach', tabId });
    await record(tabId, null);
    await log('stopped', tabId, 'tab closed');
    await closeIfIdle();
  });
});

// Chrome drops per-tab badges on navigation, while the capture itself carries on.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status !== 'complete') return;
  void (async () => {
    const s = (await stored()).find((x) => x.tabId === tabId);
    if (s) await badge(s);
  })();
});

chrome.tabCapture.onStatusChanged.addListener((info) => {
  void (async () => {
    await log(`capture:${info.status}`, info.tabId);
    // Also wakes the worker if the audio document died, so the UI stops claiming to be live.
    if (info.status === 'stopped' || info.status === 'error') await serial(snapshot);
  })();
});
