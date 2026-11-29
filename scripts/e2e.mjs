// End-to-end test. Needs `npm run dev` (or preview) running. Usage:
//   E2E_URL=http://localhost:5173 E2E_DEPTH=10 E2E_SHOTS=<dir> node scripts/e2e.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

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

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(([d, mp]) => {
  if (!localStorage.getItem('chess-review-settings'))
    localStorage.setItem('chess-review-settings', JSON.stringify({ mode: 'depth', depth: d, movetime: 1000, threads: Math.max(1, (navigator.hardwareConcurrency || 4) - 1), hash: 256, multipv: mp }));
}, [DEPTH, Number(process.env.E2E_MPV || 3)]);
if (process.env.E2E_POOL) {
  const [n, threads] = process.env.E2E_POOL.split('x').map(Number);
  await ctx.addInitScript((o) => { window.__POOL = o; }, { n, threads });
}
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 200)));

async function review() {
  await page.goto(URL_);
  await page.getByTestId('pgn-input').fill(GAME);
  await page.getByTestId('review-btn').click();
  await page.getByTestId('board').waitFor();
}

await page.goto(URL_);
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

// keyboard
const before = await page.getByTestId('board').getAttribute('data-fen');
await page.keyboard.press('ArrowRight');
ok((await page.getByTestId('board').getAttribute('data-fen')) !== before, 'ArrowRight moves forward');

// history
await page.getByTestId('back').click();
await page.getByTestId('nav-history').click();
await page.getByTestId('history-row').first().waitFor({ timeout: 5000 }).catch(() => {});
ok((await page.getByTestId('history-row').count()) >= 1, 'history lists the review');
await page.screenshot({ path: join(SHOTS, '6-history.png') });

// cached reload
await page.reload();
await page.goto(URL_);
await page.getByTestId('pgn-input').fill(GAME);
const t1 = Date.now();
await page.getByTestId('review-btn').click();
await page.getByTestId('summary').waitFor({ timeout: 20_000 });
const cached = (Date.now() - t1) / 1000;
ok(cached < 1, `cached review opens in ${cached.toFixed(2)} s (target < 1 s plus page/typing overhead)`);

// parse error
await page.goto(URL_);
await page.getByTestId('pgn-input').fill('1. e4 e5 2. Nf3 Qxx9');
await page.getByTestId('review-btn').click();
ok(await page.getByTestId('parse-error').isVisible(), 'parse error shown: ' + (await page.getByTestId('parse-error').innerText()));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
await browser.close();
process.exit(failed ? 1 : 0);
