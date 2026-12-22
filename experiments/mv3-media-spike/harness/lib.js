// Drives a real, headed Chrome on Linux and records its actual audio output.
// Uses raw DevTools targets, not Playwright: Playwright attaches to every service worker, and an
// attached debugger keeps the worker alive, which would invalidate the idle experiments.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EXTENSION = fileURLToPath(new URL('../extension', import.meta.url));
const RATE = 48000;
const DISPLAY = process.env.SPIKE_DISPLAY ?? ':97';
const env = { ...process.env, DISPLAY, PULSE_SINK: 'alloy' };
const children = [];

const run = (cmd, args) => execFileSync(cmd, args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quiet = (cmd, args) => { try { return run(cmd, args); } catch { return null; } };
function background(cmd, args, opts = {}) {
  const p = spawn(cmd, args, { env, stdio: 'ignore', ...opts });
  children.push(p);
  return p;
}

export async function prepareDesktop() {
  if (quiet('pactl', ['info']) === null) {
    quiet('pulseaudio', ['--start', '--exit-idle-time=-1']);
    await sleep(1500);
  }
  if (!quiet('pactl', ['list', 'short', 'sinks'])?.includes('\talloy\t')) {
    run('pactl', ['load-module', 'module-null-sink', 'sink_name=alloy', `rate=${RATE}`, 'channels=2']);
  }
  // Some Chrome wrappers change HOME, which is where the client looks for the audio server.
  env.PULSE_SERVER = /Server String: (.+)/.exec(run('pactl', ['info']))[1].replace(/^\//, 'unix:/');
  env.PULSE_COOKIE = join(process.env.HOME ?? '/root', '.config/pulse/cookie');
  background('Xvfb', [DISPLAY, '-screen', '0', '1280x900x24']);
  for (let i = 0; i < 40 && quiet('xdotool', ['getdisplaygeometry']) === null; i++) await sleep(250);
  background('openbox', []);
  await sleep(500);
}

/** Keeps the last 40 s of what the output device received. */
export class Recorder {
  constructor() {
    this.chunks = [];
    this.bytes = 0;
    this.p = spawn('parec', ['-d', 'alloy.monitor', '--format=s16le', `--rate=${RATE}`, '--channels=1', '--latency-msec=20'], { env });
    children.push(this.p);
    this.p.stdout.on('data', (d) => {
      this.chunks.push({ at: Date.now(), d });
      this.bytes += d.length;
      while (this.bytes > RATE * 2 * 40) this.bytes -= this.chunks.shift().d.length;
    });
  }

  since(from) {
    const b = Buffer.concat(this.chunks.filter((c) => c.at >= from).map((c) => c.d));
    return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)));
  }

  /** Level of each tone in dBFS (sine peak) over the next `ms`. */
  async levels(hz, ms = 1000) {
    const from = Date.now();
    await sleep(ms + 60);
    const pcm = this.since(from);
    return Object.fromEntries(hz.map((f) => [f, steadyLevel(pcm, f)]));
  }

  /** Runs an action and returns one level per 20 ms across it, for finding gaps. */
  async around(hz, action, after = 2000) {
    const from = Date.now();
    await sleep(500);
    const result = await action();
    const doneAt = Date.now() - from;
    await sleep(after);
    const pcm = this.since(from);
    const n = RATE / 50;
    const frames = [];
    for (let i = 0; i + n <= pcm.length; i += n) frames.push(level(pcm.subarray(i, i + n), hz));
    return { result, doneAt, frames, silentMs: frames.filter((l) => l < -50).length * 20 };
  }
}

export function level(pcm, hz) {
  if (!pcm.length) return -120;
  let re = 0, im = 0;
  const w = (2 * Math.PI * hz) / RATE;
  for (let i = 0; i < pcm.length; i++) { re += pcm[i] * Math.cos(w * i); im += pcm[i] * Math.sin(w * i); }
  const amp = (2 * Math.hypot(re, im)) / pcm.length / 32768;
  return Math.max(-120, Math.round(200 * Math.log10(amp + 1e-9)) / 10);
}

