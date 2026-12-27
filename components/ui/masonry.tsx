'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Pinterest-style columns that keep reading order left to right:
 * item 1, 2, 3 sit in the top row, so the highest-ranked items stay on top.
 */
export function Masonry<T>({
  items,
  render,
  minColumn = 300,
  maxColumns = 4,
  gap = 16,
  className,
}: {
  items: T[];
  render: (item: T, index: number) => ReactNode;
  minColumn?: number;
  maxColumns?: number;
  gap?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(1);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const n = Math.floor((entry.contentRect.width + gap) / (minColumn + gap));
      setCols(Math.max(1, Math.min(maxColumns, n)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [gap, minColumn, maxColumns]);

  const columns: { item: T; index: number }[][] = Array.from({ length: cols }, () => []);
  items.forEach((item, index) => columns[index % cols].push({ item, index }));

  return (
    <div ref={ref} className={cn('flex items-start', className)} style={{ gap }}>
      {columns.map((col, c) => (
        <div key={c} className="flex min-w-0 flex-1 flex-col" style={{ gap }}>
          {col.map(({ item, index }) => render(item, index))}
        </div>
      ))}
    </div>
  );
}
