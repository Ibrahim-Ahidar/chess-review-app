import { EngineClient } from '../engine/EngineClient';
import type { EngineSettings } from '../types';

let engine: EngineClient | null = null;

/** One shared engine for the whole app (review queue, explore analysis and live analysis). */
export function getEngine(settings: EngineSettings): EngineClient {
  if (!engine) {
    engine = new EngineClient(settings);
    (window as unknown as { __engine?: EngineClient }).__engine = engine;
  } else {
    engine.setOptions(settings);
  }
  return engine;
}
