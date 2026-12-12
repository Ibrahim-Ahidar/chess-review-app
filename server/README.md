# Server benchmark (issue #21)

Go/no-go check: is native Stockfish on the home server fast enough to justify a backend?

## Run on the server

1. Find host threads: `nproc`. Edit `docker-compose.yml`: set `cpus` and `BENCH_THREADS` to `nproc - 1` (default is 3, for a 4-thread machine).
2. Run the one command from the repo root:

```
docker compose run --rm bench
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
