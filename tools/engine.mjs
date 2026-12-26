// Stockfish for the tools: a pool of engines that give the best moves with scores for a position.
// Set STOCKFISH=/path/to/stockfish to use an installed engine, which is several times faster than the included one.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
export const win = cp => 100 / (1 + Math.exp(-0.00368208 * cp));     // Lichess's formula: evaluation -> winning chances in %
export function engine() {
  const own = process.env.STOCKFISH, p = spawn(own || process.execPath, own ? [] : [new URL('../node_modules/stockfish/bin/stockfish-19-single.js', import.meta.url).pathname], { stdio: ['pipe', 'pipe', 'ignore'] }); let cb = null;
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
/* runs work(engine, item) over all items on n engines */
export async function pool(items, work, n = 7) {
  const out = Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { const e = engine(); await e.init(); while (next < items.length) { const i = next++; out[i] = await work(e, items[i], i); } e.quit(); }));
  return out;
}
