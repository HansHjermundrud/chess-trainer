import { Chessground } from './vendor/chessground.min.js';
import { Chess } from './vendor/chess.js';
import { CONCEPTS } from './concepts.js';
import { ENDGAMES } from './endgames.js';
import { openings } from './openings/trainer.js';

const $ = s => document.querySelector(s), panel = $('#panel');
const wait = ms => new Promise(r => setTimeout(r, ms));
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const DAY = 864e5, sideName = c => c === 'w' ? 'White' : 'Black';
const uci = m => ({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });

/* ---------- saved progress ---------- */
const KEY = 'chess-trainer-v1';
let S = { rating: null, n: 0, seen: [], recent: [], concept: {}, naming: {}, retry: {}, mine: {}, ends: {}, blunder: { ok: 0, n: 0 } };
try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
const save = () => { S.seen = S.seen.slice(-3000); localStorage.setItem(KEY, JSON.stringify(S)); showRating(); };
const showRating = () => { $('#rating').textContent = S.rating ? `Training rating ${Math.round(S.rating)}` : ''; };
function rate(puzzleRating, ok) {
  const exp = 1 / (1 + 10 ** ((puzzleRating - S.rating) / 400));
  S.rating = Math.max(400, Math.min(2300, S.rating + (S.n < 20 ? 48 : 24) * ((ok ? 1 : 0) - exp))); S.n++;
}
/* one in three can be guessed, so the expected score starts at 1/3 and the step is half a puzzle's */
function rateChoice(questionRating, ok) {
  const exp = 1 / 3 + (2 / 3) / (1 + 10 ** ((questionRating - S.rating) / 400));
  S.rating = Math.max(400, Math.min(2300, S.rating + (S.n < 20 ? 24 : 12) * ((ok ? 1 : 0) - exp)));
}
function record(p, ok) {
  rate(p.r, ok); S.seen.push(p.id);
  for (const t of p.t) { const c = S.concept[t] ||= { ok: 0, n: 0 }; c.n++; if (ok) c.ok++; }
  if (!ok) S.retry[p.id] = { step: 0, due: Date.now() + DAY };
  save();
}

/* ---------- engine: judges moves and shows the punishment ---------- */
const engine = (() => {
  let w, cb, chain;
  const start = () => { w = new Worker('vendor/stockfish-19-lite-single.js'); w.onmessage = e => cb && cb(String(e.data)); chain = new Promise(r => { cb = l => l.startsWith('readyok') && r(); w.postMessage('uci'); w.postMessage('isready'); }); };
  return (fen, ms = 700) => {
    if (!w) start();
    return chain = chain.then(() => new Promise(r => {
      let res = { cp: 0, mate: null, best: null };
      cb = l => {
        const m = l.match(/ score (cp|mate) (-?\d+)/);
        if (m && !/bound/.test(l)) { res.cp = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? 10000 : -10000); res.mate = m[1] === 'mate' ? +m[2] : null; }
        if (l.startsWith('bestmove')) { res.best = l.split(' ')[1]; r(res); }
      };
      w.postMessage('position fen ' + fen); w.postMessage('go movetime ' + ms);
    }));
  };
})();

/* ---------- board ---------- */
let game = new Chess(), me = 'w', onMove = null, run = 0;
const cg = Chessground($('#board'), { animation: { duration: 220 }, movable: { free: false, color: undefined }, draggable: { showGhost: true }, events: {} });
const dests = () => { const d = new Map(); for (const m of game.moves({ verbose: true })) d.has(m.from) ? d.get(m.from).push(m.to) : d.set(m.from, [m.to]); return d; };
function draw({ canMove = false, last, shapes = [] } = {}) {
  const turn = game.turn() === 'w' ? 'white' : 'black';
  cg.set({ fen: game.fen(), orientation: me === 'w' ? 'white' : 'black', turnColor: turn, check: game.inCheck(), lastMove: last,
    movable: { free: false, color: canMove ? turn : undefined, dests: canMove ? dests() : new Map(), showDests: true, events: { after: dropped } } });
  cg.setAutoShapes(shapes);
}
async function dropped(from, to) {
  let promotion;
  if (game.moves({ verbose: true }).some(m => m.from === from && m.to === to && m.promotion)) promotion = await askPromotion();
  onMove && onMove(from + to + (promotion || ''));
}
const askPromotion = () => new Promise(r => {
  const box = $('#promo'); box.hidden = false; box.innerHTML = '';
  for (const [k, n] of [['q', 'Queen'], ['r', 'Rook'], ['b', 'Bishop'], ['n', 'Knight']]) { const b = button(n, () => { box.hidden = true; r(k); }); box.append(b); }
});
function make(m, opts) { const mv = game.move(uci(m)); draw({ last: [mv.from, mv.to], ...opts }); return mv; }

