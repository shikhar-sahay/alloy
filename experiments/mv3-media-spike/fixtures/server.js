// Serves owned fixtures on two origins: http://localhost:8971 and http://127.0.0.1:8972.
// Tones are generated here, so no third-party media is stored in the repository.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webm': 'video/webm', '.vtt': 'text/vtt' };
export const PORTS = [8971, 8972];

/** Mono 16-bit sine at -20 dBFS. The length is a whole number of cycles, so looping is seamless. */
export function tone(hz, seconds, rate = 48000) {
  const samples = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE(Math.round(3277 * Math.sin((2 * Math.PI * hz * i) / rate)), 44 + i * 2);
  return b;
}

async function body(path) {
  const m = /^\/tone-(\d{2,5})-(\d{1,3})\.wav$/.exec(path);
  if (m) return { type: 'audio/wav', data: tone(Number(m[1]), Number(m[2])) };
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
  if (!file.startsWith(ROOT) || !TYPES[extname(file)]) return null;
  try {
    return { type: TYPES[extname(file)], data: await readFile(file) };
  } catch {
    return null;
  }
}

async function onRequest(req, res) {
  const found = await body(new URL(req.url, 'http://x').pathname);
  if (!found) return res.writeHead(404).end('Not found');
  const { type, data } = found;
  const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  // Without range support Chrome treats media as not seekable.
  const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  if (!r) return res.writeHead(200, { ...head, 'Content-Length': data.length }).end(data);
  const from = Number(r[1]);
  const to = Math.min(r[2] ? Number(r[2]) : data.length - 1, data.length - 1);
  if (from > to) return res.writeHead(416, { 'Content-Range': `bytes */${data.length}` }).end();
  res.writeHead(206, { ...head, 'Content-Range': `bytes ${from}-${to}/${data.length}`, 'Content-Length': to - from + 1 });
  return res.end(data.subarray(from, to + 1));
}

export function serve() {
  return Promise.all(PORTS.map((port) => new Promise((resolve, reject) => {
    const s = createServer((q, r) => void onRequest(q, r).catch(() => r.writeHead(500).end()));
    s.once('error', reject);
    s.listen(port, '127.0.0.1', () => resolve(s));
  })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await serve();
  console.log('Fixtures: http://localhost:8971/ (second origin: http://127.0.0.1:8972/). Ctrl+C stops them.');
}
