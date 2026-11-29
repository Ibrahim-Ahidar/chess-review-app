import { describe, expect, it } from 'vitest';
import { MIN_UCI_ELO, STRENGTH_PRESETS, strengthConfig } from './playStrength';

describe('strengthConfig', () => {
  it('uses Skill Level without Elo limit below the Stockfish minimum', () => {
    for (const id of ['beginner', 'casual'] as const) {
      const c = strengthConfig(id);
      expect(c.options.UCI_LimitStrength).toBe(false);
      expect(c.options['Skill Level']).toBeLessThanOrEqual(5);
      expect(c.movetime).toBeLessThanOrEqual(150);
    }
  });
  it('uses UCI_Elo for club to master', () => {
    expect(strengthConfig('club').options).toMatchObject({ UCI_LimitStrength: true, UCI_Elo: 1600 });
    expect(strengthConfig('master').options.UCI_Elo).toBe(2400);
  });
  it('max is unrestricted', () => {
    expect(strengthConfig('max').options).toMatchObject({ UCI_LimitStrength: false, 'Skill Level': 20 });
  });
  it('all Elo-limited presets respect the minimum and think longer when stronger', () => {
    let prev = 0;
    for (const p of STRENGTH_PRESETS) {
      const c = strengthConfig(p.id);
      if (c.options.UCI_LimitStrength) expect(c.options.UCI_Elo as number).toBeGreaterThanOrEqual(MIN_UCI_ELO);
      expect(c.movetime).toBeGreaterThanOrEqual(prev);
      prev = c.movetime;
    }
  });
});
