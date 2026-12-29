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
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.weba': 'audio/webm',
};
export const SITE = 'http://localhost:8981';
export const OTHER_SITE = 'http://127.0.0.1:8982';
let redirectHits = 0;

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
  if (path === '/media/clip.mkv') {
    // WebM is a subset of Matroska. Reuse the owned fixture's segment with a Matroska EBML header.
    const webm = await readFile(join(ROOT, 'media/clip.webm'));
    const headerSize = (webm[4] ?? 0) & 0x7f;
    const marker = Buffer.from([0x42, 0x82, 0x84, ...Buffer.from('webm')]);
    const at = webm.indexOf(marker);
    if (at < 5 || headerSize + 4 >= 0x7f || at + marker.length > 5 + headerSize)
      throw new Error('Unexpected WebM fixture header');
    const header = Buffer.from(webm.subarray(0, at));
    header[4] = 0x80 | (headerSize + 4);
    const data = Buffer.concat([
      header,
      Buffer.from([0x42, 0x82, 0x88]),
      Buffer.from('matroska'),
      webm.subarray(at + marker.length),
    ]);
    return { type: 'video/x-matroska', data };
  }
  const file = normalize(join(ROOT, path));
  const type = TYPES[extname(file)];
  if (!file.startsWith(ROOT) || !type) return null;
  return readFile(file).then(
    (data) => ({ type, data }),
    () => null,
  );
}

const MIB = 1024 * 1024;
/**
 * The piece of a film with this many extra megabytes that begins at `at`. It is clip.mp4 with one more box at the
 * end, which players skip. Every megabyte is different, so a lost, doubled or swapped piece changes the hash.
 */
export function bigPiece(film: Buffer, megabytes: number, at: number): Buffer {
  if (at < film.length) return film.subarray(at);
  const index = Math.floor((at - film.length) / MIB);
  const block = Buffer.alloc(MIB, 0);
  for (let i = 0; i < MIB; i += 4) block.writeUInt32LE((index * 2654435761 + i * 40503) >>> 0, i);
  if (index === 0) {
    block.writeUInt32BE(megabytes * MIB, 0);
    block.write('free', 4);
  }
  return block.subarray((at - film.length) % MIB);
}

/** Sends a large file without ever holding it. `?rate=` limits it to so many megabytes a second. */
async function big(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '/', SITE);
  const megabytes = Number(/^\/big\/(\d{1,4})\/clip\.mp4$/.exec(url.pathname)?.[1]);
  if (!megabytes) return false;
  const film = await readFile(join(ROOT, 'media/clip.mp4'));
  const size = film.length + megabytes * MIB;
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const from = Number(range?.[1] ?? 0);
  const to = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'video/mp4',
    'Content-Length': to - from + 1,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    ...(range && { 'Content-Range': `bytes ${from}-${to}/${size}` }),
  });
  if (req.method === 'HEAD') return Boolean(res.end());
  const rate = Number(url.searchParams.get('rate'));
  for (let at = from; at <= to && !res.destroyed;) {
    const piece = bigPiece(film, megabytes, at).subarray(0, to - at + 1);
    at += piece.length;
    if (!res.write(piece))
      await new Promise<void>((resolve) => {
        const go = () => {
          res.off('drain', go).off('close', go);
          resolve();
        };
        res.on('drain', go).on('close', go);
      });
    if (rate && !range) await new Promise((resolve) => setTimeout(resolve, 1000 / rate));
  }
  res.end();
  return true;
}

/** Addresses that misbehave in one way each. A player can load every one; saving is what goes wrong. */
async function misbehave(path: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const match =
    /^\/(moved|moved-here|liar|masked|oversize|gone|refused|slow|endless|cut|hanging|signed-in)\/([\w-]+\.(mp4|webm))$/.exec(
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
    case 'hanging':
      // Leave the connection open until the client aborts its request, without sending headers.
      break;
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
      res.writeHead(200, { ...head, 'Content-Length': 3 * 1024 ** 3 }).end(data);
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
  const path = new URL(req.url ?? '/', SITE).pathname;
  if (path === '/cors/redirect-hits') {
    res
      .writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
      .end(String(redirectHits));
    return;
  }
  if (path === '/cors/redirect-target/clip.webm') {
    redirectHits++;
    req.url = '/media/clip.webm';
  }
  const cors = /^\/cors\/(split|deny|redirect)\/clip\.webm$/.exec(path);
  if (cors) {
    // Let the player load independently of whether an anonymous full-file request is allowed.
    if (req.headers['sec-fetch-dest'] === 'video' || req.headers.range) {
      res.setHeader('Access-Control-Allow-Origin', SITE);
      req.url = '/media/clip.webm';
    } else {
      if (cors[1] !== 'deny') res.setHeader('Access-Control-Allow-Origin', SITE);
      if (req.headers.cookie || req.headers.authorization || req.headers.referer) {
        res.writeHead(403).end();
      } else if (cors[1] === 'redirect') {
        res.writeHead(302, { Location: `${SITE}/cors/redirect-target/clip.webm` }).end();
      } else {
        const movie = await readFile(join(ROOT, 'media/clip.webm'));
        res.writeHead(200, { 'Content-Type': 'video/webm', 'Content-Length': movie.length });
        res.write(movie.subarray(0, 3));
        await new Promise((resolve) => setTimeout(resolve, 400));
        res.write(movie.subarray(3, 6));
        await new Promise((resolve) => setTimeout(resolve, 400));
        res.end(movie.subarray(6));
      }
      return;
    }
  }
  if (await big(req, res)) return;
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
    res.writeHead(200, { ...head, 'Content-Length': data.length }).end(req.method === 'HEAD' ? '' : data);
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
