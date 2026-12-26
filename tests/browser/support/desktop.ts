// Prepares what the browser tests need: a built extension, a silent speaker that can be recorded, a screen,
// a window manager so key presses reach Chrome, and the fixture sites.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startFixtures } from '../../fixtures/server.ts';

export const SPEAKER = 'alloy_test';
const BUILD = resolve(import.meta.dirname, '../../../dist');
export const DIST = process.env.ALLOY_TEST_DIST ?? BUILD;

export function run(command: string, args: string[]): string {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function attempt(command: string, args: string[]): string | null {
  try {
    return run(command, args);
  } catch {
    return null;
  }
}

export default async function setup(): Promise<() => void> {
  if (!existsSync(join(BUILD, 'manifest.json'))) throw new Error('Run npm run build first.');
  const snapshot = mkdtempSync(join(tmpdir(), 'alloy-browser-build-'));
  try {
    cpSync(BUILD, snapshot, { recursive: true });
    process.env.ALLOY_TEST_DIST = snapshot;
    const teardown = await setupPlatform();
    return () => {
      teardown();
      rmSync(snapshot, { recursive: true, force: true, maxRetries: 5 });
    };
  } catch (error) {
    rmSync(snapshot, { recursive: true, force: true, maxRetries: 5 });
    throw error;
  }
}

async function setupPlatform(): Promise<() => void> {
  if (process.env.ALLOY_BROWSER_SUITE === 'real') return () => undefined;
  if (process.platform !== 'linux' || (process.env.ALLOY_BROWSER_SUITE ?? 'linux') !== 'linux') {
    const servers = await startFixtures();
    return () => {
      for (const server of servers) server.close();
    };
  }
  const missing = ['pulseaudio', 'pactl', 'parec', 'Xvfb', 'openbox', 'xdotool'].filter(
    (t) => !attempt('which', [t]),
  );
  if (missing.length > 0) throw new Error(`Install ${missing.join(', ')}. See docs/TESTING.md.`);

  if (attempt('pactl', ['info']) === null) {
    attempt('pulseaudio', ['--start', '--exit-idle-time=-1']);
    await sleep(1500);
  }
  if (!run('pactl', ['list', 'short', 'sinks']).includes(SPEAKER)) {
    run('pactl', ['load-module', 'module-null-sink', `sink_name=${SPEAKER}`, 'rate=48000', 'channels=2']);
  }
  // Some Chrome wrappers change HOME, which is where the client would look for these.
  const server = /Server String: (.+)/.exec(run('pactl', ['info']))?.[1] ?? '';
  process.env.PULSE_SERVER = server.replace(/^\//, 'unix:/');
  process.env.PULSE_COOKIE = join(homedir(), '.config/pulse/cookie');
  process.env.PULSE_SINK = SPEAKER;
  process.env.DISPLAY = ':96';

  const children: ChildProcess[] = [];
  const background = (command: string, args: string[]) =>
    children.push(spawn(command, args, { stdio: 'ignore' }));
  background('Xvfb', [':96', '-screen', '0', '1400x1000x24']);
  for (let i = 0; i < 40 && attempt('xdotool', ['getdisplaygeometry']) === null; i++) await sleep(250);
  background('openbox', []);
  const servers = await startFixtures();
  return () => {
    for (const s of servers) s.close();
    for (const c of children) c.kill();
  };
}
