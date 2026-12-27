'use client';
import * as M from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;

export function MenuContent({ children, align = 'start', className }: { children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={8} className={cn('z-50 min-w-[220px] rounded-2xl bg-panel p-1.5 shadow-pop animate-slide-up', className)}>
        {children}
      </M.Content>
    </M.Portal>
  );
}

export function MenuItem({
  children,
  onSelect,
  className,
  danger,
}: {
  children: ReactNode;
  onSelect?: (e: Event) => void;
  className?: string;
  danger?: boolean;
}) {
  return (
    <M.Item
      onSelect={onSelect}
      className={cn(
        'flex cursor-pointer select-none items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium outline-none data-[highlighted]:bg-ink/[0.06] [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0',
        danger ? 'text-danger data-[highlighted]:bg-danger-soft' : 'text-ink',
        className,
      )}
    >
      {children}
    </M.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <M.Label className="px-2.5 pb-1 pt-2 text-2xs font-semibold uppercase tracking-[0.08em] text-faint">{children}</M.Label>;
}

export function MenuSeparator() {
  return <M.Separator className="mx-1 my-1.5 h-px bg-ink/[0.08]" />;
}
