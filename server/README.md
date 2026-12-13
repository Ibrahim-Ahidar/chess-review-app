# Review server (issue #22)

Full game reviews run on the home server with native Stockfish and stream to the browser over SSE. The same container serves the built frontend (`dist/`) and the API.

## API

- `POST /api/reviews` with `{pgn, settings}` (or `{startFen, sans, meta, settings}`) returns `{id}`. The id is a hash of the game and settings, so repeating a review reuses the earlier one.
- `GET /api/reviews/:id/events` is an SSE stream: `status`, `progress`, `result`, `error`.
- `GET /api/reviews/:id` returns status and, when done, the result.
- `GET /api/health`.
- `WS /api/engine` (live analysis, play, puzzles): client `{type:"analyze",id,fen,opts}` / `{type:"bestmove",id,fen,uciOptions,movetime}` / `{type:"cancel",id}`; server `{type:"info"|"result"|"bestmove"|"cancelled"|"error",id,...}`. One native engine per socket (lazy, killed on close or after `IDLE_MS`), max `LIVE_ENGINES` (default 2) at once.

Saved reviews (history) live in SQLite at `${DATA_DIR}/chess.db` (Node's built-in `node:sqlite`, Node 22.13+ with no flag). Finished server reviews are saved automatically, keyed by the review id.

- `GET /api/history` returns summaries, newest first. `GET /api/history/:id` returns the full review.
- `PUT /api/history/:id` upserts (body is the review, its `id` must match). `DELETE /api/history/:id` removes it.
- `POST /api/history/import` takes an array of reviews, inserts only unknown ids, returns `{imported, skipped}`. The browser calls it once (localStorage flag `historyImported`) to upload its old IndexedDB history.

Reviews continue if the browser disconnects. Finished results are saved as JSON in `DATA_DIR`.

## Run locally

```
npm ci
npm run build
npx tsx server/index.ts        # serves dist/ and /api on http://localhost:8080
```

Needs a native Stockfish: set `STOCKFISH_PATH=/path/to/stockfish` (otherwise `stockfish` from PATH). For frontend dev run the server above and `npm run dev`; Vite proxies `/api` to `http://127.0.0.1:8080` (override with `API_URL`).

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 8080 | HTTP port |
| `ENGINE_THREADS` | 3 | Total Stockfish threads across the engine pool |
| `ENGINE_COUNT` | = threads | Number of parallel engine processes |
| `IDLE_MS` | 300000 | Idle engines are killed after this long |
| `DATA_DIR` | ./data (/data in Docker) | Where finished reviews are stored |
| `STATIC_DIR` | ./dist | Built frontend |
| `LIVE_ENGINES` | 2 | Max live WebSocket engines at once |
| `STOCKFISH_PATH` | auto | Stockfish binary (the entrypoint picks avx2 or generic) |
| `NODE_ENV` | unset (`production` in Docker) | In production the app is gated by GitHub login and fails closed (503) if the auth vars are missing |
| `AUTH_MODE` | `github` in production, `off` otherwise | `off` is refused in production |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | - | GitHub OAuth App credentials |
| `ALLOWED_GITHUB_USERS` | - | Comma-separated GitHub usernames allowed in (case-insensitive) |
| `SESSION_SECRET` | - | At least 32 characters; signs session cookies |
| `PUBLIC_URL` | - | Public https URL, no trailing slash (OAuth callback is `PUBLIC_URL/auth/callback`) |

Set the auth variables with `deploy/setup-auth.sh` (writes `.env`). `/api/health` and `/auth/*` are the only routes reachable without a session.

## Deploy

Pushes to `main` deploy automatically (cron poll, see [docs/deploy.md](../docs/deploy.md) for auto-deploy, Cloudflare Tunnel and Access setup, and rollback).

The app listens on `127.0.0.1:5310` only. Data lives in the `chess-data` volume.

## Server benchmark (issue #21)

Go/no-go check: is native Stockfish on the home server fast enough to justify a backend?

## Run on the server

1. Find host threads: `nproc`. Edit `docker-compose.yml`: set `cpus` and `BENCH_THREADS` to `nproc - 1` (default is 3, for a 4-thread machine).
2. Run the one command from the repo root:

```
docker compose --profile bench run --rm bench
```

It builds the image (official Stockfish 17, avx2 build if the CPU supports it, otherwise generic x86-64), reviews the fixed test game at depth 18, MultiPV 3, Hash 256, and prints:

```
BENCH RESULT: <N> seconds for 47 positions (<X> positions/sec)
```

Without Docker: `STOCKFISH_PATH=/path/to/stockfish npx tsx server/bench.ts` (env `BENCH_THREADS`, `BENCH_DEPTH`, `BENCH_HASH` override defaults).

## Time the same game in the browser (laptop)

1. Open the app, go to Import, paste the test game (`TEST_GAME` in `scripts/test-game.ts`, 46 plies).
2. Settings: mode depth, depth 18, MultiPV 3, threads = laptop threads - 1, hash 256.
3. Start a stopwatch when you press submit; stop when the summary card appears. Run it twice and take the second (warm) time.

## Decision rule

Continue with the backend only if the server time is at least 1.5x faster than the laptop browser time (laptop seconds / server seconds >= 1.5). Otherwise stop and keep the in-browser engine.
