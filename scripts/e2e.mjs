// End-to-end test. Needs `npm run dev` (or preview) running. Usage:
//   E2E_URL=http://localhost:5173 E2E_DEPTH=10 E2E_SHOTS=<dir> node scripts/e2e.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';

const URL_ = process.env.E2E_URL || 'http://localhost:5173';
const DEPTH = Number(process.env.E2E_DEPTH || 10);
const SHOTS = process.env.E2E_SHOTS || '.';
mkdirSync(SHOTS, { recursive: true });

const GAME = [
  '1. b3 e5', '2. Bb2 Nc6', '3. Nf3 d6', '4. e4 Nf6', '5. Nc3 Bg4', '6. Bc4 Bxf3', '7. Qxf3 Be7',
  '8. O-O-O O-O', '9. Kb1 b6', '10. Bd5 Nb4', '11. Bxa8 Qxa8', '12. Ba3 Nxe4', '13. Qxe4 Qxe4',
  '14. Nxe4 Nd5', '15. Bb2 f6', '16. h4 h5', '17. g3 g6', '18. d4 Kh7', '19. a4 Nb4', '20. dxe5 fxe5',
  '21. Nc3 Rxf2', '22. Rhf1 Rxf1', '23. Rxf1 Bf8',
].join('\n');

let failed = 0;
const ok = (c, msg) => {
  console.log((c ? 'PASS ' : 'FAIL ') + msg);
  if (!c) failed++;
};

// E2E_PROFILE=<dir>: persistent profile (cached reviews survive between runs, used for the pixel baseline).
// E2E_MOBILE_ONLY=1: run only the responsive section. E2E_BASELINE_OUT=<png>: write the 1280x800 baseline there.
// E2E_BASELINE=<png>: compare the 1280x800 review screenshot against it (0 differing pixels expected).
const MOBILE_ONLY = !!process.env.E2E_MOBILE_ONLY;
let browser, ctx;
if (process.env.E2E_PROFILE) {
  ctx = await chromium.launchPersistentContext(process.env.E2E_PROFILE, { channel: 'msedge', headless: true, viewport: { width: 1280, height: 900 } });
  browser = ctx;
} else {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
}
await ctx.addInitScript(([d, mp]) => {
  if (!localStorage.getItem('chess-review-settings'))
    localStorage.setItem('chess-review-settings', JSON.stringify({ engine: 'browser', mode: 'depth', depth: d, movetime: 1000, threads: Math.max(1, (navigator.hardwareConcurrency || 4) - 1), hash: 256, multipv: mp }));
}, [DEPTH, Number(process.env.E2E_MPV || 3)]);
if (process.env.E2E_POOL) {
  const [n, threads] = process.env.E2E_POOL.split('x').map(Number);
  await ctx.addInitScript((o) => { window.__POOL = o; }, { n, threads });
}
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 200)));

async function review() {
  await page.goto(URL_);
  await page.getByTestId('nav-new').click();
  if (await page.getByTestId('show-manual').count()) await page.getByTestId('show-manual').click();
  await page.getByTestId('pgn-input').fill(GAME);
  await page.getByTestId('review-btn').click();
  await page.getByTestId('board').waitFor();
}

