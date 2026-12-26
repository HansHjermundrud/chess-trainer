// Builds public/data/openings.json from real games: what people around your level play, and which popular moves are mistakes.
// 1. Get games (free, no login; about 10 minutes for this much):
//    curl -s -r 0-2600000000 https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst | zstd -dc | node tools/filter-games.mjs raw/op/games.txt
// 2. node tools/openings-data.mjs raw/op/games.txt [more files]
import { createInterface } from 'node:readline';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Chess } from '../public/vendor/chess.js';
import { COURSES } from '../public/openings/index.js';
import { pool, win } from './engine.mjs';
const PLIES = 18, KEEP = 12, OUT = 'public/data/openings.json', CACHE = 'raw/op/mistakes-checked.json';
const key = fen => fen.split(' ').slice(0, 4).join(' '), uci = m => ({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });

/* games -> tree of move sequences with counts */
const root = { n: 0, k: new Map() }; let total = 0;
for (const f of process.argv.slice(2)) for await (const l of createInterface({ input: createReadStream(f) })) {
  total++; let at = root; at.n++;
  for (const s of l.split(' ').slice(1, PLIES + 1)) { let c = at.k.get(s); if (!c) at.k.set(s, c = { n: 0, k: new Map() }); c.n++; at = c; }
}
if (!total) throw Error('Usage: node tools/openings-data.mjs <games file> ...');
/* the same position can be reached in several orders, so join them by position */
const starts = new Map(COURSES.map(c => { const g = new Chess(); c.start.split(' ').forEach(m => g.move(m)); return [key(g.fen()), c.id]; })), pos = new Map(), reached = {}, g = new Chess();
(function walk(at, ply, inside) {
  const k = key(g.fen()), here = starts.get(k);
  if (here && !inside.includes(here)) { reached[here] = (reached[here] || 0) + at.n; inside = [...inside, here]; }
  let p = pos.get(k); if (!p) pos.set(k, p = { fen: g.fen(), n: 0, m: {}, c: new Set(), ply }); p.n += at.n; inside.forEach(c => p.c.add(c));
  for (const [s, c] of at.k) { p.m[s] = (p.m[s] || 0) + c.n; if (c.n < KEEP) continue; try { g.move(s); } catch { continue; } walk(c, ply + 1, inside); g.undo(); }
})(root, 0, []);
const tree = {};
for (const [k, p] of pos) if (p.n >= 60) { const m = Object.entries(p.m).filter(([, n]) => n >= Math.max(3, p.n * .01)).sort((a, b) => b[1] - a[1]); if (m.length) tree[k] = [p.n, Object.fromEntries(m)]; }
console.log(`${total} games, ${Object.keys(tree).length} positions`);

/* popular moves that are mistakes: at least 1 in 14 plays it, and it costs 10 or more points of winning chances (at least 150 games, or 50 outside 1...e5, which has far more games than the rest) */
const cand = [];
for (const p of pos.values()) if (p.c.size && p.ply >= 3) for (const [s, n] of Object.entries(p.m)) if (n >= (p.c.has('e5') ? 150 : 50) && n / p.n >= .07) { const h = new Chess(p.fen); let mv; try { mv = h.move(s); } catch { continue; } if (!h.isGameOver()) cand.push({ fen: p.fen, after: h.fen(), san: s, lan: mv.lan, cap: mv.captured ? mv.to : null, n, of: p.n, c: [...p.c], side: h.turn() }); }
const at = x => `${key(x.fen)} ${x.san}`;   // the same position can come from different moves, so the move is part of the key
const seen = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE)) : {}, todo = cand.filter(x => !(at(x) in seen)); console.log(`${cand.length} popular moves, ${todo.length} to check`);
let done = 0;
await pool(todo, async (e, x) => {
  let r = null, a = (await e.search(x.fen, 30000))[0], b = (await e.search(x.after, 30000))[0];
  if (win(a.cp) - (100 - win(b.cp)) >= 4 && win(b.cp) >= 54) { a = (await e.search(x.fen, 120000))[0]; b = (await e.search(x.after, 120000))[0]; }
  if (win(a.cp) - (100 - win(b.cp)) >= 8 && win(b.cp) >= 58) {
    const best = (await e.search(x.fen, 900000))[0], top = await e.search(x.after, 1500000, 5), now = win(top[0].cp);
    if (win(best.cp) - (100 - now) >= 10 && now >= 60) r = { now: Math.round(now), was: Math.round(100 - win(best.cp)), good: top.filter(t => now - win(t.cp) <= 8).map(t => t.pv[0]), line: top[0].pv.slice(0, 7), better: best.pv[0] };
  }
  seen[at(x)] = r; if (++done % 200 === 0) { console.log(done); writeFileSync(CACHE, JSON.stringify(seen)); }
}); writeFileSync(CACHE, JSON.stringify(seen));
const why = existsSync('tools/mistake-notes.json') ? JSON.parse(readFileSync('tools/mistake-notes.json')) : {};
const mistakes = cand.filter(x => seen[at(x)] && seen[at(x)].good.length <= 3 && !(x.cap && seen[at(x)].line[0].slice(2, 4) === x.cap)).map(x => ({ id: x.after.split(' ').slice(0, 2).join(' '), ...x, ...seen[at(x)] })).sort((a, b) => b.n - a.n);
const uniq = [...new Map(mistakes.map(m => [m.id, m])).values()].filter(m => !Object.keys(why).length || why[m.id]).map(({ after, cap, ...m }) => ({ ...m, why: why[m.id] || '' }));
writeFileSync(OUT, JSON.stringify({ games: total, reached, tree, mistakes: uniq }));
console.log(`${uniq.length} mistakes to punish`, reached);
