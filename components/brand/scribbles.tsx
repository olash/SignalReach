import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Hand-drawn marks used to annotate real UI: arrows, loops and underlines.
 * Drawn with a pen-like stroke (round caps, uneven curves). Decorative only.
 */

const pen = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function ScribbleArrow({
  className,
  variant = 'curve',
  animate = false,
  style,
}: {
  className?: string;
  variant?: 'curve' | 'loop' | 'down';
  animate?: boolean;
  style?: CSSProperties;
}) {
  const paths = {
    curve: { d: 'M4 40 C 22 10, 54 6, 82 22', head: 'M70 13 L83 22 L69 29', vb: '0 0 90 46' },
    loop: { d: 'M4 34 C 18 6, 46 4, 40 22 C 35 36, 20 26, 32 16 C 46 4, 70 10, 86 24', head: 'M73 16 L87 25 L72 31', vb: '0 0 92 42' },
    down: { d: 'M30 4 C 8 18, 10 44, 30 62', head: 'M19 54 L31 63 L36 49', vb: '0 0 44 68' },
  }[variant];
  return (
    <svg viewBox={paths.vb} className={cn('overflow-visible', className)} style={style} aria-hidden>
      <path
        d={paths.d}
        {...pen}
        strokeWidth="2.6"
        pathLength={1}
        strokeDasharray={animate ? 1 : undefined}
        className={animate ? 'animate-draw [--len:1]' : undefined}
      />
      <path d={paths.head} {...pen} strokeWidth="2.6" />
    </svg>
  );
}

/** A loose hand-drawn loop around its children. */
export function Circled({ children, className, color = 'currentColor' }: { children: ReactNode; className?: string; color?: string }) {
  return (
    <span className={cn('relative inline-block', className)}>
      <svg viewBox="0 0 200 80" preserveAspectRatio="none" className="pointer-events-none absolute -inset-x-[12%] -inset-y-[30%] h-[160%] w-[124%] overflow-visible" aria-hidden>
        <path
          d="M118 9 C 70 2, 14 12, 8 40 C 3 64, 60 76, 112 73 C 168 70, 196 54, 192 34 C 188 12, 140 4, 92 8 C 70 10, 52 14, 40 19"
          {...pen}
          stroke={color}
          strokeWidth="2.4"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="relative">{children}</span>
    </span>
  );
}

export function Squiggle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 12" preserveAspectRatio="none" className={cn('h-2.5 w-full', className)} aria-hidden>
      <path d="M2 7 C 12 1, 18 11, 28 6 S 44 1, 54 6 S 70 11, 80 6 S 96 1, 106 6 S 114 9, 118 6" {...pen} strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Handwritten margin note. Use sparingly: one or two per screen. */
export function MarkerNote({ children, className, rotate = -4 }: { children: ReactNode; className?: string; rotate?: number }) {
  return (
    <span className={cn('inline-block font-marker text-[22px] leading-none text-ink', className)} style={{ transform: `rotate(${rotate}deg)` }}>
      {children}
    </span>
  );
}

/** Inline highlighter swipe behind text. */
export function Hl({
  children,
  tone = 'lemon',
  animate = false,
  thin = false,
  className,
}: {
  children: ReactNode;
  tone?: 'lemon' | 'mint' | 'sky' | 'lilac' | 'peach' | 'pink';
  animate?: boolean;
  thin?: boolean;
  className?: string;
}) {
  return (
    <mark
      className={cn(
        'hl bg-transparent text-inherit',
        tone !== 'lemon' && `hl-${tone}`,
        thin && 'hl-thin',
        animate && 'hl-animate',
        className,
      )}
    >
      {children}
    </mark>
  );
}
