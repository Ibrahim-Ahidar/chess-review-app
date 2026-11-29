# Chess Review

A local, offline chess game review app (Chess.com-style) powered by Stockfish 19 running as WebAssembly in your browser. Nothing is sent to any server.

## Start

- Windows: double-click `start.bat` (installs dependencies on first run, starts the dev server, opens http://localhost:5173).
- Or manually: `npm install`, then `npm run dev`, and open http://localhost:5173.
- Production build: `npm run build`, then `npm run preview`.

Paste a PGN (or a FEN to open explore mode), press **Review**. "Load test game" fills in a sample.

## Features

Move classification icons, accuracy, eval bar and graph, coach explanations, key moments, retry mode, explore mode with a variation tree and live engine lines, review history (IndexedDB cache), sounds, keyboard navigation (arrow keys).

## Changing engine strength

Open **Settings** on the input page (stored in localStorage):

- Mode: fixed depth (default 18) or time per move.
- Threads, hash size (MB) and number of lines (MultiPV).

Lower the depth (e.g. 10-12) for faster reviews; raise it for more accuracy. Changing settings re-analyses games (cache is keyed by settings).

## Engine files

`node_modules/stockfish` is copied to `public/engine/` by `scripts/copy-engine.mjs` (runs on `npm install` via postinstall; rerun `node scripts/copy-engine.mjs` manually if needed) together with a `manifest.json` listing the builds. The app tries the multi-threaded build (needs `crossOriginIsolated`, enabled by COOP/COEP headers in `vite.config.ts`) and falls back to the single-threaded build automatically. `public/engine` is generated and git-ignored.

## Custom sounds

Optional: put `move`, `capture`, `check`, `castle`, `promote`, `game-end`, `notify` (`.mp3`, `.ogg` or `.wav`) in `public/sounds/` to replace the built-in synthesized wooden sounds; missing files fall back to synthesis, and the folder is git-ignored.

## Offline

All assets (engine, fonts, pieces, sounds synthesized with Web Audio) are local. After the first `npm install` no network is needed.

## Layout

- `src/lib/` review core: parsing, classification, explanations, cache, opening book
- `src/engine/` Stockfish worker client and job queue
- `src/state/` variation tree model
- `src/components/` React UI; `src/hooks/` engine, settings, sound
- `src/styles/app.css` theme
- `scripts/e2e.mjs` Playwright end-to-end test (`E2E_DEPTH=10 node scripts/e2e.mjs` while the dev server runs; uses installed Edge)

Classification icons: put your icon pack in `brilliance_v2/svg/` and rerun `npm install` (or `node scripts/copy-icons.mjs`). The pack is not committed; without it the app falls back to colored symbols.
