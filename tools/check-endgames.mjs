// Confirms each endgame's stated goal with the Lichess tablebase (exact for 7 pieces or fewer).
import { ENDGAMES } from '../public/endgames.js';
for (const e of ENDGAMES) {
  if (e.fen.split(' ')[0].replace(/[^a-z]/gi, '').length > 7) { console.log(e.id, 'SKIP (too many pieces)'); continue; }
  const d = await (await fetch('https://tablebase.lichess.ovh/standard?fen=' + encodeURIComponent(e.fen))).json();
  const keep = d.moves.filter(m => m.category === (e.goal === 'win' ? 'loss' : 'draw')).map(m => m.san);
  console.log(d.category === e.goal ? 'OK ' : 'BAD', e.id, d.category, 'dtm', d.dtm, 'moves that keep it:', keep.length, 'of', d.moves.length, keep.slice(0, 6).join(' '));
}
