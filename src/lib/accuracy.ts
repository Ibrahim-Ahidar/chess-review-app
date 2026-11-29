/** Per-move accuracy from win% lost (mover POV). */
export function moveAccuracy(winDiff: number): number {
  const d = Math.max(0, winDiff);
  const a = 103.1668 * Math.exp(-0.04354 * d) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

function stdDev(xs: number[]): number {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

/**
 * Lichess-style game accuracy for one player.
 * @param winsWhite White-POV win% of every position (index 0 = start ... index N = final), length plies+1
 * @param accPerPly per-move accuracy for every ply (length plies)
 * @param color the player to compute for
 */
export function gameAccuracy(winsWhite: number[], accPerPly: number[], color: 'w' | 'b'): number {
  const plies = accPerPly.length;
  const parity = color === 'w' ? 0 : 1;
  const mine: number[] = [];
  for (let i = parity; i < plies; i += 2) mine.push(i);
  if (mine.length === 0) return 100;
  const win = Math.max(2, Math.min(8, Math.floor(plies / 10)));
  const windows: number[][] = [];
  const first = winsWhite.slice(0, win);
  for (let i = 0; i < win - 2; i++) windows.push(first);
  for (let i = 0; i + win <= winsWhite.length; i++) windows.push(winsWhite.slice(i, i + win));
  const weightOf = (ply: number) => {
    const w = windows[Math.min(ply, windows.length - 1)];
    return w ? Math.max(0.5, Math.min(12, stdDev(w))) : 1;
  };
  let wsum = 0;
  let acc = 0;
  let inv = 0;
  for (const i of mine) {
    const w = weightOf(i);
    wsum += w;
    acc += accPerPly[i] * w;
    inv += 1 / Math.max(accPerPly[i], 1);
  }
  const weighted = acc / wsum;
  const harmonic = mine.length / inv;
  return Math.max(0, Math.min(100, (weighted + harmonic) / 2));
}

/**
 * Estimated rating from accuracy: piecewise-linear interpolation of a rough
 * accuracy -> Elo table (anchor points chosen to resemble Chess.com's displayed
 * game ratings; monotone increasing), rounded to 10.
 */
const TABLE: [number, number][] = [
  [0, 100], [20, 100], [35, 300], [50, 500], [60, 700], [70, 1000], [78, 1300], [84, 1600],
  [89, 1900], [93, 2200], [96, 2600], [98, 3000], [100, 3200],
];
export function estimateRating(accuracy: number): number {
  const a = Math.max(0, Math.min(100, accuracy));
  for (let i = 1; i < TABLE.length; i++) {
    const [x1, y1] = TABLE[i];
    if (a <= x1) {
      const [x0, y0] = TABLE[i - 1];
      return Math.round((y0 + ((a - x0) / (x1 - x0)) * (y1 - y0)) / 10) * 10;
    }
  }
  return 3200;
}
