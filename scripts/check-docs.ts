// Checks that every local link and anchor in the docs resolves, and that no feature ID went missing.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const FEATURES = 171;
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.md'], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .filter((f) => existsSync(f));
const slug = (heading: string) =>
  heading
    .replace(/^#+\s*/, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\- ]/gu, '')
    .trimEnd()
    .replaceAll(' ', '-');
const prose = (file: string) => readFileSync(file, 'utf8').replace(/^```[\s\S]*?^```/gm, '');
const anchors = new Map(
  files.map((f) => [f, new Set((prose(f).match(/^#{1,6} .+$/gm) ?? []).map((h) => slug(h)))]),
);

const problems: string[] = [];
let links = 0;
for (const file of files) {
  for (const [, url = ''] of prose(file).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?|mailto):/.test(url)) continue;
    links++;
    const [path = '', anchor] = url.split('#');
    const target = path ? normalize(join(dirname(file), path)) : file;
    if (!existsSync(target)) problems.push(`${file}: missing file ${url}`);
    else if (anchor && anchors.has(target) && !anchors.get(target)?.has(anchor)) {
      problems.push(`${file}: missing heading ${url}`);
    }
  }
}

const ids = [...readFileSync('docs/FEATURES.md', 'utf8').matchAll(/^\| ([A-Z]{2,4}-\d{3}) \|/gm)].map(
  (m) => m[1],
);
if (ids.length !== FEATURES || new Set(ids).size !== FEATURES) {
  problems.push(`docs/FEATURES.md: expected ${FEATURES} unique feature IDs, found ${new Set(ids).size}`);
}

for (const p of problems) console.error(p);
console.log(`${links} local links and ${ids.length} feature IDs checked, ${problems.length} problem(s)`);
process.exitCode = problems.length > 0 ? 1 : 0;