/* ---------- small UI helpers ---------- */
function button(text, fn, primary) { const b = document.createElement('button'); b.className = 'b' + (primary ? ' p' : ''); b.textContent = text; b.onclick = fn; return b; }
const row = (...bs) => { const d = document.createElement('div'); d.className = 'row'; d.append(...bs); return d; };
const stack = (...bs) => { const d = document.createElement('div'); d.className = 'stack'; d.append(...bs); return d; };
function say(html, ...els) { panel.innerHTML = html; panel.append(...els); }
const conceptNote = t => `<div class="note"><h3>${CONCEPTS[t].name}</h3><p>${CONCEPTS[t].idea}</p><p><b>Ask yourself:</b> ${CONCEPTS[t].ask}</p></div>`;
function openBoard() { O.keys = null; onMove = null; $('#menu').hidden = true; $('#play').hidden = false; $('#promo').hidden = true; cg.redrawAll(); return ++run; }

/* what the opening trainer needs from this file */
const O = { S, save, button, row, stack, say, wait, shuffle, engine, draw, openBoard, sideName, uci, $, token: 0, keys: null,
  make: m => { const mv = game.move(/^[a-h][1-8][a-h][1-8]/.test(m) ? uci(m) : m); draw({ last: [mv.from, mv.to] }); return mv; }, menu: () => menu(), winChance: cp => winChance(cp), inWords: w => inWords(w),
  leave() { onMove = null; O.keys = null; }, next: () => ++run, lastMove() { const h = game.history({ verbose: true }).at(-1); return h && [h.from, h.to]; },
  get run() { return run; }, get game() { return game; }, set game(g) { game = g; }, set me(c) { me = c; }, get me() { return me; }, set onMove(f) { onMove = f; } };
const OPEN = openings(O);
document.addEventListener('keydown', e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k && O.keys && !$('#play').hidden) { e.preventDefault(); O.keys(k); } });

/* what a position is worth to the learner, in words; score is from the opponent's side */
function verdict(r) {
  const s = -r.cp;
  if (r.mate !== null && r.mate > 0) return `Now ${sideName(game.turn())} has a forced mate${r.mate === 1 ? ' in one move' : ` in ${r.mate}`}.`;
  if (s <= -250) return 'That leaves you losing.';
  if (s <= -80) return 'That leaves you worse.';
  if (s < 80) return 'That is about equal, so the chance is gone.';
  if (s < 300) return 'You are still better, but there was much more here.';
  return 'You are still winning, but there is a clearly stronger move.';
}

/* "how hard was that?" box: shifts the level; pressing another button replaces the earlier answer */
function feel(p) {
  const d = document.createElement('div'); d.className = 'note'; let applied = 0;
  const gap = p.r - S.rating, level = gap > 120 ? 'above your level' : gap < -120 ? 'below your level' : 'around your level';
  d.innerHTML = `<h3>How hard was that?</h3><p class="mute">Rated ${p.r}, ${level}.</p>`;
  const msg = document.createElement('p'); msg.setAttribute('role', 'status');
  const bs = [['Too easy', 75], ['About right', 0], ['Too hard', -75]].map(([t, by]) => button(t, () => {
    S.rating = Math.max(400, Math.min(2300, S.rating + by - applied)); applied = by; save();
    bs.forEach(b => b.setAttribute('aria-pressed', b.textContent === t));
    msg.textContent = by > 0 ? 'Noted. The next ones will be harder.' : by < 0 ? 'Noted. The next ones will be easier.' : 'Good, staying at this level.';
  }));
  d.append(row(...bs), msg); return d;
}

