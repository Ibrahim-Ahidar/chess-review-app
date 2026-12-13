import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { HistoryStore } from './history';
import { ReviewManager } from './manager';
import { createAuth } from './auth';
import { attachLiveEngine } from './live';
import { NativeEngine } from './native-engine';
import { nativePoolFactory, stockfishBinary } from './pool';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = parseInt(process.env.PORT ?? '8080', 10);
const threads = Math.max(1, parseInt(process.env.ENGINE_THREADS ?? '3', 10));
const engines = Math.max(1, parseInt(process.env.ENGINE_COUNT ?? String(threads), 10));
const idleMs = parseInt(process.env.IDLE_MS ?? String(5 * 60 * 1000), 10);
const dataDir = process.env.DATA_DIR ?? path.join(root, 'data');
const staticDir = process.env.STATIC_DIR ?? path.join(root, 'dist');

const history = new HistoryStore(dataDir);
const manager = new ReviewManager({ dataDir, idleMs, onSaved: (r) => history.put(r), createPool: nativePoolFactory(stockfishBinary(), threads, engines) });
const auth = createAuth();
const server = createApp(manager, staticDir, history, auth);
attachLiveEngine(server, {
  idleMs,
  authorize: (req) => auth.authorizeUpgrade(req),
  maxEngines: parseInt(process.env.LIVE_ENGINES ?? '2', 10),
  createEngine: () => NativeEngine.create(stockfishBinary(), threads, 128),
});
server.listen(port, () => console.log(`chess review server on :${port} (threads ${threads}, engines ${engines}, idle ${idleMs}ms, data ${dataDir})`));

const stop = () => {
  manager.shutdown();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
