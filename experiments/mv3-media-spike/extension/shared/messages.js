// Runtime validation for every message that crosses an extension context.

export const VERSION = 1;

/** @typedef {{v:1,target:'worker',type:'start'|'stop'|'discover'|'pip'|'snapshot',tabId:number}} TabCommand */
/** @typedef {{v:1,target:'worker',type:'gain',tabId:number,value:number}} GainCommand */
/** @typedef {{v:1,target:'worker',type:'mute',tabId:number,value:boolean}} MuteCommand */
/** @typedef {{v:1,target:'worker',type:'media',tabId:number,frameId:number,documentId:string,mediaId:string,action:MediaAction,value?:number}} MediaCommand */
/** @typedef {{v:1,target:'worker',type:'ended',tabId:number}} EndedEvent */
/** @typedef {'play'|'pause'|'seek'|'rate'|'volume'} MediaAction */
/** @typedef {TabCommand|GainCommand|MuteCommand|MediaCommand|EndedEvent} WorkerMessage */

/** @typedef {{v:1,target:'offscreen',type:'attach',tabId:number,streamId:string}
 *  | {v:1,target:'offscreen',type:'detach'|'list',tabId:number}
 *  | {v:1,target:'offscreen',type:'gain',tabId:number,value:number}
 *  | {v:1,target:'offscreen',type:'mute',tabId:number,value:boolean}} OffscreenMessage */

const TAB_COMMANDS = ['start', 'stop', 'discover', 'pip', 'snapshot', 'ended'];
const MEDIA_ACTIONS = ['play', 'pause', 'seek', 'rate', 'volume'];

/** @param {unknown} m @param {string} target @returns {m is Record<string, unknown>} */
function base(m, target) {
  if (typeof m !== 'object' || m === null) return false;
  const r = /** @type {Record<string, unknown>} */ (m);
  return r.v === VERSION && r.target === target && Number.isInteger(r.tabId);
}

/** @param {unknown} v */
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** @param {unknown} m @returns {m is WorkerMessage} */
export function isWorkerMessage(m) {
  if (!base(m, 'worker')) return false;
  if (TAB_COMMANDS.includes(String(m.type))) return true;
  if (m.type === 'gain') return finite(m.value);
  if (m.type === 'mute') return typeof m.value === 'boolean';
  if (m.type === 'media') {
    return Number.isInteger(m.frameId) && typeof m.documentId === 'string'
      && typeof m.mediaId === 'string' && MEDIA_ACTIONS.includes(String(m.action))
      && (m.action === 'play' || m.action === 'pause' || finite(m.value));
  }
  return false;
}

/** @param {unknown} m @returns {m is OffscreenMessage} */
export function isOffscreenMessage(m) {
  if (!base(m, 'offscreen')) return false;
  if (m.type === 'attach') return typeof m.streamId === 'string' && m.streamId.length > 0;
  if (m.type === 'detach' || m.type === 'list') return true;
  if (m.type === 'gain') return finite(m.value);
  return m.type === 'mute' && typeof m.value === 'boolean';
}

/**
 * Only this extension's own pages may issue commands. Content scripts share our extension id but
 * report the web page's origin, so checking the id alone would trust a compromised renderer.
 * @param {{id?:string,url?:string}} sender @param {string} extensionId
 */
export function isTrustedSender(sender, extensionId) {
  return sender.id === extensionId
    && (sender.url ?? '').startsWith(`chrome-extension://${extensionId}/`);
}