/* ---------- one puzzle with free trial and error; resolves {ok, tries} ---------- */
function solve(p, title, { hintConcept = true } = {}) {
  const id = run, moves = p.m.split(' ');
  return new Promise(async resolve => {
    game = new Chess(p.fen); me = game.turn() === 'w' ? 'b' : 'w'; draw();
    let i = 1, tries = 0, hints = 0;
    say(`${title}<p class="mute">Watch the last move.</p>`);
    await wait(600); if (id !== run) return;
    let last = make(moves[0]);
    const prompt = (msg = '') => {
      onMove = handler; const src = moves[i].slice(0, 2);
      draw({ canMove: true, last: last && [last.from, last.to], shapes: hints >= (hintConcept ? 2 : 1) ? [{ orig: src, brush: 'green' }] : [] });
      const more = hints < (hintConcept ? 2 : 1);
      const hint = button(hints === 0 && hintConcept ? 'Hint: what to look for' : 'Hint: which piece', () => { hints++; prompt(hintConcept && hints === 1 ? conceptNote(p.t[0]) : msg); });
      const give = button('Show the move', async () => {
        tries++; hints = 9; onMove = null; const mv = make(moves[i]); last = mv; say(`${title}<p>The move was <b>${mv.san}</b>.</p>`); i++; await wait(900); if (id === run) reply();
      });
      say(`${title}<h2>${sideName(me)} to move</h2>${msg || `<p>${i === 1 ? 'Find the strongest move. Wrong tries are fine: you will see what they run into.' : 'Good. Keep going.'}</p>`}`, row(...(more ? [hint] : []), ...(tries >= 2 ? [give] : [])));
    };
    const reply = async () => {
      if (i >= moves.length || game.isGameOver()) { draw({ last: last && [last.from, last.to] }); return resolve({ ok: tries === 0 && hints === 0, tries }); }
      await wait(350); if (id !== run) return;
      last = make(moves[i]); i++; prompt();
    };
    onMove = async m => {
      onMove = null; const before = game.fen(), prevLast = last, mv = make(m);
      if (m === moves[i] || game.isCheckmate()) { if (m !== moves[i]) i = moves.length; else i++; last = mv; onMove = handler; return reply(); }
      tries++;
      const back = () => { game = new Chess(before); last = prevLast; onMove = handler; prompt(tries >= 2 ? '<p>Same position again. If you are stuck, use a hint or see the move.</p>' : '<p>Same position again. What does the reply you just saw tell you?</p>'); };
      if (game.isGameOver()) return say(`${title}<h2 class="bad">${mv.san} ends the game in a draw</h2><p>There was a win to play for.</p>`, row(button('Take it back', back, true)));
      say(`${title}<p>You played <b>${mv.san}</b>. Checking the reply…</p>`);
      const r = await engine(game.fen()); if (id !== run) return;
      const text = verdict(r), ans = make(r.best);
      say(`${title}<h2 class="bad">${mv.san} is answered by ${ans.san}</h2><p>${text}</p>`, row(button('Take it back', back, true)));
    };
    const handler = onMove; prompt();
  });
}

