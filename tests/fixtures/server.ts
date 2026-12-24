// Owned media on two origins. Tones are generated, so no third-party media is stored in the repository.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = import.meta.dirname;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.vtt': 'text/vtt',
};
export const SITE = 'http://localhost:8981';
export const OTHER_SITE = 'http://127.0.0.1:8982';

/** Mono 16-bit sine at -20 dBFS, a whole number of cycles long so that it loops cleanly. */
function tone(hz: number, seconds: number, rate = 48_000): Buffer {
  const samples = seconds * rate;
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    b.writeInt16LE(Math.round(3277 * Math.sin((2 * Math.PI * hz * i) / rate)), 44 + i * 2);
  }
  return b;
}

async function find(path: string): Promise<{ type: string; data: Buffer } | null> {
  const wav = /^\/tone-(\d{2,5})-(\d{1,3})\.wav$/.exec(path);
  if (wav) return { type: 'audio/wav', data: tone(Number(wav[1]), Number(wav[2])) };
  const file = normalize(join(ROOT, path));
  const type = TYPES[extname(file)];
  if (!file.startsWith(ROOT) || !type) return null;
  return readFile(file).then(
    (data) => ({ type, data }),
    () => null,
  );
}

/** Addresses that misbehave in one way each. A player can load every one; saving is what goes wrong. */
async function misbehave(path: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const match =
    /^\/(moved|moved-here|liar|masked|oversize|gone|refused|slow|endless|cut|signed-in)\/([\w-]+\.(mp4|webm))$/.exec(
      path,
    );
  if (!match) return false;
  const [, how, name] = match;
  if (how === 'signed-in') {
    if (req.headers.cookie?.includes('alloy_fixture=synthetic')) {
      req.url = `/media/${name}`;
      return false;
    }
    res.writeHead(403).end();
    return true;
  }
  // Chrome's player asks for ranges and its download manager does not, which is how these tell them apart.
  const saving = req.headers.range === undefined;
  if (!saving) {
    req.url = `/media/${name}`;
    return false;
  }
  const data = await readFile(join(ROOT, 'media', name ?? ''));
  const head = { 'Content-Type': TYPES[extname(name ?? '')], 'Cache-Control': 'no-store' };
  switch (how) {
    case 'moved':
      res.writeHead(302, { Location: `${OTHER_SITE}/media/${name}` }).end();
      break;
    case 'moved-here':
      res.writeHead(302, { Location: `/media/${name}` }).end();
      break;
    case 'liar':
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>Please sign in');
      break;
    case 'masked':
      res.writeHead(200, head).end('Not an MP4 or WebM container');
      break;
    case 'oversize':
      res.writeHead(200, { ...head, 'Content-Length': 100 * 1024 * 1024 }).end(data);
      break;
    case 'gone':
      res.writeHead(404).end();
      break;
    case 'refused':
      res.writeHead(403).end();
      break;
    case 'cut':
      res.writeHead(200, { ...head, 'Content-Length': data.length });
      res.write(data.subarray(0, 2000), () => setTimeout(() => res.destroy(), 200));
      break;
    default: {
      // Ten steps of 300 ms, with or without saying how much is coming.
      res.writeHead(200, { ...head, ...(how === 'slow' && { 'Content-Length': data.length }) });
      const step = Math.ceil(data.length / 10);
      for (let at = 0; at < data.length && !res.destroyed; at += step) {
        res.write(data.subarray(at, at + step));
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      res.end();
    }
  }
  return true;
}

async function respond(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (await misbehave(new URL(req.url ?? '/', SITE).pathname, req, res)) return;
  const found = await find(new URL(req.url ?? '/', SITE).pathname);
  if (!found) {
    res.writeHead(404).end();
    return;
  }
  const { type, data } = found;
  const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  // Chrome treats media as not seekable unless the server supports ranges.
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  if (!range) {
    res.writeHead(200, { ...head, 'Content-Length': data.length }).end(data);
    return;
  }
  const from = Number(range[1]);
  const to = Math.min(range[2] ? Number(range[2]) : data.length - 1, data.length - 1);
  const length = to - from + 1;
  res.writeHead(206, {
    ...head,
    'Content-Range': `bytes ${from}-${to}/${data.length}`,
    'Content-Length': length,
  });
  res.end(data.subarray(from, to + 1));
}

export function startFixtures(): Promise<Server[]> {
  return Promise.all(
    [8981, 8982].map(
      (port) =>
        new Promise<Server>((resolve, reject) => {
          const server = createServer((req, res) => void respond(req, res));
          server.once('error', reject);
          server.listen(port, '127.0.0.1', () => resolve(server));
        }),
    ),
  );
}

if (process.argv[1] === import.meta.filename) {
  await startFixtures();
  process.stdout.write(`Fixtures on ${SITE}/tone.html and ${OTHER_SITE}/tone.html\n`);
}
