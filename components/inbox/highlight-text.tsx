import { Fragment } from 'react';
import { INTENT_HL } from '@/components/score';
import type { Intent } from '@/lib/ai/types';
import { cn } from '@/lib/utils';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Draws the brand highlighter over the keywords that matched this post,
 * in the colour of its intent. Plain text when nothing matches literally.
 */
export function HighlightText({
  text,
  terms,
  intent,
  max = 4,
  className,
}: {
  text: string;
  terms: string[];
  intent?: Intent | null;
  max?: number;
  className?: string;
}) {
  const cleaned = [...new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length).map(escape);
  if (!cleaned.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${cleaned.join('|')})`, 'gi'));
  // Matches land on odd indices, so the nth match is part 2n+1.
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 1 && i < max * 2 + 1) {
          return (
            <mark key={i} className={cn('bg-transparent text-inherit', INTENT_HL[intent ?? 'buying'] ?? 'hl', className)}>
              {part}
            </mark>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}