/* ---------- mode 1: concept hunt ---------- */
let P = [], B = [], byId = new Map();
/* a random concept every time, never one of the last three; missed concepts are somewhat more likely */
function pickHunt() {
  const seen = new Set(S.seen), opts = [], gap = p => Math.abs(p.r - (S.rating - 50));
  for (const t of Object.keys(CONCEPTS)) {
    if (S.recent.includes(t)) continue;
    const near = P.filter(p => p.t.includes(t) && !seen.has(p.id) && gap(p) < 300).sort((a, b) => gap(a) - gap(b)).slice(0, 14);
    if (!near.length) continue;
    const c = S.concept[t]; opts.push({ t, near, weight: c ? 1.5 - c.ok / c.n : 1 });
  }
  if (!opts.length) return null;
  let x = Math.random() * opts.reduce((a, o) => a + o.weight, 0); const o = opts.find(o => (x -= o.weight) <= 0) || opts[0];
  return { t: o.t, p: shuffle(o.near).sort((a, b) => a.t.length - b.t.length)[0] };   // one clear idea where possible
}
async function hunt() {
  const id = openBoard(), h = pickHunt();
  if (!h) return say('<h2>No fresh puzzles near your rating</h2><p>You have been through them all.</p>', row(button('Back', menu, true)));
  const { t: answer, p } = h, title = '<p class="mute">Concept hunt</p>';
  const r = await solve(p, title, { hintConcept: false }); if (id !== run) return;
  S.recent = [...S.recent, answer].slice(-3); record(p, r.ok);
  let showing = 0, first = true;
  const again = () => button('Show the solution again', async () => {
    const token = ++showing, on = () => token === showing && id === run, ms = p.m.split(' ');
    game = new Chess(p.fen); draw();
    for (const m of ms) { await wait(m === ms[0] ? 500 : 1100); if (!on()) return; make(m); }
  });
  const options = shuffle([answer, ...shuffle(Object.keys(CONCEPTS).filter(t => !p.t.includes(t))).slice(0, 3)]);
  const ask = (msg, out = []) => say(`${title}<h2 class="good">Solved${r.ok ? ' on the first try' : ''}</h2><h3>Which idea made it work?</h3>${msg}`, stack(...options.map(t => {
    const b = button(CONCEPTS[t].name, () => {
      if (t !== answer) { first = false; return ask(`<p><b class="bad">${CONCEPTS[t].name}</b> is not it. Watch the solution again and compare it with the explanations.</p>`, [...out, t]); }
      const c = S.naming[answer] ||= { ok: 0, n: 0 }; c.n++; if (first) c.ok++; save();
      say(`${title}<h2 class="good">${first ? 'Yes' : 'That is it'}: ${CONCEPTS[answer].name.toLowerCase()}</h2>${conceptNote(answer)}`, feel(p), row(button('Next puzzle', hunt, true), again(), button('Menu', menu)));
    });
    const idea = document.createElement('span'); idea.className = 'idea'; idea.textContent = CONCEPTS[t].idea; b.append(idea);
    b.disabled = out.includes(t); return b;
  })), row(again()));
  ask('<p>Pick the explanation that fits.</p>');
}

/* ---------- mode 2: safe or blunder ---------- */
async function blunder() {
  const id = openBoard(), seen = new Set(S.seen);
  const pool = B.filter(b => !seen.has('b' + b.id)).sort((a, b) => Math.abs(a.r - S.rating) - Math.abs(b.r - S.rating)).slice(0, 15), q = shuffle(pool)[0];
  if (!q) return say('<h2>You have done all of these</h2>', row(button('Back', menu, true)));
  game = new Chess(q.fen); me = game.turn();
  const opts = shuffle([q.bad, ...q.safe]).map((m, i) => ({ m, san: new Chess(q.fen).move(uci(m)).san, brush: ['blue', 'yellow', 'green'][i] }));
  draw({ shapes: opts.map(o => ({ orig: o.m.slice(0, 2), dest: o.m.slice(2, 4), brush: o.brush })) });
  say(`<p class="mute">Safe or blunder</p><h2>${sideName(me)} to move. Which move is the blunder?</h2><p>Two of these are sound. One was played in a real game and lost material, the game, or a clear advantage. For each move, look for the opponent's best check, capture or threat.</p>`,
    stack(...opts.map(o => button(o.san, () => answer(o)))));
  const answer = async o => {
    const ok = o.m === q.bad, bad = opts.find(x => x.m === q.bad), ideas = q.t.map(t => CONCEPTS[t].name.toLowerCase()).join(' and ');
    S.blunder.n++; if (ok) S.blunder.ok++; rateChoice(q.r, ok); S.seen.push('b' + q.id); save();
    const head = ok ? `<h2 class="good">Right, ${bad.san} is the blunder</h2>` : `<h2 class="bad">${o.san} is fine. The blunder is ${bad.san}</h2>`;
    make(q.bad); const felt = feel(q);
    const show = async () => {
      const g = run; game = new Chess(q.fen); make(q.bad); const sans = [];
      say(`${head}<p>Here is the punishment…</p>`);
      for (const m of q.line.split(' ')) { await wait(1000); if (g !== run) return; sans.push(make(m).san); }
      say(`${head}<p>After ${bad.san} comes <b>${sans.join(', ')}</b>. The idea behind it: ${ideas}.</p>${conceptNote(q.t[0])}`, felt, row(button('Next', blunder, true), button('Replay', show), button('Menu', menu)));
    };
    say(`${head}<p>Before you see it: how would you punish ${bad.san}? Find the reply on the board in your head.</p>`, row(button('Show the punishment', show, true)));
  };
}

