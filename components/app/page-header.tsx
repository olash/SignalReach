import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-3 px-5 pb-5 pt-6 sm:px-8 sm:pt-8', className)}>
      <div className="min-w-0">
        <h1 className="font-display text-[30px] font-extrabold leading-none tracking-[-0.035em] sm:text-[34px]">{title}</h1>
        {description && <p className="mt-2 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
