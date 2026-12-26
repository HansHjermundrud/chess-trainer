/* Opening trainer: read a line, play it from memory, answer the plan question, then play against the moves real players choose.
   app.js hands over its board and helpers in x. */
import { Chess } from '../vendor/chess.js';
import { COURSES } from './index.js';

const STEPS = [1, 3, 7, 21], LEVEL = 'rated 1100 to 1600';
const key = fen => fen.split(' ').slice(0, 4).join(' '), esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const lineOf = new Map(COURSES.flatMap(c => c.lines.map(l => [l.id, { c, l }])));
/* position -> course moves for the side that is being taught */
const book = new Map();
for (const { l } of lineOf.values()) { const g = new Chess(); for (const m of l.moves) { const k = key(g.fen()), mine = g.turn() === l.side, mv = g.move(m.san); if (mine) { if (!book.has(k)) book.set(k, []); book.get(k).push({ san: mv.san, note: m.note }); } } }
/* moves the line shares with the start of its course; those are played for you */
const shared = (c, l) => { const s = c.start.split(' '); let i = 0; while (i < s.length && l.moves[i]?.san === s[i]) i++; return i; };
const moveNo = i => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}`;

export function openings(x) {
  const { S, save, button, row, stack, say, wait, shuffle, engine, draw, make, menu, sideName, winChance, inWords, uci, $ } = x;
  S.open ||= {}; S.punish ||= {}; S.play ||= {};
  let D = { games: 0, reached: {}, tree: {}, mistakes: [] };
  const load = fetch('data/openings.json').then(r => r.json()).then(d => { D = d; }).catch(e => console.error(e));
  const isDue = v => v && v.step < STEPS.length && v.due <= Date.now();
  const dueLines = () => [...lineOf.values()].filter(({ l }) => isDue(S.open[l.id]));
  const mistakesOf = c => D.mistakes.filter(m => !c || m.c.includes(c.id));
  const waiting = c => { const a = mistakesOf(c); return [...a.filter(m => isDue(S.punish[m.id])), ...a.filter(m => !S.punish[m.id])]; };
  const later = (store, id, ok) => { const step = ok ? Math.min((store[id]?.step ?? -1) + 1, STEPS.length) : 0; store[id] = { step, due: Date.now() + (STEPS[step] || 0) * 864e5 }; save(); return step >= STEPS.length ? 'You know this one now, so it will not come back.' : `It comes back in ${STEPS[step]} day${STEPS[step] > 1 ? 's' : ''}.`; };
  const share = (fen, san) => { const t = D.tree[key(fen)]; return t && t[1][san] ? Math.round(100 * t[1][san] / t[0]) : null; };
  const stat = (fen, san) => {
    const p = share(fen, san), t = D.tree[key(fen)]; if (!t) return '';
    const other = Object.keys(t[1]).filter(m => m !== san).slice(0, 2).map(m => `${m} (${share(fen, m)}%)`).filter(m => !m.includes('(0%)'));
    return `<p class="mute">${p ? `${p}% of players ${LEVEL} choose this here.` : 'Few players at your level choose this.'}${other.length ? ` Also common: ${other.join(' and ')}.` : ''}</p>`;
  };
  const head = (c, l) => `<p class="mute">${c.name}${l ? `: ${esc(l.name)}` : ''}</p>`;
  const status = l => { const s = S.open[l.id]; return !s ? 'new' : isDue(s) ? 'ready to repeat' : s.step >= STEPS.length ? 'known' : 'learning'; };

  /* ---------- all openings ---------- */
  async function home() {
    x.leave(); $('#play').hidden = true; const m = $('#menu'), id = x.next(); m.hidden = false; await load; if (id !== x.run) return;
    const d = dueLines().length, p = waiting().length;
    m.innerHTML = '<h1>Openings</h1><p>Learn why each move is played, then try it against the moves people around your level really choose. Start with one opening as White, one against 1.e4 and one against 1.d4.</p>';
    m.append(row(...(d ? [button(`Repeat what you learned (${d})`, review, true)] : []), ...(p ? [button('Punish common mistakes', () => punish(null))] : []), button('Menu', menu)));
    for (const g of ['White: 1.e4', 'White: 1.d4', 'Black against 1.e4', 'Black against 1.d4']) {
      const h = document.createElement('h2'); h.textContent = g; const l = document.createElement('div'); l.className = 'list wide';
      for (const c of COURSES.filter(c => c.group === g)) {
        const b = button(c.name, () => course(c)), i = document.createElement('span'), started = c.lines.filter(l => S.open[l.id]).length, pct = D.reached[c.id] / D.games * 100; i.className = 'idea';
        i.textContent = `${started} of ${c.lines.length} lines started${pct ? `. Seen in ${pct < 1 ? 'under 1' : Math.round(pct)}% of games` : ''}`; b.append(i); l.append(b);
      }
      m.append(h, l);
    }
    if (D.games) m.insertAdjacentHTML('beforeend', `<p class="mute" style="margin-top:18px">Numbers come from ${D.games.toLocaleString('en')} rapid games on Lichess between players ${LEVEL}.</p>`);
  }

  /* ---------- one opening ---------- */
  function course(c) {
    x.openBoard(); x.game = new Chess(); x.me = c.side; let last; for (const s of c.start.split(' ')) last = x.game.move(s); draw({ last: [last.from, last.to] });
    const ul = a => `<ul>${a.map(t => `<li>${t}</li>`).join('')}</ul>`, n = waiting(c).length, next = c.lines.find(l => !S.open[l.id]);
    const lines = document.createElement('div'); lines.className = 'stack';
    for (const l of c.lines) { const b = button(l.name, () => read(c, l)), i = document.createElement('span'); i.className = 'idea'; i.textContent = `${l.when} You play ${sideName(l.side)}. (${status(l)})`; b.append(i); lines.append(b); }
    const h = document.createElement('h3'); h.textContent = 'Lines';
    say(`<h2>${c.name}</h2><p>${c.idea}</p>`, row(...(next ? [button(next === c.lines[0] ? 'Start with the first line' : 'Next new line', () => read(c, next), true)] : []), button('Play against real moves', () => practise(c), !next), ...(n ? [button(`Punish mistakes (${n})`, () => punish(c))] : []), button('All openings', home)), h, lines);
    const started = c.lines.some(l => S.open[l.id]);   // plans first for a newcomer, lines first when you come back
    (started ? lines : h).insertAdjacentHTML(started ? 'afterend' : 'beforebegin', `<div class="note"><h3>Your plan</h3>${ul(c.you)}<h3>What the opponent wants</h3>${ul(c.they)}<h3>The pawns</h3><p>${c.structure}</p><h3>The usual mistake</h3><p>${c.mistake}</p></div>`);
  }

  /* ---------- step 1: read the line ---------- */
  function read(c, l) {
    const id = x.openBoard(), g = new Chess(), fens = [g.fen()], mv = []; for (const m of l.moves) { mv.push(g.move(m.san)); fens.push(g.fen()); }
    let i = shared(c, l);
    const show = n => {
      i = Math.max(0, Math.min(mv.length, n)); x.game = new Chess(fens[i]); x.me = l.side; const m = mv[i - 1]; draw({ last: m && [m.from, m.to] });
      const list = document.createElement('div'); list.className = 'moves';
      mv.forEach((v, k) => { if (k % 2 === 0) { const s = document.createElement('span'); s.textContent = `${k / 2 + 1}.`; list.append(s); } const b = document.createElement('button'); b.textContent = v.san; if (k === i - 1) b.setAttribute('aria-current', 'true'); b.onclick = () => show(k + 1); list.append(b); });
      const mine = m && m.color === l.side, note = m && l.moves[i - 1].note;
      const text = document.createElement('div'); text.innerHTML = `<h2>${m ? `${moveNo(i - 1)} ${m.san}` : 'Starting position'}</h2><p>${m ? note || (mine ? 'A normal developing move.' : `${sideName(m.color)}'s reply.`) : `${esc(l.when)} You play ${sideName(l.side)}.`}</p>${m && !mine ? stat(fens[i - 1], m.san) : ''}`;
      // the text changes length, so it goes below the buttons: they must not move while you click through
      say(head(c, l), list, row(button('Back', () => show(i - 1)), i < mv.length ? button('Next move', () => show(i + 1), true) : button('Now play it yourself', () => drill(c, l), true), ...(i < mv.length ? [button('Skip to playing', () => drill(c, l))] : [])), text, row(button('Back to the opening', () => course(c))));
    };
    x.keys = k => { if (id === x.run) show(i + k); }; show(i);
  }

  /* ---------- step 2: play it from memory, with free trial and error ---------- */
  async function drill(c, l, repeat) {
    const id = x.openBoard(), title = head(c, l), n0 = shared(c, l); x.game = new Chess(); x.me = l.side; draw(); let i = 0, last, slips = 0, note = '';
    say(`${title}<p class="mute">Setting up the opening…</p>`);
    while (i < n0) { await wait(350); if (id !== x.run) return; last = make(l.moves[i++].san); }
    const step = async () => {
      while (i < l.moves.length && x.game.turn() !== l.side) {
        const m = l.moves[i], before = x.game.fen(); await wait(note ? 700 : 450); if (id !== x.run) return;
        last = make(m.san); i++; note += `<p><b>${last.san}</b> is ${sideName(last.color)}'s reply. ${m.note}</p>${stat(before, last.san)}`;
      }
      if (i >= l.moves.length) return quiz(c, l, slips, note, repeat); ask(note);
    };
    let tries = 0, hint = false;
    const ask = msg => {
      const src = new Chess(x.game.fen()).move(l.moves[i].san).from; x.onMove = played;
      draw({ canMove: true, last: last && [last.from, last.to], shapes: hint ? [{ orig: src, brush: 'green' }] : [] });
      say(`${title}<h2>Your move as ${sideName(l.side)}</h2>${msg || '<p>Play the line from memory. Wrong tries are fine.</p>'}`, row(...(hint ? [] : [button('Hint: which piece', () => { hint = true; slips++; ask(msg); })]), ...(tries >= 2 || hint ? [button('Show the move', () => { slips++; right(); })] : [])), row(button('Read the line again', () => read(c, l)), button('Back to the opening', () => course(c))));
    };
    const right = () => { x.onMove = null; const m = l.moves[i++]; last = make(m.san); tries = 0; hint = false; note = `<p><b class="good">${last.san}</b>. ${m.note}</p>`; say(`${title}${note}`); step(); };
    const played = async m => {
      const want = new Chess(x.game.fen()).move(l.moves[i].san).lan; if (m === want) return right();
      x.onMove = null; const before = x.game.fen(), mv = make(m), back = () => { x.game = new Chess(before); ask('<p>Same position again. What does this move need to do?</p>'); };
      say(`${title}<p>You played <b>${mv.san}</b>. Checking…</p>`); const v = await judge(before, m); if (id !== x.run) return;
      if (v.over || v.loss < 5) return say(`${title}<h2>${mv.san} is playable too</h2><p>It is a sound move, but this line uses another one. It does not count as a mistake.</p>`, row(button('Take it back', back, true)));
      tries++; slips++; const r = make(v.reply);
      say(`${title}<h2 class="bad">${mv.san} is answered by ${r.san}</h2><p>You would be ${inWords(v.now)}. ${v.loss >= 15 ? 'That is a serious mistake.' : 'It is not a disaster, but there is something better.'}</p>`, row(button('Take it back', back, true)));
    };
    step();
  }
  /* what a move costs in winning chances, and the best reply to it */
  async function judge(before, m) {
    const g = new Chess(before); g.move(uci(m)); if (g.isCheckmate()) return { loss: 0, now: 100, over: true };
    const a = await engine(before, 600), b = g.isGameOver() ? { cp: 0, best: null } : await engine(g.fen(), 600), now = 100 - winChance(b.cp);
    return { loss: winChance(a.cp) - now, now, reply: b.best, best: a.best, over: g.isGameOver() && winChance(a.cp) <= 55 };
  }

  /* ---------- step 3: what is the plan? ---------- */
  function quiz(c, l, slips, note, repeat) {
    x.onMove = null; draw({ last: x.lastMove() }); let first = true; const title = head(c, l), options = shuffle([[...l.right, true], ...l.wrong]);
    const ask = (msg, out) => say(`${title}${msg}<h2>${esc(l.q)}</h2>`, stack(...options.map(o => { const b = button(o[0], () => {
      if (!o[2]) { first = false; return ask(`<p><b class="bad">Not this one.</b> ${o[1]}</p>`, [...out, o]); }
      const ok = !slips && first, when = later(S.open, l.id, ok), i = c.lines.indexOf(l), next = c.lines.slice(i + 1).find(l => !S.open[l.id]);
      say(`${title}<h2 class="good">${first ? 'Yes' : 'That is it'}: ${o[0]}</h2><p>${o[1]}</p><div class="note"><h3>${ok ? 'Clean from memory' : 'Line finished'}</h3><p>${ok ? '' : `${slips ? `${slips} slip${slips > 1 ? 's' : ''} or hint${slips > 1 ? 's' : ''} on the way. ` : ''}`}${when}</p></div>`,
        row(...(repeat && dueLines().length ? [button('Next', review, true)] : !repeat && next ? [button('Next new line', () => read(c, next), true)] : []), ...(ok ? [] : [button('Play it again', () => drill(c, l))]), button('Play against real moves', () => practise(c)), button('Back to the opening', () => course(c))));
    }); b.disabled = out.includes(o); return b; })));
    ask(note, []);
  }
  const review = () => { const d = dueLines()[0]; return d ? drill(d.c, d.l, true) : home(); };

  /* ---------- step 4: play against the moves real players choose ---------- */
  async function practise(c) {
    const id = x.openBoard(), title = `<p class="mute">${c.name}: against real moves</p>`, GOAL = 8; let last, count = 0, slips = 0, tries = 0, caught = 0;
    await load; if (id !== x.run) return; x.game = new Chess(); x.me = c.side; draw(); say(`${title}<p>Your opponent picks moves as often as players ${LEVEL} do, mistakes included.</p>`);
    for (const s of c.start.split(' ')) { await wait(350); if (id !== x.run) return; last = make(s); }
    const reply = async note => {
      if (x.game.isGameOver() || count >= GOAL) return finish(note);
      const before = x.game.fen(), t = D.tree[key(before)]; let m, real = '';
      if (t) { const all = Object.entries(t[1]); let r = Math.random() * all.reduce((a, [, n]) => a + n, 0); m = (all.find(([, n]) => (r -= n) <= 0) || all[0])[0]; real = ` ${share(before, m) || 'Under 1'}% of players do.`; } else m = (await engine(before, 200)).best;
      await wait(500); if (id !== x.run) return; last = make(m); if (x.game.isGameOver()) return finish(note);
      ask(`${note}<p>${sideName(last.color)} played <b>${last.san}</b>.${real}</p>`);
    };
    const wrongBy = () => D.mistakes.find(m => m.id === x.game.fen().split(' ').slice(0, 2).join(' '));
    const ask = msg => { x.onMove = played; draw({ canMove: true, last: [last.from, last.to] }); say(`${title}<h2>Your move (${count + 1} of ${GOAL})</h2>${msg}`, row(...(tries >= 2 ? [button('Show a good move', async () => { const f = x.game.fen(), b = book.get(key(f))?.[0]?.san || (await engine(f, 800)).best; if (id !== x.run || x.game.fen() !== f) return; accept(b, true); })] : []), button('Start over', () => practise(c)), button('Back to the opening', () => course(c)))); };
    const accept = (m, shown, text) => { x.onMove = null; const b = book.get(key(x.game.fen())), was = wrongBy(); last = make(m); const n = b?.find(o => o.san === last.san); if (was && !tries && !shown) caught++; count++; tries = 0;
      const note = `<p><b class="good">${last.san}</b>. ${n?.note || text || 'A sound move.'}${was ? ` ${sideName(x.game.turn())}'s last move was a common mistake${shown ? '' : ', and you used it'}.` : ''}</p>`; say(`${title}${note}`); reply(note); };
    const played = async m => {
      const before = x.game.fen(), san = new Chess(before).move(uci(m)).san, was = wrongBy(), prev = last; if (book.get(key(before))?.some(o => o.san === san)) return accept(m);
      x.onMove = null; make(m); say(`${title}<p>You played <b>${san}</b>. Checking…</p>`); const v = await judge(before, m); if (id !== x.run) return;
      if (v.over || v.loss < 10) { x.game = new Chess(before); return accept(m, false, v.loss < 3 ? 'As good as anything here.' : 'Playable, though not the most precise.'); }
      slips++; tries++; const r = v.reply && make(v.reply);
      say(`${title}<h2 class="bad">${r ? `${san} is answered by ${r.san}` : `${san} ends the game in a draw`}</h2><p>You would be ${inWords(v.now)}. ${was && tries === 1 ? 'Look again: your opponent\'s last move was a mistake.' : 'There is something better.'}</p>`, row(button('Take it back', () => { x.game = new Chess(before); last = prev; ask('<p>Same position again. What did the reply show you?</p>'); }, true)));
    };
    const finish = async note => {
      x.onMove = null; draw({ last: [last.from, last.to] }); const over = x.game.isCheckmate(); say(`${title}${note}<p class="mute">Judging the position…</p>`); const e = over ? { cp: -10000 } : x.game.isGameOver() ? { cp: 0 } : await engine(x.game.fen(), 1000); if (id !== x.run) return;
      const w = x.game.turn() === x.me ? winChance(e.cp) : 100 - winChance(e.cp), p = S.play[c.id] ||= { n: 0, clean: 0 }; p.n++; if (!slips) p.clean++; save();
      say(`${title}<h2 class="${w >= 40 ? 'good' : 'bad'}">${over ? 'Checkmate' : `Opening done. You are ${inWords(w)}`}</h2><p>${slips ? `Moves taken back: ${slips}.` : 'No moves taken back.'}${caught ? ` Mistakes you used: ${caught}.` : ''} You have played ${p.n} of these, ${p.clean} without a slip.</p><div class="note"><h3>From here</h3><ul>${c.you.map(t => `<li>${t}</li>`).join('')}</ul></div>`, row(button('Play another', () => practise(c), true), button('Back to the opening', () => course(c))));
    };
    x.game.turn() === c.side ? ask('<p>Your move.</p>') : reply('');
  }

  /* ---------- common mistakes from real games ---------- */
  async function punish(c) {
    const id = x.openBoard(); await load; if (id !== x.run) return; const list = waiting(c), q = list[0], leave = () => c ? course(c) : home(); if (!q) return leave();
    const name = COURSES.find(o => o.id === (c ? c.id : q.c.at(-1))).name, title = `<p class="mute">Punish the mistake: ${name}</p>`, pct = Math.round(100 * q.n / q.of); let tries = 0, slips = 0;
    x.game = new Chess(q.fen); x.me = q.side; draw(); const them = sideName(x.game.turn()); say(`${title}<p>${them} to move. Watch what they play.</p>`); await wait(1000); if (id !== x.run) return; let last = make(q.san); const fen = x.game.fen();
    const ask = (msg = '') => { x.game = new Chess(fen); x.onMove = played; draw({ canMove: true, last: [last.from, last.to] }); say(`${title}<h2>${last.san} is a mistake. What is your answer?</h2>${msg}<p>${pct}% of players ${LEVEL} play it here.</p>`, row(...(tries >= 2 ? [button('Show the answer', () => { slips++; done(q.good[0]); })] : []), button('Leave', leave))); };
    const played = async m => {
      if (q.good.includes(m)) return done(m); x.onMove = null; const mv = make(m); say(`${title}<p>Checking <b>${mv.san}</b>…</p>`); if (x.game.isCheckmate()) return done(m);
      const r = x.game.isGameOver() ? { cp: 0 } : await engine(x.game.fen(), 1000); if (id !== x.run) return; const w = 100 - winChance(r.cp); if (q.now - w <= 8) return done(m);
      tries++; slips++; const a = r.best && make(r.best); say(`${title}<h2 class="bad">${a ? `${mv.san} is answered by ${a.san}` : `${mv.san} ends the game in a draw`}</h2><p>You would be ${inWords(w)}. There is more in this position.</p>`, row(button('Take it back', () => ask('<p>Same position again.</p>'), true)));
    };
    const done = m => {
      x.onMove = null; x.game = new Chess(fen); const mv = make(m), when = later(S.punish, q.id, !slips), better = new Chess(q.fen).move(uci(q.better)).san;
      const show = async () => { const t = ++x.token; x.game = new Chess(fen); draw({ last: [last.from, last.to] }); for (const s of q.line) { await wait(900); if (id !== x.run || t !== x.token) return; make(s); } };
      say(`${title}<h2 class="good">${mv.san}</h2><p>${q.why || 'This keeps the advantage.'}</p><p>${them} should have played <b>${better}</b>.</p><p class="mute">${when}</p>`, row(...(waiting(c).length ? [button('Next', () => punish(c), true)] : []), button('Play it out', show), button('Leave', leave)));
    };
    ask();
  }
  return { home, due: () => dueLines().length };
}