/* ---------- mode 3: endgame lab ---------- */
async function table(fen) {
  if (fen.split(' ')[0].replace(/[^a-z]/gi, '').length > 7) return null;
  try { const r = await fetch('https://tablebase.lichess.ovh/standard?fen=' + encodeURIComponent(fen), { signal: AbortSignal.timeout(4000) }); return r.ok ? await r.json() : null; } catch { return null; }
}
/* outcome for the learner when the opponent is to move: win, draw or loss */
async function outcome(fen) {
  const t = await table(fen);
  if (t && t.category !== 'unknown') return { res: /loss/.test(t.category) ? 'win' : /win/.test(t.category) ? 'loss' : 'draw', best: t.moves[0]?.uci };
  const r = await engine(fen, 900); return { res: r.cp < -300 ? 'win' : r.cp > 300 ? 'loss' : 'draw', best: r.best };
}
async function lab(e) {
  const id = openBoard(); game = new Chess(e.fen); me = e.side; let last, slips = 0, helps = 0, count = 0;
  const goal = e.goal === 'win' ? 'Win this' : 'Hold the draw', title = `<p class="mute">Endgame lab: ${e.name}</p>`;
  const prompt = (msg = '') => { onMove = handler; draw({ canMove: true, last }); say(`${title}<h2>${goal} as ${sideName(me)}</h2>${msg}<div class="note"><h3>The plan</h3><ol>${e.plan.map(x => `<li>${x}</li>`).join('')}</ol><p class="mute">${e.idea}</p><p><b>Ask yourself:</b> ${e.q}</p></div>`, row(button('Show a good move', help), button('Start over', () => lab(e)), button('Menu', menu))); };
  const help = async () => {   // an arrow for one move that keeps the result
    const fen = game.fen(), t = await table(fen), best = t?.moves[0]?.uci || (await engine(fen, 900)).best; if (id !== run || game.fen() !== fen) return;
    helps++; prompt(`<p>Try <b>${new Chess(fen).move(uci(best)).san}</b>, shown by the arrow. Which step of the plan is it?</p>`); cg.setAutoShapes([{ orig: best.slice(0, 2), dest: best.slice(2, 4), brush: 'green' }]);
  };
  const finish = text => { onMove = null; draw({ last }); const old = S.ends[e.id]; if (old === undefined || slips + helps < old) S.ends[e.id] = slips + helps; save();
    say(`${title}<h2 class="good">${text}</h2><p>${slips + helps ? `Moves taken back: ${slips}. Moves shown to you: ${helps}. Try once more without any.` : 'No mistakes and no help.'}</p>${conceptless(e)}`, row(button('Play it again', () => lab(e), !!(slips + helps)), button('Menu', menu, !(slips + helps)))); };
  const conceptless = e => `<div class="note"><p>${e.idea}</p></div>`;
  const handler = async m => {
    onMove = null; const pgn = game.history({ verbose: true }).map(x => x.lan), prev = last, mv = make(m); last = [mv.from, mv.to];
    const back = () => { game = new Chess(e.fen); pgn.forEach(x => game.move(uci(x))); last = prev; prompt('<p>Same position again. Try something else.</p>'); };
    const failed = (head, text) => { slips++; say(`${title}<h2 class="bad">${head}</h2><p>${text}</p>`, row(button('Take it back', back, true))); };
    if (game.isCheckmate()) return finish('Checkmate');
    if (game.isStalemate() && e.goal === 'win') return failed('Stalemate', 'Your opponent has no legal move and is not in check, so it is a draw.');
    if (game.isDraw()) return e.goal === 'draw' ? finish('Draw. You held it') : failed('That is a draw', 'The position repeated three times, or there is not enough material left.');
    say(`${title}<h2>${goal} as ${sideName(me)}</h2><p class="mute">Checking ${mv.san}…</p>`);
    const o = await outcome(game.fen()); if (id !== run) return;
    let best = o.best; count++;
    if (e.goal === 'win' ? o.res !== 'win' : o.res === 'loss') {
      const r = make(best); return failed(`${mv.san} lets it slip`, `${sideName(r.color)} answers ${r.san}, and with good play that is now ${o.res === 'loss' ? 'lost for you' : 'a draw'}. What did your move allow?`);
    }
    if (mv.promotion && e.goal === 'win') return finish('Promoted, and still winning');
    if (e.goal === 'draw' && count >= 12) return finish('Draw. You held for 12 moves');
    if (o.res === 'draw') { const r = await engine(game.fen(), 300); if (id !== run) return; best = r.best; }
    const r = make(best); last = [r.from, r.to];
    if (game.isCheckmate()) return failed('Checkmated', 'Take it back and look for the threat.');
    if (game.isDraw()) return e.goal === 'draw' ? finish('Draw. You held it') : failed('That is a draw', `After ${r.san} the game is drawn.`);
    prompt(`<p>${sideName(r.color)} played <b>${r.san}</b>. ${e.goal === 'win' ? 'You are still winning.' : 'Still a draw.'}</p>`);
  };
  prompt();
}
function labMenu() {
  $('#play').hidden = true; const m = $('#menu'); m.hidden = false; run++;
  m.innerHTML = '<h1>Endgame lab</h1><p>Play each position out. If a move throws the result away, you see how and take it back.</p>';
  const l = document.createElement('div'); l.className = 'list';
  for (const e of ENDGAMES) { const s = S.ends[e.id]; l.append(button(`${e.name} (${e.goal})${s === undefined ? '' : s === 0 ? ': clean' : ': done with help'}`, () => lab(e))); }
  m.append(l, row(button('Menu', menu)));
}

