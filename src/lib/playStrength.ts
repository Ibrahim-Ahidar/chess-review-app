export type StrengthId = 'beginner' | 'casual' | 'club' | 'strong' | 'master' | 'max';

export interface StrengthPreset {
  id: StrengthId;
  label: string;
  elo: number | null;
}

export const STRENGTH_PRESETS: StrengthPreset[] = [
  { id: 'beginner', label: 'Beginner (~800)', elo: 800 },
  { id: 'casual', label: 'Casual (~1200)', elo: 1200 },
  { id: 'club', label: 'Club (~1600)', elo: 1600 },
  { id: 'strong', label: 'Strong (~2000)', elo: 2000 },
  { id: 'master', label: 'Master (~2400)', elo: 2400 },
  { id: 'max', label: 'Max', elo: null },
];

export interface StrengthConfig {
  options: Record<string, string | number | boolean>;
  movetime: number;
}

/** Stockfish's UCI_Elo lower bound; below this we use Skill Level instead. */
export const MIN_UCI_ELO = 1320;

/** Map a preset to Stockfish UCI options and a think time (ms). Pure. */
export function strengthConfig(id: StrengthId): StrengthConfig {
  switch (id) {
    case 'beginner':
      return { options: { UCI_LimitStrength: false, 'Skill Level': 0 }, movetime: 50 };
    case 'casual':
      return { options: { UCI_LimitStrength: false, 'Skill Level': 4 }, movetime: 100 };
    case 'club':
      return { options: { UCI_LimitStrength: true, UCI_Elo: 1600, 'Skill Level': 20 }, movetime: 400 };
    case 'strong':
      return { options: { UCI_LimitStrength: true, UCI_Elo: 2000, 'Skill Level': 20 }, movetime: 600 };
    case 'master':
      return { options: { UCI_LimitStrength: true, UCI_Elo: 2400, 'Skill Level': 20 }, movetime: 800 };
    default:
      return { options: { UCI_LimitStrength: false, 'Skill Level': 20 }, movetime: 1000 };
  }
}
