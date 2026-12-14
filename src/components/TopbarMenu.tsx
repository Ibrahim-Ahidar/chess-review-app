import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconDots } from './NavIcons';

export interface TopbarItem {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  testid?: string;
  title?: string;
  active?: boolean;
}

/** Inline nav items on desktop; collapsed into a three-dots dropdown on narrow screens (CSS-switched). */
export function TopbarMenu({ items }: { items: TopbarItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <nav className="tb-items">
        {items.map((it) => (
          <button
            key={it.key}
            className={'tb-item' + (it.active ? ' active' : '')}
            onClick={it.onClick}
            data-testid={it.testid}
            title={it.title}
            aria-current={it.active ? 'page' : undefined}
          >
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </nav>
      <div className="tb-more" ref={ref}>
        <button className="tb-dots" aria-label="Menu" aria-haspopup="menu" aria-expanded={open} data-testid="topbar-menu" onClick={() => setOpen((o) => !o)}>
          <IconDots />
        </button>
        {open && (
          <div className="tb-dropdown" role="menu">
            {items.map((it) => (
              <button
                key={it.key}
                role="menuitem"
                className={'tb-item' + (it.active ? ' active' : '')}
                data-testid={it.testid ? it.testid + '-menu' : undefined}
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
              >
                {it.icon}
                <span>{it.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
