import { useState } from 'react';
import type { Classification, Score } from '../types';
import { CLASSIFICATION_INFO } from '../types';
import { formatScore } from '../lib/winprob';

declare global {
  interface Window {
    __ICONS?: Record<string, string>;
  }
}

/** Prefer the data URI the server inlined into index.html; fall back to a request. */
function iconSrc(file: string): string {
  return (typeof window !== 'undefined' ? window.__ICONS?.[file] : undefined) ?? import.meta.env.BASE_URL + 'icons/' + file;
}

export function ClassIcon({ c, size = 18, title }: { c: Classification; size?: number; title?: string }) {
  const info = CLASSIFICATION_INFO[c];
  const [failed, setFailed] = useState(false);
  if (!failed) {
    return (
      <img
        className="cicon cicon-img"
        data-testid="cicon"
        data-class={c}
        title={title ?? info.label}
        alt={info.label}
        width={size}
        height={size}
        src={iconSrc(info.iconFile)}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      className="cicon"
      data-testid="cicon"
      data-class={c}
      title={title ?? info.label}
      style={{ background: info.color, width: size, height: size, fontSize: Math.round(size * 0.6) }}
    >
      {info.symbol}
    </span>
  );
}

export function scoreText(s: Score | undefined | null): string {
  return s ? formatScore(s) : '–';
}

/** Win% of White (0-100) from a White-POV score, clamped for display. */
export function whiteShare(s: Score | undefined | null): number {
  if (!s) return 50;
  if (s.type === 'mate') return s.value > 0 ? 100 : s.value < 0 ? 0 : 50;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * s.value)) - 1);
}

/** Generic icon from public/icons/<name>.svg with a text fallback. */
export function NamedIcon({ name, size = 18, fallback, title }: { name: string; size?: number; fallback: string; title?: string }) {
  const [failed, setFailed] = useState(false);
  if (!failed) {
    return (
      <img
        className="nicon"
        data-testid="nicon"
        data-name={name}
        title={title ?? fallback}
        alt={fallback}
        width={size}
        height={size}
        src={iconSrc(name + '.svg')}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className="nicon-fb" title={title ?? fallback} style={{ fontSize: Math.round(size * 0.6) }}>
      {fallback.slice(0, 2)}
    </span>
  );
}