/** Median of 50 ms windowed frames. A looping file jumps phase when it wraps, which would ruin one long measurement. */
export function steadyLevel(pcm, hz) {
  const n = RATE / 20;
  const out = [];
  for (let i = 0; i + n <= pcm.length; i += n) {
    let re = 0, im = 0;
    const w = (2 * Math.PI * hz) / RATE;
    for (let k = 0; k < n; k++) {
      const x = pcm[i + k] * (1 - Math.cos((2 * Math.PI * k) / n));
      re += x * Math.cos(w * k); im += x * Math.sin(w * k);
    }
    out.push(Math.max(-120, 20 * Math.log10((2 * Math.hypot(re, im)) / n / 32768 + 1e-9)));
  }
  return Math.round((out.sort((a, b) => a - b)[out.length >> 1] ?? -120) * 10) / 10;
}

class Session {
  static async open(url) {
    const s = new Session();
    s.ws = new WebSocket(url);
    s.id = 0;
    s.waiting = new Map();
    s.events = [];
    s.ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (!m.id) { s.events.push(m); return; }
      const w = s.waiting.get(m.id);
      s.waiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
    };
    s.ws.onclose = () => { for (const w of s.waiting.values()) w.reject(new Error('Target closed')); s.waiting.clear(); };
    await new Promise((resolve, reject) => { s.ws.onopen = resolve; s.ws.onerror = () => reject(new Error('Cannot attach')); });
    return s;
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.waiting.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, userGesture = false) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  close() { this.ws.close(); }
}

