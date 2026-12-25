// raw/puzzles.csv.zst -> public/data/puzzles.json (sample per concept and rating band)
// and raw/blunder-candidates.json (input for verify-blunders.mjs)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';
import { CONCEPTS } from '../public/concepts.js';
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const ids = new Set(Object.keys(CONCEPTS));
const PER = 24, BL = 9, buckets = new Map(), bl = new Map();
const add = (map, k, item, cap) => {            // reservoir sampling
  const b = map.get(k) || map.set(k, { n: 0, a: [] }).get(k); b.n++;
  if (b.a.length < cap) b.a.push(item); else { const j = Math.floor(rnd() * b.n); if (j < cap) b.a[j] = item; }
};
const z = spawn('zstd', ['-dc', 'raw/puzzles.csv.zst']); let rows = 0;
for await (const line of createInterface({ input: z.stdout })) {
  const [id, fen, moves, r, rd, pop, plays, themes] = line.split(','); rows++;
  const rating = +r; if (!(rating >= 400 && rating < 2200) || +rd > 90 || +pop < 88 || +plays < 500) continue;
  const tags = themes.split(' ').filter(t => ids.has(t)); if (!tags.length || tags.length > 2) continue;
  const n = moves.split(' ').length; if (n > 8) continue;
  const p = { id, fen, m: moves, r: rating, t: tags }, band = Math.floor(rating / 200);
  for (const t of tags) { add(buckets, t + band, p, PER); add(bl, t + band, p, BL); }
}
const uniq = m => [...new Map([...m.values()].flatMap(b => b.a).map(p => [p.id, p])).values()];
const out = uniq(buckets); writeFileSync('public/data/puzzles.json', JSON.stringify(out));
writeFileSync('raw/blunder-candidates.json', JSON.stringify(uniq(bl)));
const c = {}; for (const p of out) for (const t of p.t) c[t] = (c[t] || 0) + 1;
console.log({ rows, puzzles: out.length, blunderCandidates: uniq(bl).length }, c);
