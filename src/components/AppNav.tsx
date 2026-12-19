import type { ReactElement } from 'react';
import * as Ic from './NavIcons';

export type NavKey = 'history' | 'new' | 'puzzles';

interface Props {
  active: NavKey | null;
  onNavigate: (k: NavKey) => void;
  /** hidden on phones in portrait (the review page owns the whole first screen) */
  hideOnPhone?: boolean;
}

const ITEMS: { key: NavKey; label: string; icon: ReactElement }[] = [
  { key: 'history', label: 'History', icon: <Ic.IconHistory /> },
  { key: 'new', label: 'New review', icon: <Ic.IconPlus /> },
  { key: 'puzzles', label: 'Puzzles', icon: <Ic.IconPuzzle /> },
];

/** Global app navbar shown on every view. Items stay visible on mobile (icon with a short label). */
export function AppNav({ active, onNavigate, hideOnPhone }: Props) {
  return (
    <header className={'appnav' + (hideOnPhone ? ' hide-phone' : '')}>
      <button className="appnav-brand" onClick={() => onNavigate('history')} data-testid="nav-brand" title="Chess Review">
        <span className="appnav-logo" aria-hidden="true" />
        <span className="appnav-name">Chess Review</span>
      </button>
      <nav className="appnav-items" aria-label="Main">
        {ITEMS.map((it) => (
          <button
            key={it.key}
            className={'appnav-item' + (active === it.key ? ' active' : '')}
            onClick={() => onNavigate(it.key)}
            data-testid={'nav-' + it.key}
            title={it.label}
            aria-label={it.label}
            aria-current={active === it.key ? 'page' : undefined}
          >
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </nav>
    </header>
  );
}
