import { EngineClient } from '../engine/EngineClient';
import { ServerLiveEngine } from '../engine/ServerLiveEngine';
import type { EngineSettings, LiveEngine } from '../types';

let wasm: EngineClient | null = null;
let remote: ServerLiveEngine | null = null;

/** A fresh engine for one-off use (play vs engine): server socket or its own WASM engine. */
export function createEngine(mode: EngineSettings['engine']): LiveEngine {
  return mode === 'server' ? new ServerLiveEngine() : new EngineClient({ threads: 1, hash: 16, multipv: 1 });
}

/** One shared engine for the whole app (review queue, explore analysis and live analysis). */
export function getEngine(settings: EngineSettings): LiveEngine {
  if (settings.engine === 'server') return (remote ??= new ServerLiveEngine());
  if (!wasm) {
    wasm = new EngineClient(settings);
    (window as unknown as { __engine?: EngineClient }).__engine = wasm;
  } else {
    wasm.setOptions(settings);
  }
  return wasm;
}