if (!MOBILE_ONLY) {
await page.goto(URL_);
await page.getByTestId('nav-new').click();
ok(await page.evaluate(() => crossOriginIsolated), 'crossOriginIsolated is true');
await page.screenshot({ path: join(SHOTS, '1-input.png') });

// first run (uncached)
await page.evaluate(() => indexedDB.databases().then((ds) => ds.forEach((d) => indexedDB.deleteDatabase(d.name))));
const t0 = Date.now();
await review();
await page.getByTestId('summary').waitFor({ timeout: 1_200_000 });
const wall = (Date.now() - t0) / 1000;
console.log(`review wall time (depth ${DEPTH}): ${wall.toFixed(1)} s`);
const build = await page.evaluate(() => window.__engine?.build);
const notes = await page.evaluate(() => window.__engine?.notes);
console.log('engine build:', build, JSON.stringify(notes));
console.log('TIMING depth=' + DEPTH + ' pool=' + (process.env.E2E_POOL || 'auto') + ' total=' + wall.toFixed(1) + 's');
console.log('pool:', await page.evaluate(() => window.__pool?.describe?.()));
ok(!!build, 'engine loaded');

ok((await page.getByTestId('movelist').getByTestId('cicon').count()) >= 46, 'all 46 moves show an icon');
ok((await page.getByTestId('acc-w').innerText()).length > 0 && (await page.getByTestId('acc-b').innerText()).length > 0, 'summary shows accuracy for both players: ' + (await page.getByTestId('acc-w').innerText()) + ' / ' + (await page.getByTestId('acc-b').innerText()));
await page.screenshot({ path: join(SHOTS, '2-review.png') });

// click a move
await page.getByTestId('move').nth(10).click();
ok(await page.getByTestId('board').isVisible(), 'board visible');
ok(await page.getByTestId('evalbar').isVisible(), 'eval bar visible');
ok((await page.getByTestId('explanation').innerText()).length > 5, 'explanation: ' + (await page.getByTestId('explanation').innerText()).slice(0, 80));
ok((await page.locator('svg line, svg path, svg polygon').count()) > 0, 'arrow/svg overlay present');
await page.screenshot({ path: join(SHOTS, '3-move.png') });

// find a mistake/blunder
const bad = page.locator('[data-testid="move"] [data-class="blunder"], [data-testid="move"] [data-class="mistake"]').first();
if (await bad.count()) {
  await bad.click();
  await page.screenshot({ path: join(SHOTS, '4-mistake.png') });
}

// explore: play a legal move from the current position via click-to-move
await page.getByTestId('move').nth(4).click();
const fen = await page.getByTestId('board').getAttribute('data-fen');
const turn = fen.split(' ')[1];
// play an a-pawn move for the side to move
const [from, to] = turn === 'w' ? ['a2', 'a3'] : ['a7', 'a6'];
await page.locator(`#chessboard-square-${from}`).click();
await page.locator(`#chessboard-square-${to}`).click();
await page.getByTestId('variation').first().waitFor({ timeout: 10_000 });
ok(true, 'explore move created a variation');
await page.getByTestId('coach-label').waitFor({ timeout: 60_000 });
ok((await page.getByTestId('coach-label').innerText()).length > 0, 'variation move has label: ' + (await page.getByTestId('coach-label').innerText()));
ok((await page.getByTestId('eval-after').count()) > 0, 'variation move has eval');
await page.screenshot({ path: join(SHOTS, '5-variation.png') });
await page.getByTestId('back-main').click();
ok((await page.getByTestId('back-main').count()) === 0, 'Back to main line works');

// board variations: drag a non-game move mid-review, then keep playing both colours
{
  await page.getByTestId('move').nth(20).click();
  const dragMove = async (from, to) => {
    const a = await page.locator(`#chessboard-square-${from}`).boundingBox();
    const b = await page.locator(`#chessboard-square-${to}`).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 5, a.y + a.height / 2 + 5, { steps: 3 });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
  };
  const varIcons = () => page.getByTestId('variation').last().getByTestId('cicon').count();
  let lastFen = await page.getByTestId('board').getAttribute('data-fen');
  const sides = new Set();
  for (let i = 0; i < 4; i++) {
    const g = new Chess(lastFen);
    sides.add(g.turn());
    // quiet last-listed move: differs from the game's next move in practice (the game plays its own choice)
    const cand = g.moves({ verbose: true }).filter((m) => !m.captured);
    const m = cand[cand.length - 1];
    await page.waitForTimeout(600);
    for (let attempt = 0; attempt < 3; attempt++) {
      await dragMove(m.from, m.to);
      const moved = await page.waitForFunction((f) => document.querySelector('[data-testid="board"]')?.getAttribute('data-fen') !== f, lastFen, { timeout: 3000 }).then(() => true, () => false);
      if (moved) break;
    }
    lastFen = await page.getByTestId('board').getAttribute('data-fen');
    ok(new Chess(lastFen).turn() !== g.turn(), `dragged move ${i + 1} (${m.san}) played`);
    if (i === 0) {
      await page.getByTestId('variation').last().waitFor({ timeout: 5000 }).catch(() => {});
      ok((await page.getByTestId('variation').count()) > 0, 'side line appears in move list after dragging a non-game move');
    }
    const t = Date.now();
    while (Date.now() - t < 20_000 && (await varIcons()) < i + 1) await page.waitForTimeout(200);
    ok((await varIcons()) >= i + 1, `side-line move ${i + 1} gets a classification icon`);
    ok(await page.getByTestId('badge').isVisible().catch(() => false), `board badge shows on side-line move ${i + 1}`);
  }
  ok(sides.size === 2, 'side-line moves played for both colours');
  await page.screenshot({ path: join(SHOTS, '5b-board-variation.png') });
  await page.getByTestId('back-main').click();
}

