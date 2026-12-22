// The audio page. It has no UI and does only what the worker asks.
import { call, serve } from '../core/messaging.ts';
import { AudioEngine } from './engine.ts';

const engine = new AudioEngine(
  (tabId) => void call('worker', 'audio.ended', { tabId }).catch(() => undefined),
);

serve('offscreen', {
  'audio.prepare': ({ master }) => engine.prepare(master),
  'audio.attach': ({ streamId, ...info }) => engine.attach(info, streamId),
  'audio.detach': ({ tabId }) => engine.detach(tabId),
  'audio.volume': ({ tabId, volume }) => engine.setVolume(tabId, volume),
  'audio.mute': ({ tabId, muted }) => engine.setMuted(tabId, muted),
  'audio.master': ({ master }) => engine.setMaster(master),
  'audio.list': () => engine.list(),
});