/* ---------- mode 4: retry what you missed (after 1, 3 and 7 days) ---------- */
const due = () => Object.entries(S.retry).filter(([k, v]) => v.due <= Date.now() && byId.has(k)).map(([k]) => byId.get(k));
async function retry() {
  const id = openBoard(), p = due()[0]; if (!p) return menu();
  const title = `<p class="mute">Second chance, ${due().length} waiting. You missed this one earlier.</p>`;
  const r = await solve(p, title); if (id !== run) return;
  const c = S.retry[p.id], step = r.ok ? c.step + 1 : 0;
  if (step > 2) delete S.retry[p.id]; else S.retry[p.id] = { step, due: Date.now() + [1, 3, 7][step] * DAY };
  save();
  say(`${title}<h2 class="good">${r.ok ? 'Solved on the first try' : 'Solved'}</h2><p>${step > 2 ? 'This one is finished.' : `It comes back in ${[1, 3, 7][step]} day${step ? 's' : ''}.`}</p>${conceptNote(p.t[0])}`, feel(p), row(...(due().length ? [button('Next', retry, true)] : []), button('Menu', menu)));
}

/* ---------- mode 5: your own mistakes ---------- */
let M = { user: '', games: 0, items: [], job: {} };
const loadMine = async () => { try { M = await (await fetch('/api/mine')).json(); } catch {} };
const winChance = cp => 100 / (1 + Math.exp(-0.00368208 * cp));
const inWords = w => w >= 80 ? 'winning' : w >= 60 ? 'better' : w >= 40 ? 'about equal' : w >= 20 ? 'worse' : 'losing';
/* repeats that are due come first, then new ones with the most costly mistake first */
function dueMine() {
  const repeats = M.items.filter(q => S.mine[q.id] && S.mine[q.id].step < 3 && S.mine[q.id].due <= Date.now());
  return [...repeats, ...M.items.filter(q => !S.mine[q.id]).sort((a, b) => (b.best - b.got) - (a.best - a.got))];
}
function mine() {
  const id = openBoard(), q = dueMine()[0]; if (!q) return mineMenu();
  const start = new Chess(q.fen), san = new Chess(q.fen).move(uci(q.played)).san, last = q.prev && [q.prev.slice(0, 2), q.prev.slice(2, 4)];
  const title = `<p class="mute">Your own game, ${q.date}, move ${q.move}, opponent rated ${q.opp}</p>`; me = start.turn(); let tries = 0, helped = false;
  const time = q.secs === null ? '' : ` You spent ${q.secs} second${q.secs === 1 ? '' : 's'} on it.`;
  const prompt = (msg = '') => {
    game = new Chess(q.fen); onMove = handler; draw({ canMove: true, last });
    const bs = [button(`What was wrong with ${san}?`, punish)]; if (tries >= 2) bs.push(button('Show a good move', () => { helped = true; done(q.good[0]); }));
    say(`${title}<h2>You played ${san}. Find something better</h2>${msg}<p>You were ${inWords(q.best)} before the move and ${inWords(q.got)} after it.${time}</p>`, row(...bs));
  };
  const punish = async () => {
    onMove = null; game = new Chess(q.fen); make(q.played); const sans = []; say(`${title}<h2>After ${san}…</h2>`);
    for (const m of q.line) { await wait(1000); if (id !== run) return; sans.push(make(m).san); }
    say(`${title}<h2>${san} runs into ${sans[0] || 'trouble'}</h2><p>The likely continuation: <b>${sans.join(', ')}</b>. You end up ${inWords(q.got)}.</p><p><b>Ask yourself:</b> could you have seen ${sans[0] || 'this'} before you moved?</p>`, row(button('Now find something better', () => prompt(), true)));
  };
  const done = m => {
    onMove = null; game = new Chess(q.fen); const mv = make(m), ok = !tries && !helped, step = ok ? (S.mine[q.id]?.step || 0) + 1 : 0;
    S.mine[q.id] = { step, due: Date.now() + ([1, 3, 7][step] || 0) * DAY }; save();
    const best = new Chess(q.fen).move(uci(q.good[0])).san, link = document.createElement('a'); link.href = q.url; link.target = '_blank'; link.rel = 'noopener'; link.textContent = 'Open the game';
    say(`${title}<h2 class="good">${helped ? `${mv.san} was a good move` : `${mv.san} is better`}</h2><p>${mv.san === best ? 'It is also Stockfish\'s first choice.' : `Stockfish's first choice was ${best}, but yours is about as good.`}</p><p>What would have helped you find it during the game?</p><p class="mute">${step > 2 ? 'This one is finished.' : `It comes back in ${[1, 3, 7][step]} day${step ? 's' : ''}.`}</p>`, link, row(...(dueMine().length ? [button('Next mistake', mine, true)] : []), button('Menu', menu)));
  };
  const handler = async m => {
    onMove = null; game = new Chess(q.fen); const mv = make(m); if (q.good.includes(m) || game.isCheckmate()) return done(m);
    if (m === q.played) { tries++; return say(`${title}<h2 class="bad">That is the move from the game</h2>`, row(button('Take it back', () => prompt(), true), button('What was wrong with it?', punish))); }
    say(`${title}<p>Checking <b>${mv.san}</b>…</p>`);
    const over = game.isGameOver(), r = over ? { cp: 0 } : await engine(game.fen(), 1200); if (id !== run) return;
    const w = 100 - winChance(r.cp); if (q.best - w <= 8) return done(m);
    tries++; const ans = over ? null : make(r.best);
    say(`${title}<h2 class="bad">${ans ? `${mv.san} is answered by ${ans.san}` : `${mv.san} ends the game in a draw`}</h2><p>You would be ${inWords(w)}. You can do better.</p>`, row(button('Take it back', () => prompt(), true)));
  };
  prompt();
}
function mineMenu() {
  $('#play').hidden = true; const m = $('#menu'); m.hidden = false; const id = ++run, n = dueMine().length;
  m.innerHTML = `<h1>Your own mistakes</h1><p>${M.games ? `${M.items.length} mistake${M.items.length === 1 ? "" : "s"} found in ${M.games} games. ${n} ready to train.` : 'It checks your 11 most recent rated Lichess rapid games against opponents within 100 points of you.'}</p>`;
  const field = label => { const i = document.createElement('input'); i.placeholder = label; i.setAttribute('aria-label', label); return i; };
  const input = field('Lichess username'), token = field(M.hasToken ? 'New token (only if the old one stopped working)' : 'Lichess token'); input.value = M.user; token.type = 'password'; token.autocomplete = 'off'; token.size = 34;
  const how = document.createElement('div'); if (!M.hasToken) { how.className = 'note'; how.innerHTML = '<h3>Lichess needs a token to share your game list</h3><p><a href="https://lichess.org/account/oauth/token/create?description=Chess+trainer" target="_blank" rel="noopener">Create one on Lichess</a>. Leave every permission switched off, press Submit, and paste it below. It is stored only on this computer.</p>'; }
  const status = document.createElement('p'); status.className = 'mute'; status.setAttribute('role', 'status');
  const poll = async () => { while (id === run) { await loadMine(); if (id !== run) return; if (!M.job.running) { if (/^Failed/.test(M.job.text)) { status.textContent = M.job.text; check.disabled = false; return; } return mineMenu(); } status.textContent = `${M.job.text}. This takes a few minutes, and you can train meanwhile.`; await wait(2000); } };
  const check = button(M.games ? 'Check for new games' : 'Find my mistakes', async () => {
    check.disabled = true; status.textContent = 'Starting…';
    const r = await fetch('/api/mine', { method: 'POST', headers: { 'x-chess-trainer': '1' }, body: JSON.stringify({ user: input.value.trim(), token: token.value.trim() }) });
    if (!r.ok) { status.textContent = (await r.json()).error || 'That did not work.'; check.disabled = false; return; } poll();
  }, !M.games);
  m.append(row(...(n ? [button('Train', mine, true)] : [])), how, row(input, token, check), status, row(button('Menu', menu))); if (M.job.running) { check.disabled = true; poll(); }
}

/* ---------- menu ---------- */
function menu() {
  run++; O.leave(); $('#play').hidden = true; const m = $('#menu'); m.hidden = false; showRating();
  if (!S.rating) {
    m.innerHTML = '<h1>How strong are you now?</h1><p>A rough guess is enough. The difficulty adjusts as you play.</p>';
    m.append(stack(...[['I know the rules', 700], ['I play now and then, and I know forks and pins', 1050], ['I play regularly (about 1200 to 1600 online)', 1400], ['Stronger than that', 1800]].map(([t, r]) => button(t, () => { S.rating = r; save(); menu(); }))));
    return;
  }
  m.innerHTML = '<h1>What do you want to train?</h1>';
  const l = document.createElement('div'); l.className = 'modes'; const d = due().length;
  for (const [name, text, fn, label] of [
    ...(d ? [['Second chance', `${d} position${d > 1 ? 's' : ''} you missed earlier.`, retry, 'Retry']] : []),
    ['Your own mistakes', M.games ? `${dueMine().length} of your own mistakes ready to train.` : 'Turns the blunders from your own games into puzzles.', mineMenu, M.games ? 'Train' : 'Set up'],
    ['Openings', `Twelve popular openings: the reasons behind the moves, then practice against real replies.${OPEN.due() ? ` ${OPEN.due()} line${OPEN.due() > 1 ? 's' : ''} to repeat.` : ''}`, OPEN.home, 'Learn'],
    ['Concept hunt', 'A random puzzle each time. Solve it by trying, then pick the idea that made it work.', hunt, 'Hunt'],
    ['Safe or blunder', 'Three moves, one of them loses. Find it before your opponent does.', blunder, 'Judge'],
    ['Endgame lab', 'Play out 12 key endings. Bad moves get punished, and you can take them back.', labMenu, 'Choose']]) {
    const c = document.createElement('div'); c.className = 'mode'; c.innerHTML = `<div><h2>${name}</h2><p class="mute">${text}</p></div>`; c.append(button(label, fn, true)); l.append(c);
  }
  m.append(l);
  const rows = Object.entries(S.concept).filter(([t]) => CONCEPTS[t]).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n);
  if (rows.length) m.insertAdjacentHTML('beforeend', `<h2>Your concepts, weakest first</h2><table><tr><th>Concept</th><th>Solved first try</th><th>Named first try</th></tr>${rows.map(([t, c]) => `<tr><td>${CONCEPTS[t].name}</td><td>${c.ok} of ${c.n}</td><td>${S.naming[t] ? `${S.naming[t].ok} of ${S.naming[t].n}` : 'not yet'}</td></tr>`).join('')}</table>`);
  if (S.blunder.n) m.insertAdjacentHTML('beforeend', `<p class="mute" style="margin-top:14px">Blunders spotted: ${S.blunder.ok} of ${S.blunder.n}</p>`);
}
$('#home').onclick = menu;

try {
  [P, B] = await Promise.all(['puzzles', 'blunders'].map(f => fetch(`data/${f}.json`).then(r => r.json())));
  byId = new Map(P.map(p => [p.id, p])); await loadMine(); menu();
} catch (e) { $('#menu').innerHTML = '<h1>Could not load the puzzles</h1><p>Run <code>npm run data</code> in the project folder, then reload.</p>'; console.error(e); }