// keyboard
const before = await page.getByTestId('board').getAttribute('data-fen');
await page.keyboard.press('ArrowRight');
ok((await page.getByTestId('board').getAttribute('data-fen')) !== before, 'ArrowRight moves forward');

// history
await page.getByTestId('nav-history').click();
await page.getByTestId('history-row').first().waitFor({ timeout: 5000 }).catch(() => {});
ok((await page.getByTestId('history-row').count()) >= 1, 'history lists the review');
await page.screenshot({ path: join(SHOTS, '6-history.png') });

// ---- new features (#14-#18) ----
await page.goto(URL_);
await page.getByTestId('nav-new').click();
if (await page.getByTestId('show-manual').count()) await page.getByTestId('show-manual').click();
await page.getByTestId('pgn-input').fill(GAME);
await page.getByTestId('review-btn').click();
await page.getByTestId('summary').waitFor({ timeout: 60_000 });

// coach summary
await page.getByTestId('coach-summary').waitFor({ timeout: 10_000 }).catch(() => {});
const headline = (await page.locator('.cs-headline').count()) ? await page.locator('.cs-headline').first().innerText() : '';
ok(headline.length > 5, 'coach summary shows headline: ' + headline);
ok((await page.locator('.coach-summary li').count()) > 0, 'coach summary shows lessons (' + (await page.locator('.coach-summary li').count()) + ')');
await page.screenshot({ path: join(SHOTS, '7-summary.png') });

// opening explorer
await page.getByTestId('move').first().click();
for (let i = 0; i < 60 && !(await page.getByTestId('prev').isDisabled()); i++) await page.getByTestId('prev').click();
ok((await page.getByTestId('board').getAttribute('data-fen')).startsWith('rnbqkbnr/pppppppp'), 'at start position');
await page.getByTestId('opening-explorer').waitFor({ timeout: 5000 }).catch(() => {});
const oeN = await page.getByTestId('oe-move').count();
ok(oeN > 0, 'opening explorer shows book moves at start: ' + oeN);
await page.screenshot({ path: join(SHOTS, '8-explorer.png') });
const fen0 = await page.getByTestId('board').getAttribute('data-fen');
await page.getByTestId('oe-move').nth(oeN > 1 ? 1 : 0).click();
await page.waitForFunction((f) => document.querySelector('[data-testid="board"]')?.getAttribute('data-fen') !== f, fen0, { timeout: 10_000 }).catch(() => {});
ok((await page.getByTestId('board').getAttribute('data-fen')) !== fen0, 'clicking a book move plays it');

