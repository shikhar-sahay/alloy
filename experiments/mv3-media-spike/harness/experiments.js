import { sleep } from './lib.js';

const A = 440, B = 1000, C = 1700, BASE = -20;
const CAPTURE = 'alt+shift+c', POPUP = 'alt+shift+a';
const near = (x, y, tol = 1) => Math.abs(x - y) <= tol;
const silent = (x) => x < -60;
const db = (gain) => BASE + 20 * Math.log10(gain);
const toneTab = (b, hz, origin) => b.fixture(`tone.html?hz=${hz}`, 'tone.play()', origin);

async function capture(b, tab) {
  await b.press(CAPTURE, tab);
  return b.until(tab.tabId, 'processing');
}

/** Measures once, after a settle time, and checks each tone against its target. null means silent. */
async function levels(ctx, id, targets, tol = 0.7) {
  await sleep(400);
  const seen = await ctx.rec.levels(Object.keys(targets).map(Number));
  ctx.check(id, seen, Object.entries(targets).every(([hz, want]) => (want === null ? silent(seen[hz]) : near(seen[hz], want, tol))));
  return seen;
}

const stateOf = async (b, tabId) => (await b.snapshot()).sessions.find((s) => s.tabId === tabId) ?? { tabId, state: 'inactive' };

export const groups = {
  // Single-tab capture and what grants it.
  async A(ctx) {
    const { launch, check, note } = ctx;
    const b = await launch();
    const t = await toneTab(b, A);
    await levels(ctx, 'uncaptured baseline', { [A]: BASE });
    const denied = await b.send('start', t.tabId);
    check('refused without invocation', denied.error, denied.ok === false && /not been invoked/.test(denied.error));
    await levels(ctx, 'refusal leaves ordinary audio alone', { [A]: BASE });
    check('refusal shows as error state', await stateOf(b, t.tabId), (await stateOf(b, t.tabId)).state === 'error');

    await b.press(CAPTURE, t);
    check('keyboard shortcut grants and starts capture', (await b.until(t.tabId, 'processing')).state, true);
    const grants = await b.ui.eval('chrome.permissions.getAll()');
    check('no host access is held', grants, grants.origins.length === 0);
    const dup = await b.send('start', t.tabId);
    check('duplicate start is refused', dup.error, dup.ok === false);
    check('duplicate start does not disturb the session', (await b.until(t.tabId, 'processing')).state, true);
    const raw = await b.ui.eval(`chrome.tabCapture.getMediaStreamId({ targetTabId: ${t.tabId} }).then(() => 'issued', (e) => e.message)`);
    note('Chrome itself, asked for a second id on a captured tab', raw);
    await b.send('stop', t.tabId);
    const again = await b.send('start', t.tabId);
    check('restart needs no second gesture while the grant lasts', again.ok, again.ok);
    await b.send('stop', t.tabId);

    // Popup path: opening the popup is the invocation, then a click inside it starts capture.
    const t2 = await toneTab(b, B);
    await b.press(POPUP, t2);
    await sleep(1200);
    const find = async () => (await b.targets()).find((x) => x.url === `chrome-extension://${b.id}/popup.html`);
    const popup = await find();
    check('popup opens from its shortcut', Boolean(popup), popup);
    const p = await b.attach(popup);
    await p.eval("document.getElementById('start').click()", true);
    check('popup button starts capture', (await b.until(t2.tabId, 'processing')).state, true);
    p.close();
    await b.press('Escape');
    await sleep(800);
    check('popup is closed', !(await find()), !(await find()));
    await levels(ctx, 'capture outlives the popup', { [B]: BASE });

    const page = await b.open('chrome://version');
    page.tabId = await b.tabId(page);
    await b.press(CAPTURE, page);
    await sleep(1500);
    const s = await stateOf(b, page.tabId);
    note('chrome://version after a shortcut press', { state: s.state, reason: s.reason ?? null });
  },

  // Routing: what capture alone does to ordinary output.
  async B(ctx) {
    const { launch, check } = ctx;
    const b = await launch();
    const t = await toneTab(b, A);
    await levels(ctx, 'before capture', { [A]: BASE });
    await capture(b, t);
    // Double playback would add up to 6 dB, or comb-filter to some other level.
    await levels(ctx, 'routed output matches the original, no doubling', { [A]: BASE }, 0.5);
    await b.send('stop', t.tabId);

    await b.ui.eval(`(async () => {
      const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: ${t.tabId} });
      globalThis.raw = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: id } } });
    })()`);
    await levels(ctx, 'capture without routing silences the tab', { [A]: null });
    await b.ui.eval('raw.getTracks().forEach((t) => t.stop())');
    await levels(ctx, 'stopping the track alone restores audio', { [A]: BASE });

    await capture(b, t);
    const mute = (on) => b.ui.eval(`chrome.tabs.update(${t.tabId}, { muted: ${on} }).then((t) => t.mutedInfo)`);
    check('native tab mute is on', await mute(true), true);
    await levels(ctx, 'native tab mute does NOT silence a captured tab', { [A]: BASE });
    await b.send('stop', t.tabId);
    await levels(ctx, 'the same mute applies once capture stops', { [A]: null });
    await capture(b, t);
    await levels(ctx, 'capturing an already muted tab makes it audible', { [A]: BASE });
    await mute(false);

    await t.eval('tone.volume = 0.5');
    await b.send('gain', t.tabId, { value: 0.5 });
    await levels(ctx, 'element volume and gain multiply', { [A]: db(0.25) });
  },

  // Gain accuracy, mute, repeats, restart.
  async C(ctx) {
    const { launch, check, note, rec } = ctx;
    const b = await launch();
    const t = await toneTab(b, A);
    await capture(b, t);
    for (const g of [1, 0.5, 0.25, 0.1, 1, 2]) {
      await b.send('gain', t.tabId, { value: g });
      await levels(ctx, `gain ${g}`, { [A]: db(g) }, 0.5);
    }
    const wild = await b.send('gain', t.tabId, { value: 99 });
    check('gain is clamped to 2', wild.value.gain, wild.value.gain === 2);
    await b.send('gain', t.tabId, { value: 0.5 });
    await b.send('mute', t.tabId, { value: true });
    await levels(ctx, 'mute', { [A]: null });
    await b.send('mute', t.tabId, { value: false });
    await levels(ctx, 'unmute returns to the previous gain', { [A]: db(0.5) });
    for (let i = 0; i < 100; i++) await b.send('gain', t.tabId, { value: (i % 20) / 10 });
    await b.send('gain', t.tabId, { value: 1 });
    await levels(ctx, '100 rapid changes settle correctly', { [A]: BASE });

    const ms = [];
    for (let i = 0; i < 10; i++) {
      await b.send('stop', t.tabId);
      const t0 = Date.now();
      const r = await b.send('start', t.tabId);
      if (!r.ok) throw new Error(r.error);
      ms.push(Date.now() - t0);
    }
    note('10 start times, ms, including message round trips', ms);
    await levels(ctx, 'level after 10 restarts', { [A]: BASE });
    await b.send('stop', t.tabId);
    await levels(ctx, 'restored after stop', { [A]: BASE });
    const gaps = { start: [], stop: [] };
    for (let i = 0; i < 5; i++) {
      for (const type of ['start', 'stop']) {
        gaps[type].push((await rec.around(A, () => b.send(type, t.tabId), 1200)).silentMs);
      }
    }
    note('silent time around start and stop, ms, 5 runs, 20 ms resolution', gaps);
  },

  // Restoration in every ending listed by the milestone.
  async D(ctx) {
    const { launch, check, note } = ctx;
    let b = await launch();
    let t = await toneTab(b, A);
    const quarter = async () => { await capture(b, t); await b.send('gain', t.tabId, { value: 0.25 }); };

    await quarter();
    await levels(ctx, 'captured at 25%', { [A]: db(0.25) });
    await b.press(CAPTURE, t);
    await b.until(t.tabId, 'inactive');
    await levels(ctx, 'normal stop restores', { [A]: BASE });

    await quarter();
    await t.send('Page.reload');
    await sleep(1500);
    await t.eval('tone.play()', true);
    check('reload: session state', await stateOf(b, t.tabId), (await stateOf(b, t.tabId)).state === 'processing');
    await levels(ctx, 'reload: capture and gain persist', { [A]: db(0.25) });

    for (const [name, link] of [['same-origin', 'same'], ['cross-origin', 'cross']]) {
      await t.eval(`document.getElementById('${link}').click()`, true);
      await sleep(1500);
      // A cross-origin navigation can swap the renderer, so attach again.
      const again = await b.attach((await b.targets()).find((x) => x.id === t.targetId));
      again.targetId = t.targetId; again.tabId = t.tabId; t = again;
      await t.eval('tone.play()', true);
      check(`${name} navigation: session state`, await stateOf(b, t.tabId), (await stateOf(b, t.tabId)).state === 'processing');
      await levels(ctx, `${name} navigation: capture and gain persist`, { [A]: db(0.25) });
    }
    await b.send('stop', t.tabId);
    await levels(ctx, 'stop after navigations restores', { [A]: BASE });
    const r = await b.send('start', t.tabId);
    check('cross-origin navigation ended the grant, so restart needs a new gesture', r.ok ? 'started' : r.error, r.ok === false);

    await quarter();
    await b.closeTab(t);
    await sleep(1000);
    check('tab close: session and audio document are gone',
      { sessions: (await b.snapshot()).sessions, offscreen: Boolean(await b.offscreen()) },
      (await b.snapshot()).sessions.length === 0 && !(await b.offscreen()));
    await levels(ctx, 'tab close: silent', { [A]: null });

    // The captured page crashes.
    t = await toneTab(b, A);
    await quarter();
    t.send('Page.crash').catch(() => undefined);
    await sleep(1500);
    note('captured page crash: session state', await stateOf(b, t.tabId));
    await b.press('F5', t);
    await sleep(1500);
    let again = await b.attach((await b.targets()).find((x) => x.id === t.targetId));
    await again.eval('tone.play()', true);
    await sleep(400);
    note('captured page crash, then reload: state and level', { state: (await stateOf(b, t.tabId)).state, level: await ctx.rec.levels([A]) });
    await b.send('stop', t.tabId);
    await levels(ctx, 'captured page crash: stop restores', { [A]: BASE });
    await b.closeTab(t);

    // The audio document disappears without cleanup.
    t = await toneTab(b, A);
    await quarter();
    await b.evalWorker('chrome.offscreen.closeDocument()');
    await levels(ctx, 'audio document closed abruptly: audio restored', { [A]: BASE });
    const lost = await stateOf(b, t.tabId);
    check('audio document closed abruptly: reported as interrupted', lost, lost.state === 'interrupted');
    await capture(b, t);
    await levels(ctx, 'capture can start again afterwards', { [A]: BASE });
    await b.send('stop', t.tabId);

    // Failure after Chrome has already handed over the tab's audio.
    await b.evalWorker("chrome.offscreen.createDocument({url:'offscreen.html',reasons:['USER_MEDIA'],justification:'test'})");
    await sleep(400);
    const doc = await b.attach(await b.offscreen());
    await doc.eval("globalThis.AudioContext = class { constructor() { throw new Error('Injected graph failure'); } }; 1");
    doc.close();
    const bad = await b.send('start', t.tabId);
    check('graph failure: reported', bad.error, bad.ok === false && /Injected/.test(bad.error));
    check('graph failure: error state and no leftover document',
      { state: (await stateOf(b, t.tabId)).state, offscreen: Boolean(await b.offscreen()) },
      (await stateOf(b, t.tabId)).state === 'error' && !(await b.offscreen()));
    await levels(ctx, 'graph failure: audio restored', { [A]: BASE });

    await quarter();
    b.ui.eval('chrome.runtime.reload()').catch(() => undefined);
    await sleep(2500);
    await levels(ctx, 'extension reload: audio restored', { [A]: BASE });
    await b.reopenPanel();
    check('extension reload: no stale session', (await b.snapshot()).sessions, (await b.snapshot()).sessions.length === 0);

    // The whole extension process dies: worker, audio document and UI together.
    await quarter();
    await b.attach(await b.offscreen()).then((s) => { s.send('Page.crash').catch(() => undefined); });
    await sleep(2500);
    await levels(ctx, 'extension process crash: audio restored', { [A]: BASE });
    note('extension process crash: extension contexts still running', (await b.targets()).filter((x) => x.url.includes(b.id)).map((x) => x.type));
    await b.press(CAPTURE, t);
    await sleep(2500);
    note('extension process crash: contexts after pressing the shortcut again',
      (await b.targets()).filter((x) => x.url.includes(b.id)).map((x) => `${x.type} ${x.url.split('/').pop()}`));
  },

  // Concurrent capture.
  async E(ctx) {
    const { launch, check } = ctx;
    const b = await launch();
    const t1 = await toneTab(b, A), t2 = await toneTab(b, B), t3 = await toneTab(b, C, 'http://127.0.0.1:8972');
    await levels(ctx, 'three uncaptured tabs', { [A]: BASE, [B]: BASE, [C]: BASE });
    await capture(b, t1);
    const need = await b.send('start', t2.tabId);
    check('each tab needs its own invocation', need.error, need.ok === false);
    await levels(ctx, 'a refused second tab does not disturb the first', { [A]: BASE, [B]: BASE });
    await capture(b, t2);
    await capture(b, t3);
    const snap = await b.snapshot();
    check('three sessions share one audio context', { states: snap.sessions.map((s) => s.state), context: snap.context },
      snap.sessions.filter((s) => s.state === 'processing').length === 3 && snap.context.state === 'running');
    await levels(ctx, 'three captured tabs at 100%', { [A]: BASE, [B]: BASE, [C]: BASE });
    await b.send('gain', t1.tabId, { value: 0.25 });
    await levels(ctx, 'only tab 1 lowered', { [A]: db(0.25), [B]: BASE, [C]: BASE });
    await b.send('gain', t2.tabId, { value: 0.5 });
    await b.send('mute', t3.tabId, { value: true });
    await levels(ctx, 'three different settings at once', { [A]: db(0.25), [B]: db(0.5), [C]: null });
    await t2.eval("document.getElementById('cross').click()", true);
    await sleep(1500);
    const again = await b.attach((await b.targets()).find((x) => x.id === t2.targetId));
    await again.eval('tone.play()', true);
    await levels(ctx, 'tab 2 navigates cross-origin: nobody changes', { [A]: db(0.25), [B]: db(0.5), [C]: null });
    await b.closeTab(t1);
    await sleep(600);
    await levels(ctx, 'tab 1 closes: others keep their settings', { [A]: null, [B]: db(0.5), [C]: null });
    await b.send('stop', t3.tabId);
    await levels(ctx, 'tab 3 stops: restored, tab 2 unchanged', { [B]: db(0.5), [C]: BASE });
    await b.send('stop', t2.tabId);
    await levels(ctx, 'all stopped', { [B]: BASE, [C]: BASE });
    check('audio document closes with the last session', Boolean(await b.offscreen()), !(await b.offscreen()));
    // Both requests arrive before either finishes.
    const race = await b.ui.eval(`Promise.all([1, 2, 3].map(() => chrome.runtime.sendMessage({ v: 1, target: 'worker', type: 'start', tabId: ${t3.tabId} })))`);
    check('three simultaneous starts: exactly one wins', race.map((r) => r.ok), race.filter((r) => r.ok).length === 1);
    await levels(ctx, 'race leaves correct audio', { [C]: BASE });
  },

  // Service worker idle, wake and reconciliation. No debugger is attached to the worker here.
  async F(ctx) {
    const { launch, check, note } = ctx;
    const b = await launch();
    const t = await toneTab(b, A);
    await capture(b, t);
    await b.send('gain', t.tabId, { value: 0.25 });
    await b.closeTab(b.ui); // its polling would keep the worker awake
    const t0 = Date.now();
    while ((await b.worker()) && Date.now() - t0 < 90000) await sleep(1000);
    check('worker stops by itself while a capture runs, seconds', Math.round((Date.now() - t0) / 1000), !(await b.worker()));
    check('audio document survives the worker', Boolean(await b.offscreen()), Boolean(await b.offscreen()));
    await levels(ctx, 'gain holds with no worker', { [A]: db(0.25) });
    await t.eval('tone.pause()');
    await sleep(45000);
    check('audio document survives 45 s of silence with no worker',
      { offscreen: Boolean(await b.offscreen()), worker: Boolean(await b.worker()) }, Boolean(await b.offscreen()));
    await t.eval('tone.play()', true);
    await levels(ctx, 'gain still applies after the silence', { [A]: db(0.25) });
    await b.panel();
    const s = await stateOf(b, t.tabId);
    check('woken worker recovers the true state', s, s.state === 'processing' && s.gain === 0.25);
    await b.send('gain', t.tabId, { value: 0.5 });
    await levels(ctx, 'control works after wake', { [A]: db(0.5) });

    // Audio document lost while the worker sleeps.
    await b.closeTab(b.ui);
    const t1 = Date.now();
    while ((await b.worker()) && Date.now() - t1 < 90000) await sleep(1000);
    const doc = await b.attach(await b.offscreen());
    await doc.eval('window.close()').catch(() => undefined);
    await sleep(2000);
    note('audio document after window.close() with a sleeping worker',
      { offscreen: Boolean(await b.offscreen()), workerWoken: Boolean(await b.worker()) });
    await levels(ctx, 'audio restored without any worker code', { [A]: BASE });
    await b.panel();
    const lost = await stateOf(b, t.tabId);
    check('wake reports the lost session as interrupted', lost, lost.state === 'interrupted');

    // Leak check.
    await b.press(CAPTURE, t);
    await b.until(t.tabId, 'processing');
    for (let i = 0; i < 30; i++) { await b.send('stop', t.tabId); await b.send('start', t.tabId); }
    await levels(ctx, 'level after 30 stop/start cycles', { [A]: BASE });
    await b.send('stop', t.tabId);
    check('nothing left after 30 cycles', { offscreen: Boolean(await b.offscreen()), sessions: (await b.snapshot()).sessions.length },
      !(await b.offscreen()) && (await b.snapshot()).sessions.length === 0);
    await levels(ctx, 'restored after 30 cycles', { [A]: BASE });
  },
};
