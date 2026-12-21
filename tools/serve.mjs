// Serves docs/ the way GitHub Pages will: under /cadence/, with docs/404.html
// for any address that has no file.
//
//   node tools/serve.mjs [port]      then open http://localhost:4173/cadence/

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const BASE = '/cadence/';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml'
};

export function serve(port = 4173, log = () => {}) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/cadence') {
      res.writeHead(301, { location: BASE });
      return res.end();
    }
    let file = null;
    if (rel.startsWith(BASE)) {
      rel = rel.slice(BASE.length);
      const candidate = path.resolve(docs, rel.endsWith('/') || rel === '' ? path.join(rel, 'index.html') : rel);
      if (candidate.startsWith(docs) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) file = candidate;
    }
    const status = file ? 200 : 404;
    file ??= path.join(docs, '404.html');
    const body = fs.readFileSync(file);
    const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
    const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (status === 200 && range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
      res.writeHead(206, { 'content-type': type, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${body.length}`, 'accept-ranges': 'bytes' });
      log(206, url.pathname, end - start + 1);
      return res.end(req.method === 'HEAD' ? undefined : body.subarray(start, end + 1));
    }
    res.writeHead(status, { 'content-type': type, 'content-length': body.length, 'accept-ranges': 'bytes', 'cache-control': 'no-cache' });
    log(status, url.pathname, body.length);
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.argv[2] ?? 4173);
  await serve(port, (s, p) => console.log(s, p));
  console.log(`http://localhost:${port}${BASE}`);
}