// play from here
if (await page.getByTestId('back-main').count()) await page.getByTestId('back-main').click();
await page.getByTestId('move').nth(7).click();
await page.getByTestId('play-from-here').click();
await page.getByTestId('play-engine').waitFor();
await page.screenshot({ path: join(SHOTS, '9-play-setup.png') });
const pfen = await page.getByTestId('board').last().getAttribute('data-fen');
const pturn = pfen.split(' ')[1];
await page.getByTestId('play-color-' + pturn).click();
await page.getByTestId('play-start').click();
await page.getByTestId('play-status').waitFor();
const pb = page.getByTestId('play-engine').getByTestId('board');
const [pf, pt] = pturn === 'w' ? ['a2', 'a3'] : ['a7', 'a6'];
await pb.locator(`#chessboard-square-${pf}`).click();
await pb.locator(`#chessboard-square-${pt}`).click();
ok((await page.getByTestId('play-moves').innerText()).length > 0, 'legal move accepted in play mode: ' + (await page.getByTestId('play-moves').innerText()));
let replied = false;
const tp = Date.now();
while (Date.now() - tp < 5000) {
  const t = await page.getByTestId('play-moves').innerText();
  if (t.trim().split(/\s+/).filter((x) => !/^\d+\.+$/.test(x)).length >= 2) { replied = true; break; }
  await page.waitForTimeout(100);
}
ok(replied, `engine replied within 5s (${Date.now() - tp} ms): ` + (await page.getByTestId('play-moves').innerText()));
await page.screenshot({ path: join(SHOTS, '10-play.png') });
await page.waitForFunction(() => !document.querySelector('[data-testid="play-undo"]')?.disabled, null, { timeout: 5000 }).catch(() => {});
await page.getByTestId('play-undo').click();
ok((await page.getByTestId('play-moves').innerText()).trim() === '', 'Undo takes back the move');
await page.getByTestId('play-exit').click();
ok((await page.getByTestId('play-engine').count()) === 0 && (await page.getByTestId('board').isVisible()), 'Exit returns to review');

// puzzles from History
await page.getByTestId('nav-history').click();
await page.getByTestId('practise-mistakes').click();
await page.getByTestId('puzzle-board').waitFor({ timeout: 10_000 });
ok(true, 'Practise mistakes opens a puzzle');
await page.screenshot({ path: join(SHOTS, '11-puzzle.png') });
{
  const sol = await page.getByTestId('puzzle-board').getAttribute('data-solution');
  const pzfen = await page.getByTestId('puzzle-board').getByTestId('board').getAttribute('data-fen');
  const g = new Chess(pzfen);
  const wrong = g.moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion || '') !== sol);
  const bb = page.getByTestId('puzzle-board');
  await bb.locator(`#chessboard-square-${wrong.from}`).click();
  await bb.locator(`#chessboard-square-${wrong.to}`).click();
  await page.getByTestId('puzzle-wrong').waitFor({ timeout: 5000 }).catch(() => {});
  ok((await page.getByTestId('puzzle-wrong').count()) > 0, 'wrong puzzle move says try again');
  await page.getByTestId('puzzle-solution').click();
  await page.getByTestId('puzzle-next').waitFor({ timeout: 5000 }).catch(() => {});
  ok((await page.getByTestId('puzzle-next').count()) > 0 && (await page.getByText('Solution shown').count()) > 0, 'Show solution works');
  await page.screenshot({ path: join(SHOTS, '12-puzzle-solution.png') });
}

