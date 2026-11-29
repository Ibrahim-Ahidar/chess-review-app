# Prompt: Local Chess Game Review App

You are a senior full-stack engineer and chess programmer. Build me a **fully local, offline chess game review web app** that works like Chess.com's "Game Review". It is for my own daily use and for learning, so it has to be fast, accurate and nice to use. No accounts, no cloud, no paid APIs.

## 1. Tech stack (use these unless you have a strong reason not to)
- **Vite + React + TypeScript**
- **Stockfish 17+ (NNUE), WebAssembly build** from the npm package `stockfish`. Use the multi-threaded build in a **Web Worker**. Serve with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` headers so SharedArrayBuffer and threads work. Fall back to the single-threaded build if threads are not available.
- **chess.js** for rules, move validation and PGN/SAN parsing.
- **react-chessboard** (or chessground) for the board, with drag-and-drop, click-to-move, arrows and square highlights.
- **IndexedDB** (via `idb`) to cache analysis, so a game I already reviewed opens instantly.
- A bundled **opening book / ECO database** (e.g. the lichess `chess-openings` TSV files) so book moves and opening names work offline.
- Everything (engine, NNUE net, piece images, sounds, fonts) is downloaded into the project. After `npm install`, the app must work with no internet.

## 2. Game input
- A big text box where I paste a game, plus a **"Review"** button.
- Accept standard PGN **and** loose formats like this one (move numbers and moves on separate lines, no headers):
  ```
  1. b3
  e5
  2. Bb2
  Nc6
  ...
  ```
  Normalize whitespace and line breaks, strip comments, clocks and annotations, then parse with chess.js. If a move is illegal, show exactly which move number failed.
- Optional fields: White name, Black name, and "which side am I" (to orient the board and highlight my accuracy).
- Also accept a FEN to analyze a single position.

## 3. Analysis engine
- Analyze every position of the game in a background worker, with a progress bar. The UI must never freeze.
- Settings: depth (default 18) or time per move (default 1s), threads (default = CPU cores − 1), hash size (default 256 MB), MultiPV (default 3).
- For every position store: eval (centipawns or mate), best move, top 3 lines (PV) and the eval after the move that was actually played.
- Convert evals to **win probability** from the side to move:
  `win% = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)` (mate = 100% / 0%).

## 4. Move classification (with icons like Chess.com)
Give each move one label, with an icon and color, based on win% lost compared with the engine's best move:

| Label | Rule (tune if needed) |
|---|---|
| 📖 **Book** | Move is in the opening database |
| ‼️ **Brilliant** | Best or near-best move (≤ 2% loss) that **sacrifices material** (the piece can be taken, or material goes down and is not won back right away), where the position was not already totally winning (< 97%) and is not worse after it |
| ❗ **Great** | The only good move: the second-best move is ≥ 10% win% worse, or the move turns losing into equal, or equal into winning |
| ⭐ **Best** | Same as the engine's top move |
| 👍 **Excellent** | Loss ≤ 2% |
| ✅ **Good** | Loss ≤ 5% |
| ?! **Inaccuracy** | Loss ≤ 10% |
| ❓ **Mistake** | Loss ≤ 20% |
| ✖ **Miss** | Opponent had just made a mistake or blunder and this move fails to punish it |
| ?? **Blunder** | Loss > 20%, or allows a forced mate |
| ⚡ **Forced** | Only legal move |

- **Accuracy per player** (Chess.com/lichess style): per move `acc = 103.1668 * exp(-0.04354 * winDiff) - 3.1669` (clamped 0–100), then average it (lichess-style mix of weighted and harmonic mean).
- Summary card: accuracy for White and Black, a count of each label per player (e.g. "Brilliant 1, Best 12, Inaccuracy 3..."), an estimated game rating, and the opening name.

## 5. Review screen (the main page)
- **Board** on the left with an **eval bar** next to it. Flip board button.
- **Move list** on the right, with each move's classification icon. Clicking a move jumps the board there.
- **Navigation**: buttons and keyboard (← → previous/next, ↑ ↓ first/last, F to flip).
- For the current move, a **coach panel** that shows:
  - the label and icon (also drawn as a badge on the moved piece's square, like Chess.com),
  - a short explanation in plain English, e.g. "Blunder. This hangs the knight on d5. Best was Nf4, which keeps the extra pawn.", built from rules: hanging pieces, missed captures, missed mates, forks, material change, king safety,
  - the **best move** drawn as a green arrow, the played move highlighted,
  - eval before and after, and the engine's top 3 lines (clickable to play them out).
- **Eval graph** under the board for the whole game. Mistakes and blunders are marked as dots, and clicking the graph jumps to that move.
- **Key moments** button: jump to the next mistake, blunder, miss or brilliant move ("show me my mistakes only").
- **"Retry" mode** (like Chess.com's): at a mistake, hide the answer and let me try to find the best move, then tell me if I got it.

## 6. Explore mode (very important)
- At any point in the game I can **make my own moves on the board**. This creates a **variation branch** (shown indented in the move list) without deleting the real game.
- Every move I try is **analyzed live** (engine on infinite/streaming) and gets the same **classification icon, eval and best move** as the real moves.
- I can go deeper (play several moves), go back, delete a variation, and return to the main line with one click.
- Live engine panel: current eval, depth and top lines, updating as it thinks. Toggle the engine on and off.

## 7. Performance and quality
- Main thread only does UI. All engine work happens in the worker, with a queue and the ability to cancel when I jump around.
- Reviewing a 40-move game at depth 18 should take about a minute or less on a normal laptop. Show the progress, and let me start reading moves that are already done.
- Cache results in IndexedDB, keyed by a hash of the moves and the settings.
- Clean dark theme like Chess.com, responsive layout, move sounds (move, capture, check, castle), smooth piece animation.
- A **history page** listing games I've reviewed before (stored locally), with their accuracy, so I can reopen them.

## 8. Running it
- `npm install` then `npm run dev` opens it at `http://localhost:5173`.
- Also add a Windows `start.bat` that installs (first time only), starts the server and opens the browser, so I can launch it with a double-click.
- Add `npm run build` + `npm run preview` for a faster production build, with the same COOP/COEP headers.
- A short README: how to start it, how to change engine strength, and where the engine files live.

## 9. Test game (use this to check it works)
```
1. b3 e5 2. Bb2 Nc6 3. Nf3 d6 4. e4 Nf6 5. Nc3 Bg4 6. Bc4 Bxf3 7. Qxf3 Be7
8. O-O-O O-O 9. Kb1 b6 10. Bd5 Nb4 11. Bxa8 Qxa8 12. Ba3 Nxe4 13. Qxe4 Qxe4
14. Nxe4 Nd5 15. Bb2 f6 16. h4 h5 17. g3 g6 18. d4 Kh7 19. a4 Nb4 20. dxe5 fxe5
21. Nc3 Rxf2 22. Rhf1 Rxf1 23. Rxf1 Bf8
```
Pasted in the one-move-per-line format above, it must parse correctly.

## 10. Done when
1. The test game, pasted line by line, parses with no errors and the review finishes with a progress bar.
2. Every move shows a classification icon, and the summary shows accuracy and label counts for both players.
3. Clicking any move shows the board, the eval bar, the best-move arrow and an explanation.
4. In explore mode I can play my own move from any position and get its label, eval and best move live, then return to the main line.
5. The app works with Wi-Fi turned off.
6. Reopening the same game loads instantly from the cache.
7. `start.bat` launches everything with a double-click on Windows.

Build it step by step: engine worker first, then parsing and analysis, classification, the review UI, and explore mode last. Test each part with the test game before you move on.
