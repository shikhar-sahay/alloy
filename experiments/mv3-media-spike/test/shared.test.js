// Logic only. None of this says anything about how Chrome behaves: see harness/ for that.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { clampGain, next, reconcile } from '../extension/shared/state.js';
import { isOffscreenMessage, isTrustedSender, isWorkerMessage } from '../extension/shared/messages.js';
import { classify, explainTab } from '../extension/shared/classify.js';

const session = (tabId, state) => ({ tabId, state, gain: 1, muted: false, reason: null });

test('state machine follows the capture lifecycle', () => {
  assert.equal(next('inactive', 'START'), 'capturing');
  assert.equal(next('capturing', 'ROUTED'), 'processing');
  assert.equal(next('processing', 'STOP'), 'inactive');
  assert.equal(next('processing', 'ENDED'), 'interrupted');
  assert.equal(next('capturing', 'FAIL'), 'error');
  assert.equal(next('interrupted', 'START'), 'capturing');
  assert.equal(next('error', 'START'), 'capturing');
});

test('state machine rejects duplicate and out-of-order events', () => {
  assert.equal(next('capturing', 'START'), null);
  assert.equal(next('processing', 'START'), null);
  assert.equal(next('inactive', 'ROUTED'), null);
  assert.equal(next('inactive', 'STOP'), null);
});

test('gain is bounded and never NaN', () => {
  assert.equal(clampGain(-1), 0);
  assert.equal(clampGain(0.25), 0.25);
  assert.equal(clampGain(50), 2);
  assert.equal(clampGain(NaN), 1);
  assert.equal(clampGain(Infinity), 1);
});

test('reconcile trusts live streams and marks lost ones interrupted', () => {
  const out = reconcile(
    [session(1, 'processing'), session(2, 'processing'), session(3, 'error')],
    [{ ...session(2, 'processing'), gain: 0.5 }],
  );
  assert.deepEqual(out.map((s) => [s.tabId, s.state]), [[1, 'interrupted'], [2, 'processing'], [3, 'error']]);
  assert.equal(out[1].gain, 0.5);
  assert.equal(out[0].reason, 'audio context lost');
});

test('worker messages are validated', () => {
  const ok = { v: 1, target: 'worker', type: 'start', tabId: 4 };
  assert.ok(isWorkerMessage(ok));
  assert.ok(isWorkerMessage({ ...ok, type: 'gain', value: 0.5 }));
  for (const bad of [null, 'start', {}, { ...ok, v: 2 }, { ...ok, tabId: '4' }, { ...ok, target: 'offscreen' },
    { ...ok, type: 'constructor' }, { ...ok, type: 'gain' }, { ...ok, type: 'gain', value: NaN },
    { ...ok, type: 'mute', value: 1 }]) assert.equal(isWorkerMessage(bad), false, JSON.stringify(bad));
  const media = { ...ok, type: 'media', frameId: 0, documentId: 'D', mediaId: 'm1', action: 'play' };
  assert.ok(isWorkerMessage(media));
  assert.equal(isWorkerMessage({ ...media, action: 'eval' }), false);
  assert.equal(isWorkerMessage({ ...media, action: 'seek' }), false);
});

test('offscreen messages are validated', () => {
  const ok = { v: 1, target: 'offscreen', type: 'attach', tabId: 4, streamId: 'abc' };
  assert.ok(isOffscreenMessage(ok));
  assert.equal(isOffscreenMessage({ ...ok, streamId: '' }), false);
  assert.equal(isOffscreenMessage({ ...ok, target: 'worker' }), false);
});

test('content scripts are not trusted even though they share the extension id', () => {
  assert.ok(isTrustedSender({ id: 'x', url: 'chrome-extension://x/popup.html' }, 'x'));
  assert.equal(isTrustedSender({ id: 'x', url: 'https://example.com/' }, 'x'), false);
  assert.equal(isTrustedSender({ id: 'x', url: 'chrome-extension://xy/popup.html' }, 'x'), false);
  assert.equal(isTrustedSender({ id: 'y', url: 'chrome-extension://x/popup.html' }, 'x'), false);
  assert.equal(isTrustedSender({ id: 'x' }, 'x'), false);
});

test('media is classified by what can be done with it', () => {
  const f = { hasSource: true, errorCode: null, readyState: 4, duration: 10, seekableEnd: 10 };
  assert.equal(classify(f).class, 'controllable');
  assert.equal(classify({ ...f, duration: null }).class, 'partial');
  assert.equal(classify({ ...f, seekableEnd: 0 }).class, 'partial');
  assert.equal(classify({ ...f, readyState: 0 }).class, 'partial');
  assert.equal(classify({ ...f, hasSource: false }).class, 'unsupported');
  assert.equal(classify({ ...f, errorCode: 4 }).class, 'unsupported');
  assert.ok(!classify({ ...f, duration: null }).actions.includes('seek'));
});

test('tab-level gaps are explained', () => {
  assert.equal(explainTab({ audible: true, playing: 0, framesSeen: 1, framesTotal: 1 })?.class, 'unsupported');
  assert.equal(explainTab({ audible: true, playing: 1, framesSeen: 1, framesTotal: 2 })?.class, 'undiscoverable');
  assert.equal(explainTab({ audible: true, playing: 1, framesSeen: 1, framesTotal: 1 }), null);
});

test('manifest stays minimal and every referenced file exists', async () => {
  const dir = new URL('../extension/', import.meta.url);
  const m = JSON.parse(await readFile(new URL('manifest.json', dir), 'utf8'));
  assert.equal(m.manifest_version, 3);
  assert.deepEqual([...m.permissions].sort(), ['activeTab', 'offscreen', 'scripting', 'storage', 'tabCapture']);
  assert.equal(m.host_permissions, undefined);
  assert.equal(m.content_scripts, undefined);
  assert.equal(m.content_security_policy, undefined);
  for (const f of [m.background.service_worker, m.action.default_popup, 'offscreen.html', 'offscreen.js', 'probe.js']) {
    assert.ok(existsSync(new URL(f, dir)), f);
  }
});