// import (mocked network)
const MPGN = '[Event "Live Chess"]\n[White "mockuser"]\n[Black "rival"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0';
const cors = { 'access-control-allow-origin': '*' };
await page.route('https://api.chess.com/**', (r) => {
  const u = r.request().url();
  if (u.endsWith('/games/archives')) return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/mockuser/games/2025/01'] }) });
  return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ games: [{ pgn: MPGN, white: { username: 'mockuser', result: 'win' }, black: { username: 'rival', result: 'resigned' }, end_time: 1735700000, time_class: 'rapid', url: 'https://www.chess.com/game/live/1' }] }) });
});
await page.route('https://lichess.org/api/**', (r) => r.fulfill({ status: 200, headers: cors, contentType: 'application/x-ndjson', body: JSON.stringify({ id: 'abc', pgn: MPGN.replace('mockuser', 'limock'), players: { white: { user: { name: 'limock' } }, black: { user: { name: 'rival' } } }, status: 'mate', winner: 'white', createdAt: 1735700000000, speed: 'blitz' }) + '\n' }));
await page.goto(URL_);
await page.getByTestId('nav-new').click();
await page.getByTestId('import-site').selectOption('lichess');
await page.getByTestId('import-user').fill('limock');
await page.getByTestId('import-fetch').click();
await page.getByTestId('import-list').waitFor({ timeout: 5000 }).catch(() => {});
ok((await page.getByTestId('import-list').locator('li').count()) === 1, 'lichess username fetch lists games');
await page.getByTestId('import-site').selectOption('chesscom');
await page.getByTestId('import-user').fill('mockuser');
await page.getByTestId('import-fetch').click();
await page.getByTestId('import-list').waitFor({ timeout: 5000 }).catch(() => {});
ok((await page.getByTestId('import-list').locator('li').count()) === 1, 'chess.com username fetch lists games');
await page.screenshot({ path: join(SHOTS, '13-import.png') });
await page.getByTestId('import-review-0').click();
await page.getByTestId('board').waitFor({ timeout: 10_000 }).catch(() => {});
ok(await page.getByTestId('board').isVisible().catch(() => false), 'Review on imported game starts a review');
await page.getByTestId('summary').waitFor({ timeout: 120_000 }).catch(() => {});
ok((await page.getByTestId('summary').count()) > 0, 'imported review completes');
await page.screenshot({ path: join(SHOTS, '14-imported.png') });

// cached reload
await page.reload();
await page.goto(URL_);
await page.getByTestId('nav-new').click();
if (await page.getByTestId('show-manual').count()) await page.getByTestId('show-manual').click();
await page.getByTestId('pgn-input').fill(GAME);
const t1 = Date.now();
await page.getByTestId('review-btn').click();
await page.getByTestId('summary').waitFor({ timeout: 20_000 });
const cached = (Date.now() - t1) / 1000;
ok(cached < 1, `cached review opens in ${cached.toFixed(2)} s (target < 1 s plus page/typing overhead)`);

// parse error
await page.goto(URL_);
await page.getByTestId('nav-new').click();
if (await page.getByTestId('show-manual').count()) await page.getByTestId('show-manual').click();
await page.getByTestId('pgn-input').fill('1. e4 e5 2. Nf3 Qxx9');
await page.getByTestId('review-btn').click();
ok(await page.getByTestId('parse-error').isVisible(), 'parse error shown: ' + (await page.getByTestId('parse-error').innerText()));

}

