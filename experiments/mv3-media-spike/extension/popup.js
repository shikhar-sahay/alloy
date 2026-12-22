// Debug surface only. It shows confirmed state and never decides what the state is.
import { classify } from './shared/classify.js';
import { MAX_GAIN } from './shared/state.js';

/** @typedef {import('./shared/state.js').Session} Session */

/** @template {HTMLElement} T @param {string} id @returns {T} */
const $ = (id) => /** @type {T} */ (document.getElementById(id));

// The harness opens this page in a tab and names its target. A real popup uses the active tab.
const forced = new URLSearchParams(location.search).get('tabId');
const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
const tabId = forced ? Number(forced) : active?.id ?? -1;

/** @param {string} type @param {Record<string, unknown>} [extra] */
async function send(type, extra = {}) {
  const r = await chrome.runtime.sendMessage({ v: 1, target: 'worker', type, tabId, ...extra });
  if (!r?.ok) throw new Error(r?.error ?? 'No answer from the worker');
  return r.value;
}

/** @param {() => Promise<unknown>} job */
async function act(job) {
  try {
    await job();
    $('reason').textContent = '';
  } catch (e) {
    $('reason').textContent = e instanceof Error ? e.message : String(e);
  }
  await refresh();
}

/** @param {Session} s */
function row(s) {
  const div = document.createElement('div');
  div.className = 'row';
  div.dataset.tab = String(s.tabId);
  const name = document.createElement('span');
  name.dataset.state = s.state;
  name.textContent = `Tab ${s.tabId}: ${s.state}`;
  const slider = document.createElement('input');
  Object.assign(slider, { type: 'range', min: '0', max: String(MAX_GAIN), step: '0.05', value: String(s.gain) });
  slider.setAttribute('aria-label', `Gain for tab ${s.tabId}`);
  const out = document.createElement('output');
  out.textContent = `${Math.round(s.gain * 100)}%`;
  slider.oninput = () => {
    out.textContent = `${Math.round(Number(slider.value) * 100)}%`;
    void send('gain', { tabId: s.tabId, value: Number(slider.value) });
  };
  const mute = document.createElement('button');
  mute.textContent = s.muted ? 'Unmute' : 'Mute';
  mute.setAttribute('aria-pressed', String(s.muted));
  mute.onclick = () => act(() => send('mute', { tabId: s.tabId, value: !s.muted }));
  slider.disabled = mute.disabled = s.state !== 'processing';
  div.append(name, slider, out, mute);
  return div;
}

let shown = '';
async function refresh() {
  const { sessions, log } = await send('snapshot');
  /** @type {Session|undefined} */
  const mine = sessions.find((/** @type {Session} */ s) => s.tabId === tabId);
  const state = mine?.state ?? 'inactive';
  $('state').textContent = state;
  $('state').dataset.state = state;
  if (mine?.reason) $('reason').textContent = mine.reason;
  /** @type {HTMLButtonElement} */ ($('start')).disabled = state === 'processing' || state === 'capturing';
  /** @type {HTMLButtonElement} */ ($('stop')).disabled = state === 'inactive';
  // Rebuild only on change, so a slider being dragged keeps focus.
  const key = JSON.stringify(sessions.map((/** @type {Session} */ s) => [s.tabId, s.state, s.muted]));
  if (key !== shown) {
    shown = key;
    $('sessions').replaceChildren(...sessions.map(row));
  }
  $('log').textContent = log.slice(-12).reverse()
    .map((/** @type {any} */ e) => `${new Date(e.at).toLocaleTimeString()} ${e.event} tab ${e.tabId} ${e.detail}`)
    .join('\n');
}

$('start').onclick = () => act(() => send('start'));
$('stop').onclick = () => act(() => send('stop'));
$('pip').onclick = () => act(async () => {
  const r = await send('pip');
  if (!r.ok) throw new Error(r.error);
});
$('discover').onclick = () => act(async () => {
  const r = await send('discover');
  const lines = r.media.map((/** @type {any} */ m) => {
    const c = classify(m.facts);
    return `[${c.class}] ${m.tag} ${m.label ?? m.mediaId} ${m.paused ? 'paused' : 'playing'} ${m.time.toFixed(1)}/${m.facts.duration?.toFixed(1) ?? '?'}s${c.why ? ` (${c.why})` : ''}`;
  });
  if (r.tabNote) lines.push(`[${r.tabNote.class}] ${r.tabNote.why}`);
  $('media').textContent = lines.join('\n') || 'No media found';
});

await refresh();
setInterval(() => void refresh(), 500);
