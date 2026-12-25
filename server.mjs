import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
const root = join(import.meta.dirname, 'public'), port = +process.env.PORT || 5180;
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.wasm':'application/wasm' };
createServer(async (q, s) => {
  try {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    const f = normalize(join(root, p === '/' ? 'index.html' : p));
    if (!f.startsWith(root + sep)) throw 0;
    const b = await readFile(f); s.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', 'cache-control':'no-cache' }); s.end(b);
  } catch { s.writeHead(404); s.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Chess trainer: http://localhost:${port}`));
