import type { ReactElement } from 'react';

type P = { size?: number };
const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
});

export const IconBack = ({ size = 18 }: P): ReactElement => (
  <svg {...base(size)}><path d="M19 12H5" /><path d="M11 6l-6 6 6 6" /></svg>
);
export const IconHome = ({ size = 18 }: P): ReactElement => (
  <svg {...base(size)}><path d="M3 11l9-8 9 8" /><path d="M5 10v10h5v-6h4v6h5V10" /></svg>
);
export const IconHistory = ({ size = 18 }: P): ReactElement => (
  <svg {...base(size)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);
export const IconPuzzle = ({ size = 18 }: P): ReactElement => (
  <svg {...base(size)}>
    <path d="M10 4a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v6h-5v-2a2 2 0 1 0-4 0v2H4v-6h2a2 2 0 1 0 0-4H4V6h6z" />
  </svg>
);
export const IconFlip = ({ size = 18 }: P): ReactElement => (
  <svg {...base(size)}>
    <path d="M7 4v14" /><path d="M3 14l4 4 4-4" /><path d="M17 20V6" /><path d="M13 10l4-4 4 4" />
  </svg>
);
export const IconPlay = ({ size = 18 }: P): ReactElement => (
  <svg {...base(size)}>
    <rect x="4" y="8" width="16" height="12" rx="2" /><path d="M12 8V4" /><circle cx="12" cy="3.5" r="1" />
    <circle cx="9" cy="14" r="1" /><circle cx="15" cy="14" r="1" />
  </svg>
);
export const IconPlus = ({ size = 18 }: P): ReactElement => (
  <svg {...base(size)}><path d="M12 5v14" /><path d="M5 12h14" /></svg>
);
export const IconDots = ({ size = 20 }: P): ReactElement => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
    <circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" />
  </svg>
);

const arrow = (size: number) => ({ ...base(size), strokeWidth: 2.5 });
export const IconFirst = ({ size = 22 }: P): ReactElement => (
  <svg {...arrow(size)}><path d="M4 5v14" /><path d="M18 6l-6 6 6 6" /><path d="M12 6l-6 6 6 6" /></svg>
);
export const IconPrev = ({ size = 22 }: P): ReactElement => (
  <svg {...arrow(size)}><path d="M15 5l-7 7 7 7" /></svg>
);
export const IconNext = ({ size = 22 }: P): ReactElement => (
  <svg {...arrow(size)}><path d="M9 5l7 7-7 7" /></svg>
);
export const IconLast = ({ size = 22 }: P): ReactElement => (
  <svg {...arrow(size)}><path d="M20 5v14" /><path d="M6 6l6 6-6 6" /><path d="M12 6l6 6-6 6" /></svg>
);

