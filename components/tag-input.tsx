'use client';
import { useState, type KeyboardEvent } from 'react';
import { X } from '@phosphor-icons/react/ssr';
import { cn } from '@/lib/utils';

export function TagInput({
  value,
  onChange,
  placeholder,
  max,
  tone = 'neutral',
  id,
  disabled,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  max?: number;
  tone?: 'neutral' | 'danger';
  id?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const atMax = max !== undefined && value.length >= max;

  function commit(raw: string) {
    const parts = raw.split(',').map((s) => s.trim()).filter((s) => s.length >= 2);
    const next = [...value];
    for (const p of parts) {
      if (max !== undefined && next.length >= max) break;
      if (!next.some((v) => v.toLowerCase() === p.toLowerCase())) next.push(p);
    }
    onChange(next);
    setDraft('');
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (draft.trim()) commit(draft);
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div
      className={cn(
        'flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-xl border border-ink/[0.12] bg-panel px-2 py-1.5 transition-[border-color,box-shadow] hover:border-ink/25 focus-within:border-ink focus-within:ring-4 focus-within:ring-lemon/70',
        disabled && 'opacity-60',
      )}
    >
      {value.map((tag) => (
        <span
          key={tag}
          className={cn(
            'inline-flex items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-[13px] font-semibold',
            tone === 'danger' ? 'bg-ink/[0.06] text-muted line-through decoration-ink/30' : 'bg-lemon text-ink',
          )}
        >
          {tag}
          <button type="button" disabled={disabled} onClick={() => onChange(value.filter((t) => t !== tag))} className="rounded-full p-0.5 text-ink/60 no-underline hover:bg-ink/10 hover:text-ink" aria-label={`Remove ${tag}`}>
            <X className="h-3 w-3" weight="bold" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        disabled={disabled || atMax}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => draft.trim() && commit(draft)}
        placeholder={atMax ? `Limit of ${max} reached` : value.length ? '' : placeholder}
        className="min-w-[140px] flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-faint"
      />
    </div>
  );
}