export class Browser {
  /** @param {{hosts?: boolean}} o hosts: test copy of the extension that already has the host grants */
  static async launch({ hosts = false } = {}) {
    const b = new Browser();
    b.dir = mkdtempSync(join(tmpdir(), 'alloy-spike-'));
    let ext = EXTENSION;
    if (hosts) {
      ext = join(b.dir, 'ext');
      cpSync(EXTENSION, ext, { recursive: true });
      const m = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
      m.host_permissions = m.optional_host_permissions;
      delete m.optional_host_permissions;
      writeFileSync(join(ext, 'manifest.json'), JSON.stringify(m));
    }
    const chrome = process.env.CHROME ?? 'google-chrome';
    b.args = [`--user-data-dir=${join(b.dir, 'profile')}`, '--remote-debugging-port=9333', `--load-extension=${ext}`,
      `--disable-extensions-except=${ext}`, '--no-first-run', '--no-default-browser-check', '--window-size=1100,800',
      '--proxy-server=direct://', 'about:blank'];
    b.proc = background(chrome, b.args, { detached: true });
    for (let i = 0; i < 60 && !b.version; i++) {
      await sleep(250);
      b.version = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json()).catch(() => null);
    }
    if (!b.version) throw new Error('Chrome did not start');
    b.root = await Session.open(b.version.webSocketDebuggerUrl);
    for (let i = 0; i < 40 && !b.id; i++) {
      await sleep(250);
      b.id = (await b.targets()).find((t) => t.type === 'service_worker' && t.url.endsWith('/worker.js'))?.url.split('/')[2];
    }
    if (!b.id) throw new Error('Extension did not load');
    await b.prepareProfile();
    return b;
  }

  /** Chrome ignores suggested_key for command-line extensions. This is what chrome://extensions/shortcuts calls. */
  async prepareProfile() {
    const page = await this.open('chrome://extensions/shortcuts');
    // Without Developer mode Chrome disables an unpacked extension as soon as it reloads.
    await page.eval('chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })');
    for (const [name, key] of [['_execute_action', 'A'], ['toggle-capture', 'C'], ['toggle-pip', 'P']]) {
      await page.eval(`chrome.developerPrivate.updateExtensionCommand({extensionId:'${this.id}',commandName:'${name}',keybinding:'Alt+Shift+${key}'})`);
    }
    await this.closeTab(page);
  }

  targets() { return fetch('http://127.0.0.1:9333/json/list').then((r) => r.json()); }

  /** The extension's debug page in its own tab. It only sends the messages a user's click would send. */
  async panel() {
    const t = await this.open(`chrome-extension://${this.id}/popup.html?tabId=-1`);
    this.ui = t;
    return t;
  }

  async open(url) {
    const { targetId } = await this.root.send('Target.createTarget', { url });
    await sleep(700);
    const s = await Session.open(`ws://127.0.0.1:9333/devtools/page/${targetId}`);
    s.targetId = targetId;
    return s;
  }

  async activate(tab) {
    await this.root.send('Target.activateTarget', { targetId: tab.targetId });
    await sleep(400);
  }

  async closeTab(tab) { await this.root.send('Target.closeTarget', { targetId: tab.targetId }); }

  /** A real key press through the X server, so Chrome sees genuine user input. */
  async press(keys, tab) {
    if (tab) await this.activate(tab);
    run('xdotool', ['key', '--clearmodifiers', keys]);
  }

  /** Sends a message exactly as the popup does. */
  send(type, tabId, extra = {}) {
    return this.ui.eval(`chrome.runtime.sendMessage(${JSON.stringify({ v: 1, target: 'worker', type, tabId, ...extra })})`);
  }

  async snapshot() { return (await this.send('snapshot', -1)).value; }

  async tabId(tab) {
    // Without host access Chrome hides tab URLs, so find the tab by making it active.
    await this.activate(tab);
    return this.ui.eval('chrome.tabs.query({active:true,lastFocusedWindow:true}).then((t) => t[0].id)');
  }

  async until(tabId, state, ms = 6000) {
    const end = Date.now() + ms;
    let s;
    do {
      s = (await this.snapshot()).sessions.find((x) => x.tabId === tabId);
      if ((s?.state ?? 'inactive') === state) return s ?? { tabId, state };
      await sleep(100);
    } while (Date.now() < end);
    throw new Error(`Tab ${tabId} is ${s?.state ?? 'inactive'} (${s?.reason ?? ''}), expected ${state}`);
  }

  /** Opens a fixture, starts it playing with a simulated click, and returns the session and tab id. */
  async fixture(path, play, origin = 'http://localhost:8971') {
    const t = await this.open(`${origin}/${path}`);
    if (play) await t.eval(play, true);
    t.tabId = await this.tabId(t);
    return t;
  }

  worker() { return this.targets().then((l) => l.find((t) => t.type === 'service_worker' && t.url.includes(this.id))); }
  offscreen() { return this.targets().then((l) => l.find((t) => t.url === `chrome-extension://${this.id}/offscreen.html`)); }

  async evalWorker(expression) {
    const t = await this.worker();
    if (!t) throw new Error('Worker is not running');
    const s = await Session.open(t.webSocketDebuggerUrl);
    try { return await s.eval(expression); } finally { s.close(); }
  }

  async attach(target) { return Session.open(target.webSocketDebuggerUrl); }

  /** Reopens the control page, for example after the extension reloaded. */
  async reopenPanel() { this.ui.close(); return this.panel(); }

  async close() {
    await this.root.send('Browser.close').catch(() => undefined);
    await sleep(800);
    try { process.kill(-this.proc.pid, 'SIGKILL'); } catch { /* already gone */ }
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 });
  }

  /** CPU seconds and resident memory for every process of this browser. */
  usage() {
    const profile = join(this.dir, 'profile');
    const all = readdirSync('/proc').filter((p) => /^\d+$/.test(p)).flatMap((pid) => {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
        const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
        return [{ pid, ppid: f[1], cpu: (Number(f[11]) + Number(f[12])) / 100,
          pss: 0, cmd: readFileSync(`/proc/${pid}/cmdline`, 'utf8') }];
      } catch { return []; }
    });
    const mine = new Set(all.filter((p) => p.cmd.includes(profile)).map((p) => p.pid));
    for (let grew = true; grew;) {
      grew = false;
      for (const p of all) if (!mine.has(p.pid) && mine.has(p.ppid)) { mine.add(p.pid); grew = true; }
    }
    let cpu = 0, kb = 0;
    for (const p of all.filter((x) => mine.has(x.pid))) {
      cpu += p.cpu;
      try { kb += Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${p.pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0); } catch { /* exited */ }
    }
    return { cpu, mb: Math.round(kb / 1024), processes: mine.size };
  }
}

export function cleanup() {
  for (const p of children) if (p.exitCode === null) p.kill('SIGTERM'); // lets Xvfb remove its lock file
}

export const chromeExists = () => Boolean(process.env.CHROME ? existsSync(process.env.CHROME) : quiet('which', ['google-chrome']));
