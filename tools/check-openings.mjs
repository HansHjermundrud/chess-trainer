// Checks every opening line with Stockfish: node tools/check-openings.mjs [line id ...]
// A move is reported when it loses 6 or more points of winning chances compared with the best move.
import { Chess } from '../public/vendor/chess.js';
import { COURSES } from '../public/openings/index.js';
import { pool, win } from './engine.mjs';
const NODES = +process.env.NODES || 1000000, only = process.argv.slice(2);
const lines = COURSES.flatMap(c => c.lines).filter(l => !only.length || only.includes(l.id)), fens = new Map();
for (const l of lines) { const g = new Chess(); l.fens = [g.fen()]; for (const m of l.moves) { const v = g.move(m.san); if (v.san !== m.san) throw Error(`${l.id}: write ${v.san}, not ${m.san}`); m.color = v.color; l.fens.push(g.fen()); } l.mate = g.isCheckmate(); for (const f of l.fens) fens.set(f, null); }
const list = [...fens.keys()].filter(f => new Chess(f).moves().length), res = await pool(list, (e, f) => e.search(f, NODES, 1)); list.forEach((f, i) => fens.set(f, res[i][0]));
const san = (fen, pv) => { const g = new Chess(fen); return pv.slice(0, 7).map(m => g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san).join(' '); };
for (const l of lines) {
  const out = [];
  l.moves.forEach((m, i) => { const a = fens.get(l.fens[i]), b = fens.get(l.fens[i + 1]) || { cp: -10000, pv: [] }, loss = win(a.cp) - (100 - win(b.cp));
    if (loss >= 6) out.push(`   ${m.color === l.side ? 'YOU ' : 'them'} ${Math.floor(i / 2) + 1}${m.color === 'w' ? '.' : '...'}${m.san} loses ${loss.toFixed(0)} (${a.cp} -> ${-b.cp}); best ${san(l.fens[i], a.pv)}${b.pv.length ? ` | then ${san(l.fens[i + 1], b.pv)}` : ''}`); });
  const end = fens.get(l.fens.at(-1)), mine = l.mate ? 9999 : end.cp * (new Chess(l.fens.at(-1)).turn() === l.side ? 1 : -1);
  console.log(`${l.id} (${l.side}) ends ${(mine / 100).toFixed(2)} for you${end ? '; next ' + san(l.fens.at(-1), end.pv) : ''}`); out.forEach(x => console.log(x));
}
