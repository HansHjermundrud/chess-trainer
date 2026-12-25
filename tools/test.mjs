import puppeteer from 'puppeteer-core'; import { spawn } from 'node:child_process'; import { readFileSync, mkdirSync } from 'node:fs'; import assert from 'node:assert';
const PARTS = ['endgame', 'blunder', 'retry', 'hunt', 'mobile', 'mine'], part = process.argv[2];
if (!part) {
  const codes = await Promise.all(PARTS.map(p => new Promise(r => spawn(process.execPath, ['tools/test.mjs', p], { stdio: 'inherit' }).on('exit', c => r(c ?? 1)))));
  const failed = PARTS.filter((_, i) => codes[i]); console.log(failed.length ? 'FAILED: ' + failed.join(', ') : 'ALL OK'); process.exit(failed.length ? 1 : 0);
}
if (!PARTS.includes(part)) throw Error('unknown part ' + part);
const PORT = 5190 + PARTS.indexOf(part);
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
const srv = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.once('data', r));
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errors = [];
try {
  const pg = await br.newPage(); await pg.setViewport({ width: 1200, height: 800 });
  pg.on('pageerror', e => errors.push(e.message)); pg.on('console', m => m.type() === 'error' && errors.push(m.text()));
  // never use the real game file: tests get one made-up mistake
  const FAKE = { user: 'tester', games: 1, job: {}, items: [{ id: 'x-6', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', prev: 'g8f6', played: 'd2d3', line: ['f6h5'], best: 100, got: 5, good: ['h5f7'], move: 4, opp: 950, date: '2026-01-01', url: 'https://example.com', secs: 3 }] };
  await pg.setRequestInterception(true); pg.on('request', r => r.url().endsWith('/api/mine') ? r.respond({ contentType: 'application/json', body: JSON.stringify(FAKE) }) : r.continue());
  const shot = async n => shots && (await new Promise(r => setTimeout(r, 450)), pg.screenshot({ path: `${shots}/${n}.png` }));
  const has = (t, ms = 15000) => pg.waitForFunction(t => document.querySelector('main:not([hidden])')?.innerText.includes(t), { timeout: ms }, t);
  const click = t => pg.evaluate(t => { const b = [...document.querySelectorAll('main:not([hidden]) button')].find(b => b.innerText.startsWith(t)); if (!b) throw Error('no button ' + t); b.click(); }, t);
  const play = async m => { // real mouse clicks on the board
    const b = await (await pg.$('cg-board')).boundingBox(), white = await pg.$('.orientation-white'), q = b.width / 8;
    for (const s of [m.slice(0, 2), m.slice(2, 4)]) { let f = s.charCodeAt(0) - 97, r = 8 - +s[1]; if (!white) { f = 7 - f; r = 7 - r; } await pg.mouse.click(b.x + (f + .5) * q, b.y + (r + .5) * q); }
    if (m[4]) await click({ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[m[4]]);
  };
  const { Chess } = await import('../public/vendor/chess.js');
  const P = JSON.parse(readFileSync('public/data/puzzles.json')), B = JSON.parse(readFileSync('public/data/blunders.json'));
  const state = () => pg.evaluate(() => JSON.parse(localStorage.getItem('chess-trainer-v1')));
  await pg.goto(`http://localhost:${PORT}`); await has('How strong'); await click('I play now'); await has('Concept hunt'); await shot('menu');

  if (part === 'endgame') {
  // Endgame lab: a losing try is caught, taken back, then the right move is accepted
  await click('Choose'); await has('Endgame lab'); await shot('labmenu'); await click('Opposition: defend'); await has('Hold the draw');
  await play('e8d7'); await has('Take it back'); await has('lets it slip'); await shot('lab-slip'); await click('Take it back'); await has('Same position');
  await play('e8e7'); await has('Still a draw'); await shot('lab-ok'); await click('Menu'); await click('Choose'); await click('Opposition: attack'); await has('Leave the pawn alone'); await click('Show a good move'); await has('shown by the arrow'); await shot('lab-help'); await click('Menu'); console.log('ok endgame lab');

  }
  if (part === 'blunder') {
  await click('Judge'); await has('Which move is the blunder'); await shot('blunder');
  const sans = await pg.$$eval('#panel .stack button', b => b.map(x => x.innerText)); assert.equal(sans.length, 3);
  const r0 = (await state()).rating; await pg.click('#panel .stack button'); await has('Show the punishment');
  const s1 = await state(), diff = s1.rating - r0; assert(s1.blunder.ok ? diff > 0 && diff < 16 : diff < 0 && diff > -24, 'rating change ' + diff); await click('Show the punishment'); await has('The idea behind it', 20000); await has('How hard was that?'); await shot('blunder-done'); await click('Menu'); console.log('ok safe or blunder');

  }
  if (part === 'retry') {
  // Second chance: seed known missed puzzles, make a wrong move first in one, solve another cleanly
  const mate = P.find(p => p.t.includes('backRankMate') && p.m.split(' ').length === 4), prom = P.find(p => p.m.split(' ').some((m, i) => i % 2 && m[4]));
  for (const [p, wrong] of [[mate, true], [prom, false]]) {
    await pg.evaluate(id => { const s = JSON.parse(localStorage.getItem('chess-trainer-v1')); s.retry = { [id]: { step: 0, due: 0 } }; localStorage.setItem('chess-trainer-v1', JSON.stringify(s)); }, p.id);
    await pg.reload(); await has('Second chance'); await click('Retry'); await has('to move'); const ms = p.m.split(' ');
    if (wrong) { const g = new Chess(p.fen); g.move({ from: ms[0].slice(0, 2), to: ms[0].slice(2, 4), promotion: ms[0][4] }); const bad = g.moves({ verbose: true }).find(m => m.lan !== ms[1] && !m.promotion && !/#/.test(m.san));
      await play(bad.lan); await has('is answered by'); await shot('refuted'); await click('Take it back'); await has('Same position'); }
    for (let i = 1; i < ms.length; i += 2) { await new Promise(r => setTimeout(r, 900)); await play(ms[i]); }
    await has('It comes back in'); const s = await state(); assert.equal(s.retry[p.id].step, wrong ? 0 : 1); await click('Menu');
  }
  console.log('ok trial and error, promotion, scheduling');

  }
  if (part === 'hunt') {
  // Concept hunt start to finish; the test finds each puzzle by its position
  await click('Hunt'); const text = () => pg.$eval('#panel', e => e.innerText), layout = () => pg.$$eval('cg-board piece', p => p.map(x => x.className + x.style.transform).join());
  const answers = [];
  for (let k = 0; k < 4; k++) {
    await has('to move'); if (k === 0) await shot('hunt');
    for (let g = 0; g < 30; g++) { // wrong tries until "Show the move" appears, then use it
      const txt = await text(); if (txt.includes('Which idea')) break;
      if (txt.includes('Show the move')) { await click('Show the move'); await new Promise(r => setTimeout(r, 1700)); continue; }
      if (txt.includes('Take it back')) { await click('Take it back'); continue; }
      if (txt.includes('to move')) await anyMove();
      await new Promise(r => setTimeout(r, 400));
    }
    await has('Which idea made it work'); assert.equal((await pg.$$('textarea')).length, 0); assert.equal((await pg.$$('#panel .stack .idea')).length, 4);
    if (k === 0) { const before = await layout(); await click('Show the solution again'); await new Promise(r => setTimeout(r, 300)); assert.notEqual(await layout(), before, 'replay did not change the board'); await shot('name'); }
    for (let i = 0; i < 4 && !(await text()).includes('Next puzzle'); i++) await pg.evaluate(() => [...document.querySelectorAll('#panel .stack button')].find(b => !b.disabled).click());
    await has('How hard was that?'); const st = await state(), last = P.find(p => p.id === st.seen.at(-1)), t = st.recent.at(-1);
    assert(last.t.includes(t)); assert.equal(st.naming[t].n, 1); assert(!answers.includes(t), 'concept repeated: ' + t); answers.push(t);
    if (k === 0) { const a = st.rating; await click('Too easy'); await has('will be harder'); assert(Math.abs((await state()).rating - (a + 75)) < 1e-6);
      await click('Too hard'); assert(Math.abs((await state()).rating - (a - 75)) < 1e-6); await click('About right'); assert(Math.abs((await state()).rating - a) < 1e-6); await shot('named'); }
    if (k < 3) await click('Next puzzle');
  }
  async function anyMove() { // click own pieces until destinations appear, then the first destination
    const n = await pg.$$eval('cg-board piece', p => p.length);
    for (let i = 0; i < n; i++) {
      const c = await pg.evaluate(i => { const e = document.querySelectorAll('cg-board piece')[i]?.getBoundingClientRect(); return e && [e.x + e.width / 2, e.y + e.height / 2]; }, i); if (!c) return;
      await pg.mouse.click(...c); await new Promise(r => setTimeout(r, 60));
      const d = await pg.evaluate(() => { const e = document.querySelector('cg-board square.move-dest')?.getBoundingClientRect(); return e && [e.x + e.width / 2, e.y + e.height / 2]; });
      if (d) { await pg.mouse.click(...d); return; }
    }
  }
  await click('Menu'); await has('weakest first'); await shot('menu2'); console.log('ok concept hunt:', answers.join(', '));
  }
  if (part === 'mine') {
  await click('Train'); await has('1 mistake found'); await shot('mine-menu'); await click('Train'); await has('You played d3. Find something better'); await has('3 seconds'); await shot('mine');
  await click('What was wrong'); await has('d3 runs into Nxh5'); await click('Now find'); await has('Find something better');
  await play('d2d3'); await has('That is the move from the game'); await click('Take it back'); await has('Find something better');
  await play('a2a3'); await has('a3 is answered by Nxh5'); await click('Take it back'); await has('Show a good move');
  await play('h5f7'); await has('Qxf7# is better'); await shot('mine-done'); assert.equal((await state()).mine['x-6'].step, 0); await click('Menu'); await has('0 of your own mistakes');
  const api = (h, body) => fetch(`http://localhost:${PORT}/api/mine`, { method: 'POST', headers: h, body }).then(r => r.status);
  assert.equal(await api({}, '{"user":"tester"}'), 403); assert.equal(await api({ 'x-chess-trainer': '1' }, '{"user":"a;b/../c"}'), 400); assert.equal(await api({ 'x-chess-trainer': '1' }, '{"user":"tester","token":"bad token"}'), 400); console.log('ok own mistakes');
  }
  if (part === 'mobile') {
  await pg.setViewport({ width: 390, height: 800 }); await click('Judge'); await has('Which move'); await shot('mobile');
  assert(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow'); console.log('ok mobile');
  }
  assert.equal(P.length > 1000 && B.length > 100, true); assert.deepEqual(errors, []);
} finally { await br.close(); srv.kill(); }
