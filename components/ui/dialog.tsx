'use client';
import * as D from '@radix-ui/react-dialog';
import { X } from '@phosphor-icons/react/ssr';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-ink/40 animate-fade-in" />
        <D.Content
          className={cn(
            'fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 rounded-[22px] bg-panel shadow-pop animate-slide-up focus:outline-none',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 px-6 pt-6">
            <div>
              <D.Title className="font-display text-xl font-bold tracking-[-0.025em] text-ink">{title}</D.Title>
              {description ? (
                <D.Description className="mt-1.5 text-[13px] leading-relaxed text-muted">{description}</D.Description>
              ) : (
                <D.Description className="sr-only">{typeof title === 'string' ? title : 'Dialog'}</D.Description>
              )}
            </div>
            <D.Close className="-mr-2 -mt-1 rounded-full p-2 text-muted hover:bg-ink/[0.06] hover:text-ink" aria-label="Close">
              <X className="h-4 w-4" weight="bold" />
            </D.Close>
          </div>
          {children && <div className="px-6 py-5">{children}</div>}
          {footer && <div className="flex justify-end gap-2 rounded-b-[22px] border-t border-ink/[0.07] bg-canvas/60 px-6 py-4">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
