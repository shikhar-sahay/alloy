// Runs the browser experiments and writes results/latest.json.
//   node harness/run.js            all groups
//   node harness/run.js A B D      selected groups
// A check records what was observed. `expect` marks what the finding relies on, so a rerun on another
// Chrome version fails loudly if behavior changed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, release } from 'node:os';
import { fileURLToPath } from 'node:url';
import { serve } from '../fixtures/server.js';
import { Browser, Recorder, chromeExists, cleanup, prepareDesktop } from './lib.js';
import { groups } from './experiments.js';

if (process.platform !== 'linux' || !chromeExists()) {
  console.error('The automated harness needs Linux with Chrome for Testing or Chromium. Use the manual steps in README.md elsewhere.');
  process.exit(2);
}

const wanted = process.argv.slice(2);
const names = Object.keys(groups).filter((g) => wanted.length === 0 || wanted.includes(g));
const file = fileURLToPath(new URL('../results/latest.json', import.meta.url));
mkdirSync(fileURLToPath(new URL('../results/', import.meta.url)), { recursive: true });
let out = { results: {} };
try { if (wanted.length) out = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first run */ }

let failed = 0;
const servers = await serve();
try {
  await prepareDesktop();
  const rec = new Recorder();
  for (const name of names) {
    const rows = [];
    const check = (id, observed, pass) => {
      if (!pass) failed++;
      rows.push({ id, pass: Boolean(pass), observed });
      console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} ${id}  ${JSON.stringify(observed)}`);
    };
    const note = (id, observed) => {
      rows.push({ id, observed });
      console.log(`note ${name} ${id}  ${JSON.stringify(observed)}`);
    };
    const browsers = [];
    // One browser at a time: they share a debugging port.
    const launch = async (o) => {
      await browsers.at(-1)?.close();
      const b = await Browser.launch(o);
      browsers.push(b);
      await b.panel();
      return b;
    };
    try {
      await groups[name]({ launch, rec, check, note });
    } catch (e) {
      check('completed', e instanceof Error ? e.stack : String(e), false);
    }
    out.environment = {
      date: new Date().toISOString(), browser: browsers[0]?.version.Browser, os: `Linux ${release()}`,
      cpu: `${cpus().length} x ${cpus()[0].model}`, output: 'PulseAudio null sink, 48 kHz, recorded from its monitor',
    };
    await browsers.at(-1)?.close();
    out.results[name] = rows;
    writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  }
} finally {
  servers.forEach((s) => s.close());
  cleanup();
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
