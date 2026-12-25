import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { extname, join, normalize, sep } from 'node:path';
const root = join(import.meta.dirname, 'public'), port = +process.env.PORT || 5180;
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.wasm':'application/wasm' };
const job = { running: false, text: '' };

const raw = f => join(import.meta.dirname, 'raw', f), RECENT = 11;
/* your own games: GET gives the mistakes from the most recent games, POST {user, token} looks for new games */
async function mine(q, s) {
  const json = (code, o) => { s.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); s.end(JSON.stringify(o)); };
  if (q.method === 'POST') {
    if (q.headers['x-chess-trainer'] !== '1') return json(403, {});   // other websites cannot send this header
    let body = ''; for await (const c of q) if ((body += c).length > 500) return json(413, {});
    let user, token; try { ({ user, token } = JSON.parse(body)); } catch {}
    if (!/^[\w-]{2,30}$/.test(user || '')) return json(400, { error: 'That is not a valid username.' });
    if (token) { if (!/^lip_\w{10,80}$/.test(token)) return json(400, { error: 'That does not look like a Lichess token. It starts with lip_.' }); await writeFile(raw('lichess-token'), token, { mode: 0o600 }); }
    if (!existsSync(raw('lichess-token'))) return json(400, { error: 'Lichess needs a token first.' });
    if (!job.running) {
      job.running = true; job.text = 'Fetching games'; let err = '';
      const p = spawn(process.execPath, ['tools/my-games.mjs', user, String(RECENT)], { cwd: import.meta.dirname });
      p.stdout.on('data', d => { job.text = String(d).trim().split('\n').pop(); }); p.stderr.on('data', d => { err += d; });
      p.on('close', c => { job.running = false; if (c) { job.text = 'Failed: ' + (err.match(/Error: (.*)/)?.[1] || 'see the terminal'); console.error(err); } });
    }
    return json(202, job);
  }
  let db = { user: '', games: {}, items: [] }; try { db = JSON.parse(await readFile(raw('my-games-lichess.json'))); } catch {}
  const recent = Object.entries(db.games).sort((a, b) => b[1].date - a[1].date).slice(0, RECENT).map(g => g[0]);
  json(200, { user: db.user, games: recent.length, items: db.items.filter(i => recent.includes(i.url)), job, hasToken: existsSync(raw('lichess-token')) });
}
createServer(async (q, s) => {
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(q.headers.host || '')) throw 0;
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (p === '/api/mine') return await mine(q, s);
    const f = normalize(join(root, p === '/' ? 'index.html' : p));
    if (!f.startsWith(root + sep)) throw 0;
    const b = await readFile(f); s.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', 'cache-control':'no-cache' }); s.end(b);
  } catch { if (!s.headersSent) s.writeHead(404); s.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Chess trainer: http://localhost:${port}`));
