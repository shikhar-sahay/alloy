// Capture session state machine and reconciliation. Pure, so it can be unit tested.

/** @typedef {'inactive'|'capturing'|'processing'|'interrupted'|'error'} CaptureState */
/** @typedef {'START'|'ROUTED'|'STOP'|'ENDED'|'FAIL'} CaptureEvent */
/** @typedef {{tabId:number,state:CaptureState,gain:number,muted:boolean,reason:string|null}} Session */

export const MAX_GAIN = 2;

/** @type {Record<CaptureState, Partial<Record<CaptureEvent, CaptureState>>>} */
const TABLE = {
  inactive: { START: 'capturing' },
  capturing: { ROUTED: 'processing', STOP: 'inactive', ENDED: 'interrupted', FAIL: 'error' },
  processing: { STOP: 'inactive', ENDED: 'interrupted', FAIL: 'error' },
  interrupted: { START: 'capturing', STOP: 'inactive' },
  error: { START: 'capturing', STOP: 'inactive' },
};

/** Returns null when the event is not legal in this state (a duplicate start, for example).
 * @param {CaptureState} state @param {CaptureEvent} event @returns {CaptureState|null} */
export function next(state, event) {
  return TABLE[state][event] ?? null;
}

/** @param {CaptureState} state */
export function isLive(state) {
  return state === 'capturing' || state === 'processing';
}

/** @param {number} value */
export function clampGain(value) {
  return Number.isFinite(value) ? Math.min(MAX_GAIN, Math.max(0, value)) : 1;
}

/**
 * The offscreen document holds the real streams, so what it reports wins. A stored record that
 * claims to be live without a matching stream was lost while the worker was not watching.
 * @param {Session[]} stored @param {Session[]} live @returns {Session[]}
 */
export function reconcile(stored, live) {
  const liveIds = new Set(live.map((s) => s.tabId));
  const rest = stored
    .filter((s) => !liveIds.has(s.tabId))
    .map((s) => isLive(s.state)
      ? { ...s, state: /** @type {CaptureState} */ ('interrupted'), reason: 'audio context lost' }
      : s);
  return [...live, ...rest].sort((a, b) => a.tabId - b.tabId);
}
