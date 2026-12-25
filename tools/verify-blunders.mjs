// Builds "safe or blunder" questions: the real game blunder next to two moves Stockfish confirms as sound.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
const cands = JSON.parse(readFileSync('raw/blunder-candidates.json')), out = []; let next = 0, done = 0;
const NODES = 300000;
function engine() {
  const p = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-single.js'], { stdio: ['pipe', 'pipe', 'ignore'] });
  let cb = null; createInterface({ input: p.stdout }).on('line', l => cb && cb(l));
  const send = s => p.stdin.write(s + '\n');
  const until = (cmds, stop) => new Promise(r => { const ls = []; cb = l => { ls.push(l); if (l.startsWith(stop)) { cb = null; r(ls); } }; cmds.forEach(send); });
  const search = async (fen, multipv, only) => {
    const ls = await until([`setoption name MultiPV value ${multipv}`, `position fen ${fen}`, `go nodes ${NODES}${only ? ' searchmoves ' + only : ''}`], 'bestmove');
    const best = {};
    for (const l of ls) { const m = l.match(/ multipv (\d+) score (cp|mate) (-?\d+).*? pv (\S+)/); if (m && !/bound/.test(l)) best[m[1]] = { move: m[4], cp: m[2] === 'cp' ? +m[3] : +m[3] > 0 ? 10000 : -10000 }; }
    return Object.values(best);
  };
  return { init: () => until(['uci', 'isready'], 'readyok'), search, quit: () => p.kill() };
}
await Promise.all(Array.from({ length: 6 }, async () => {
  const e = engine(); await e.init();
  while (next < cands.length) {
    const p = cands[next++], ms = p.m.split(' ');
    const top = await e.search(p.fen, 5), best = top[0]?.cp;
    if (best !== undefined && best >= -120 && best <= 500) {
      const safe = top.filter(t => t.move !== ms[0] && t.cp >= best - 60);
      if (safe.length >= 2) {
        const bad = (await e.search(p.fen, 1, ms[0]))[0];
        if (bad && bad.cp <= best - 250 && bad.cp <= 50) out.push({ id: p.id, fen: p.fen, r: p.r, t: p.t, bad: ms[0], line: ms.slice(1).join(' '), safe: safe.slice(0, 2).map(s => s.move), ev: [best, bad.cp] });
      }
    }
    if (++done % 200 === 0) console.log(done, '/', cands.length, 'kept', out.length);
  }
  e.quit();
}));
writeFileSync('public/data/blunders.json', JSON.stringify(out)); console.log('kept', out.length, 'of', cands.length);
