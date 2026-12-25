// Finds your own mistakes: node tools/my-games.mjs <lichess username> [number of games]
// Uses rated rapid games against opponents within 100 points. Results stay in raw/ (not in Git).
// Needs a personal Lichess token without any permissions in raw/lichess-token.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { Chess } from '../public/vendor/chess.js';
const [user, count = '11'] = process.argv.slice(2), WANT = +count, RANGE = 100, FILE = 'raw/my-games-lichess.json';
if (!/^[\w-]{2,30}$/.test(user || '') || !(WANT > 0)) { console.error('Usage: node tools/my-games.mjs <lichess username> [number of games]'); process.exit(1); }
const get = async (u, headers = {}) => { const r = await fetch(u, { headers: { 'user-agent': 'chess-trainer', ...headers } }); if (!r.ok) throw Error({ 401: 'The Lichess token was not accepted', 404: 'That username was not found' }[r.status] || `The site answered ${r.status}`); return r; };
const win = cp => 100 / (1 + Math.exp(-0.00368208 * cp));     // Lichess's formula: evaluation -> winning chances in %

mkdirSync('raw', { recursive: true });
let db = existsSync(FILE) ? JSON.parse(readFileSync(FILE)) : null;
if (db?.user !== user.toLowerCase()) db = { user: user.toLowerCase(), games: {}, items: [] };

/* sans = the moves, clocks = seconds left after each move */
const fits = g => Math.abs(g.me - g.opp) <= RANGE;
async function lichess() {
  const token = existsSync('raw/lichess-token') ? readFileSync('raw/lichess-token', 'utf8').trim() : ''; if (!token) throw Error('Lichess needs a token first');
  const text = await (await get(`${process.env.LICHESS_URL || 'https://lichess.org'}/api/games/user/${db.user}?perfType=rapid&rated=true&clocks=true&max=200`, { accept: 'application/x-ndjson', authorization: 'Bearer ' + token })).text();
  return text.trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(g => g.variant === 'standard' && g.rated && g.moves && g.players.white.rating && g.players.black.rating).map(g => {
    const c = g.players.white.user?.id === db.user ? 'w' : 'b', [me, opp] = c === 'w' ? [g.players.white, g.players.black] : [g.players.black, g.players.white];
    return { url: 'https://lichess.org/' + g.id, end: Math.round(g.lastMoveAt / 1000), c, me: me.rating, opp: opp.rating, result: !g.winner ? 'draw' : g.winner[0] === c ? 'win' : 'loss',
      base: g.clock?.initial, inc: g.clock?.increment || 0, sans: g.moves.split(' '), clocks: (g.clocks || []).map(x => x / 100) };
  });
}
const found = (await lichess()).sort((a, b) => b.end - a.end), picked = found.filter(fits).slice(0, WANT);
const todo = picked.filter(p => !db.games[p.url] && p.sans.length > 1);
console.log(`${picked.length} matching games, ${todo.length} new`);

function engine() {
  const p = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-single.js'], { stdio: ['pipe', 'pipe', 'ignore'] }); let cb = null;
  createInterface({ input: p.stdout }).on('line', l => cb && cb(l));
  const until = (cmds, stop) => new Promise(r => { const ls = []; cb = l => { ls.push(l); if (l.startsWith(stop)) { cb = null; r(ls); } }; cmds.forEach(s => p.stdin.write(s + '\n')); });
  return { init: () => until(['uci', 'isready'], 'readyok'), quit: () => p.kill(),
    search: async (fen, nodes, multipv = 1, only) => {
      const best = {};
      for (const l of await until([`setoption name MultiPV value ${multipv}`, `position fen ${fen}`, `go nodes ${nodes}${only ? ' searchmoves ' + only : ''}`], 'bestmove')) {
        const m = l.match(/ multipv (\d+) score (cp|mate) (-?\d+).*? pv (.+)/);
        if (m && !/bound/.test(l)) best[m[1]] = { cp: m[2] === 'cp' ? +m[3] : +m[3] > 0 ? 10000 : -10000, pv: m[4].trim().split(' ') };
      }
      return Object.values(best);
    } };
}
async function analyse(e, g) {
  const { c, base, inc, clocks } = g, chess = new Chess(); g.sans.forEach(m => chess.move(m)); const ms = chess.history({ verbose: true }), items = [];
  const quick = [];                                           // winning chances for the side to move, quick look at every position
  for (const m of ms) quick.push(win((await e.search(m.before, 150000))[0].cp));
  const end = new Chess(ms.at(-1)?.after); quick.push(end.isCheckmate() ? 0 : end.isGameOver() ? 50 : win((await e.search(end.fen(), 150000))[0].cp));
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i]; if (m.color !== c || quick[i] < 20 || quick[i] - (100 - quick[i + 1]) < 14) continue;
    const top = await e.search(m.before, 1500000, 6), played = (await e.search(m.before, 800000, 1, m.lan))[0];   // confirm properly
    const best = win(top[0].cp), got = win(played.cp); if (best < 25 || best - got < 20) continue;
    items.push({ id: `${g.url.split('/').pop()}-${i}`, fen: m.before, prev: i ? ms[i - 1].lan : null, played: m.lan, line: played.pv.slice(1, 4), best: Math.round(best), got: Math.round(got),
      good: top.filter(t => best - win(t.cp) <= 8).map(t => t.pv[0]), move: Math.floor(i / 2) + 1, opp: g.opp, date: new Date(g.end * 1000).toISOString().slice(0, 10), url: g.url,
      secs: base && clocks.length >= ms.length ? Math.max(0, Math.round((i > 1 ? clocks[i - 2] : base) - clocks[i] + inc)) : null });
  }
  return { info: { date: g.end, me: g.me, opp: g.opp, result: g.result, moves: Math.ceil(ms.length / 2) }, items };
}
let next = 0, done = 0;
await Promise.all(Array.from({ length: Math.min(6, todo.length) }, async () => {
  const e = engine(); await e.init();
  while (next < todo.length) {
    const p = todo[next++], r = await analyse(e, p); db.games[p.url] = r.info; db.items.push(...r.items);
    writeFileSync(FILE + '.tmp', JSON.stringify(db)); renameSync(FILE + '.tmp', FILE);   // progress survives an interruption
    console.log(`${++done} of ${todo.length} games checked`);
  }
  e.quit();
}));
console.log(`Done: ${db.items.length} mistakes from ${Object.keys(db.games).length} games`);