// ---- responsive review page (#36) ----
{
  const { writeFileSync, readFileSync } = await import('node:fs');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(URL_);
  await page.getByTestId('nav-history').click();
  await page.getByTestId('history-row').first().waitFor({ timeout: 4000 }).catch(() => {});
  if (await page.getByTestId('history-row').count()) {
    await page.getByTestId('history-row').first().click();
  } else {
    await page.getByTestId('nav-new').click();
    if (await page.getByTestId('show-manual').count()) await page.getByTestId('show-manual').click();
    await page.getByTestId('pgn-input').fill(GAME);
    await page.getByTestId('review-btn').click();
  }
  await page.getByTestId('summary').waitFor({ timeout: 1_200_000 });
  await page.waitForFunction(() => !document.querySelector('[data-testid="progress"]'), null, { timeout: 1_200_000 });

  // desktop pixel baseline
  await page.mouse.click(5, 5); await page.keyboard.press('Home'); for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(800);
  const desk = await page.screenshot({ animations: 'disabled' });
  writeFileSync(join(SHOTS, 'desktop.png'), desk);
  if (process.env.E2E_BASELINE_OUT) writeFileSync(process.env.E2E_BASELINE_OUT, desk);
  if (process.env.E2E_BASELINE) {
    const base = readFileSync(process.env.E2E_BASELINE);
    let diff = base.equals(desk) ? 0 : -1;
    if (diff !== 0) {
      try {
        const { PNG } = await import('pngjs');
        const pm = (await import('pixelmatch')).default;
        const a = PNG.sync.read(base), b = PNG.sync.read(desk);
        diff = a.width === b.width && a.height === b.height ? pm(a.data, b.data, null, a.width, a.height, { threshold: 0 }) : -2;
      } catch { /* no decoder available: byte difference stays -1 */ }
    }
    ok(diff === 0, `1280x800 screenshot identical to the pre-change baseline (differing pixels: ${diff === 0 ? 0 : diff})`);
  }

  for (const [W, H] of [[390, 844], [360, 800]]) {
    const tag = `${W}x${H}`;
    await page.setViewportSize({ width: W, height: H });
    await page.waitForTimeout(300);
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.getByTestId('coach-bubble').waitFor({ timeout: 5000 });
    await page.waitForTimeout(600);
    const rect = (id) => page.getByTestId(id).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom }; });
    const nav = await page.evaluate(() => { const n = document.querySelector('.appnav'); return n ? getComputedStyle(n).display : 'none'; });
    ok(nav === 'none', `${tag}: AppNav hidden on the review page`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tag}: no horizontal overflow`);
    const strip = await rect('coach-strip'), board = await rect('board'), foot = await rect('mobile-move-strip'), evalbar = await rect('evalbar');
    ok(strip.y >= 0 && strip.b <= H && board.b <= H && foot.b <= H + 0.5, `${tag}: hero fits (strip ${strip.b.toFixed(0)}, board ${board.b.toFixed(0)}, footer ${foot.b.toFixed(0)} <= ${H})`);
    ok(board.w + evalbar.w >= W - 0.5, `${tag}: board ${board.w.toFixed(1)} + eval bar ${evalbar.w} >= ${W}`);
    {
      const bd = await rect('board');
      ok(strip.h <= 0.26 * H, `${tag}: strip ${strip.h.toFixed(0)}px <= 26% of ${H}`);
      ok(bd.y - (strip.y + strip.h) <= 8, `${tag}: gap strip to board ${(bd.y - strip.y - strip.h).toFixed(1)}px <= 8`);
    }
    ok(strip.h / H >= 0.14 && strip.h / H <= 0.3, `${tag}: strip is ${(100 * strip.h / H).toFixed(0)}% of the height`);
    ok(await page.getByTestId('eval-pill').isVisible(), `${tag}: eval pill visible: ${await page.getByTestId('eval-pill').innerText()}`);
    if (W === 390) await page.screenshot({ path: join(SHOTS, 'mobile-book.png'), animations: 'disabled' });

    // 20 chevron steps
    let centered = 0, sizeOk = true, worst = 0, changed = 0;
    const ref = { board: await rect('board'), coach: await rect('coach-strip'), strip: await rect('mobile-move-strip') };
    let prevText = await page.getByTestId('coach-bubble').innerText();
    for (let i = 0; i < 20; i++) {
      await page.getByTestId('mobile-next').click();
      await page.waitForTimeout(450);
      const info = await page.evaluate(() => {
        const s = document.querySelector('[data-testid="mobile-move-strip"] [data-scroll]');
        const c = document.querySelector('[data-testid="mmove"][data-current="true"]');
        if (!s || !c) return null;
        const a = s.getBoundingClientRect(), b = c.getBoundingClientRect();
        return { d: Math.abs(b.x + b.width / 2 - (a.x + a.width / 2)) };
      });
      if (info) { worst = Math.max(worst, info.d); if (info.d <= 30) centered++; }
      const t = await page.getByTestId('coach-bubble').innerText();
      if (t !== prevText) changed++;
      prevText = t;
      const now = { board: await rect('board'), coach: await rect('coach-strip'), strip: await rect('mobile-move-strip') };
      for (const k of Object.keys(ref)) if (['x', 'y', 'w', 'h'].some((p) => Math.abs(now[k][p] - ref[k][p]) > 0.5)) sizeOk = false;
    }
    ok(centered === 20, `${tag}: current move centered on ${centered}/20 steps (worst offset ${worst.toFixed(0)}px)`);
    ok(changed >= 19, `${tag}: bubble text changed on ${changed}/20 steps`);
    ok(sizeOk, `${tag}: board, coach strip and move strip rects unchanged across 20 steps`);
    if (W === 390) {
      // walk to a move with an arrow for the screenshot
      await page.keyboard.press('Home');
      for (let i = 0; i < 46; i++) {
        await page.keyboard.press('ArrowRight');
        const lbl = (await page.getByTestId('bubble-label').innerText().catch(() => '')).toLowerCase();
        if (/inaccuracy|mistake|blunder|miss/.test(lbl) && (await page.locator('[data-testid="board"] svg line, [data-testid="board"] svg path, [data-testid="board"] svg polygon').count()) > 0) break;
      }
      await page.waitForTimeout(900);
      await page.screenshot({ path: join(SHOTS, 'mobile-best.png'), animations: 'disabled' });
    }

    // swipes on the move strip and the coach strip
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    const fenNow = () => page.getByTestId('board').getAttribute('data-fen');
    const swipe = async (id, dx, dy = 0) => {
      const r = await rect(id);
      const x = r.x + r.w / 2, y = r.y + r.h * 0.3;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
      await page.mouse.move(x + dx, y + dy, { steps: 4 });
      await page.mouse.up();
      await page.waitForTimeout(700);
    };
    const f0 = await fenNow();
    await swipe('mobile-move-strip', -90);
    ok((await fenNow()) !== f0, `${tag}: swipe left on the move strip goes forward`);
    await swipe('mobile-move-strip', 90);
    ok((await fenNow()) === f0, `${tag}: swipe right on the move strip goes back`);
    await swipe('coach-strip', -90);
    ok((await fenNow()) !== f0, `${tag}: swipe on the coach strip changes the move`);
    await swipe('coach-strip', 90);
    await swipe('mobile-move-strip', 30);
    ok((await fenNow()) === f0, `${tag}: a 30px swipe does nothing`);
    await swipe('mobile-move-strip', 90, 120);
    ok((await fenNow()) === f0, `${tag}: a mostly vertical swipe does nothing`);

    // dragging a piece on the board still plays a side line
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    const fenB = await fenNow();
    const cand = new Chess(fenB).moves({ verbose: true }).filter((m) => !m.captured);
    const m = cand[cand.length - 1];
    const sq = (s) => page.locator(`#chessboard-square-${s}`).boundingBox();
    for (let attempt = 0; attempt < 3; attempt++) {
      const a = await sq(m.from), b = await sq(m.to);
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2 + 4, a.y + a.height / 2 + 4, { steps: 3 });
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
      await page.mouse.up();
      if (await page.waitForFunction((f) => document.querySelector('[data-testid="board"]')?.getAttribute('data-fen') !== f, fenB, { timeout: 2500 }).then(() => true, () => false)) break;
    }
    ok((await fenNow()) !== fenB, `${tag}: board drag played ${m.san}`);
    ok((await page.getByTestId('variation').count()) > 0, `${tag}: board drag created a side line`);
    ok(await page.getByTestId('mobile-back-main').isVisible(), `${tag}: side-line pill over the board`);
    const boardAfter = await rect('board');
    ok(Math.abs(boardAfter.y - board.y) < 0.5 && Math.abs(boardAfter.h - board.h) < 0.5, `${tag}: side-line pill does not move the board`);
    await page.getByTestId('mobile-back-main').click();
    ok((await page.getByTestId('mobile-back-main').count()) === 0, `${tag}: back to game`);

    // below the fold
    for (const id of ['summary', 'engine-panel', 'movelist', 'evalgraph']) {
      const el = page.getByTestId(id);
      await el.scrollIntoViewIfNeeded().catch(() => {});
      const r = await el.boundingBox();
      ok(!!r && r.width > 100 && r.width <= W + 1, `${tag}: ${id} below the fold (w ${r ? Math.round(r.width) : 0})`);
    }
    await page.getByTestId('movelist').getByTestId('move').nth(6).click();
    ok((await page.getByTestId('mobile-move-strip').locator('[data-current="true"]').count()) === 1, `${tag}: move list click syncs the strip`);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}


console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
await browser.close();
process.exit(failed ? 1 : 0);
