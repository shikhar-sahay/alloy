// Owns every captured stream and the shared audio graph. Offscreen documents only get chrome.runtime.
import { clampGain, next } from './shared/state.js';
import { isOffscreenMessage, isTrustedSender } from './shared/messages.js';

/** @typedef {import('./shared/state.js').Session} Session */
/** @typedef {{info:Session,stream:MediaStream|null,source:MediaStreamAudioSourceNode|null,gain:GainNode|null}} Entry */

/** @type {Map<number, Entry>} */
const entries = new Map();
/** @type {AudioContext|null} */
let context = null;

/** @param {Entry} e @param {import('./shared/state.js').CaptureEvent} event @param {string|null} [reason] */
function advance(e, event, reason = null) {
  const to = next(e.info.state, event);
  if (!to) throw new Error(`Illegal transition ${e.info.state} + ${event}`);
  e.info.state = to;
  e.info.reason = reason;
}

/** Stopping the tracks is what hands the audio back to the tab, so it runs first. @param {Entry} e */
function release(e) {
  e.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  e.source?.disconnect();
  e.gain?.disconnect();
  e.stream = e.source = e.gain = null;
}

async function closeContextIfIdle() {
  if (entries.size > 0 || !context) return;
  const old = context;
  context = null;
  await old.close();
}

/** @param {Entry} e */
function applyGain(e) {
  if (!e.gain || !context) return;
  // A 15 ms time constant avoids the click that an instant step makes.
  e.gain.gain.setTargetAtTime(e.info.muted ? 0 : e.info.gain, context.currentTime, 0.015);
}

/** @param {number} tabId @param {string} streamId */
async function attach(tabId, streamId) {
  if (entries.has(tabId)) throw new Error('This tab is already being captured');
  /** @type {Entry} */
  const e = {
    info: { tabId, state: 'inactive', gain: 1, muted: false, reason: null },
    stream: null, source: null, gain: null,
  };
  advance(e, 'START');
  entries.set(tabId, e);
  try {
    // Chrome-specific constraints: @types/dom does not know them.
    const constraints = /** @type {MediaStreamConstraints} */ (/** @type {unknown} */ ({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
      video: false,
    }));
    e.stream = await navigator.mediaDevices.getUserMedia(constraints);
    const track = e.stream.getAudioTracks()[0];
    if (!track) throw new Error('Captured stream has no audio track');
    track.onended = () => {
      release(e);
      entries.delete(tabId);
      void closeContextIfIdle();
      void chrome.runtime.sendMessage({ v: 1, target: 'worker', type: 'ended', tabId });
    };
    // Capture silences the tab, so it must be routed back out or the user hears nothing.
    context ??= new AudioContext({ latencyHint: 'interactive' });
    e.source = context.createMediaStreamSource(e.stream);
    e.gain = context.createGain();
    e.source.connect(e.gain).connect(context.destination);
    if (context.state !== 'running') await context.resume();
    advance(e, 'ROUTED');
    return e.info;
  } catch (error) {
    release(e);
    entries.delete(tabId);
    await closeContextIfIdle();
    throw error;
  }
}

/** @param {number} tabId */
async function detach(tabId) {
  const e = entries.get(tabId);
  if (e) {
    release(e);
    entries.delete(tabId);
    await closeContextIfIdle();
  }
  return { remaining: entries.size };
}

function list() {
  return {
    sessions: [...entries.values()].map((e) => e.info),
    context: context && {
      state: context.state,
      sampleRate: context.sampleRate,
      baseLatency: context.baseLatency,
      outputLatency: context.outputLatency,
    },
  };
}

/** @param {import('./shared/messages.js').OffscreenMessage} m */
async function handle(m) {
  if (m.type === 'attach') return attach(m.tabId, m.streamId);
  if (m.type === 'detach') return detach(m.tabId);
  if (m.type === 'list') return list();
  const e = entries.get(m.tabId);
  if (!e) throw new Error('This tab is not being captured');
  if (m.type === 'gain') e.info.gain = clampGain(m.value);
  if (m.type === 'mute') e.info.muted = m.value;
  applyGain(e);
  return e.info;
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!isOffscreenMessage(m) || !isTrustedSender(sender, chrome.runtime.id)) return false;
  handle(m).then(
    (value) => reply({ ok: true, value }),
    (error) => reply({ ok: false, error: `${error?.name ?? 'Error'}: ${error?.message ?? error}` }),
  );
  return true;
});
