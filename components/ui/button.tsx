import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { Spinner } from './misc';

const variants = {
  primary: 'bg-ink text-white hover:bg-ink/85 active:bg-ink',
  lemon: 'bg-lemon text-ink hover:bg-lemon-deep active:bg-lemon',
  secondary: 'bg-panel text-ink ring-1 ring-inset ring-ink/[0.12] hover:bg-subtle hover:ring-ink/20',
  ghost: 'text-muted hover:bg-ink/[0.06] hover:text-ink',
  danger: 'bg-danger text-white hover:bg-danger/90',
  'danger-ghost': 'text-danger hover:bg-danger-soft',
  /** Kept for older call sites; the brand accent is the highlighter. */
  accent: 'bg-lemon text-ink hover:bg-lemon-deep active:bg-lemon',
} as const;

const sizes = {
  xs: 'h-7 px-2.5 text-xs gap-1 rounded-full',
  sm: 'h-8 px-3.5 text-[13px] gap-1.5 rounded-full',
  md: 'h-10 px-4 text-sm gap-2 rounded-full',
  lg: 'h-12 px-6 text-[15px] gap-2 rounded-full',
  icon: 'h-8 w-8 rounded-full justify-center',
} as const;

export type ButtonVariant = keyof typeof variants;
export type ButtonSize = keyof typeof sizes;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const base =
  'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-semibold tracking-[-0.005em] transition-[background-color,color,box-shadow,transform] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-45';

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', loading, disabled, children, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(base, variants[variant], sizes[size], className)}
      {...props}
    >
      {loading && <Spinner className="h-3.5 w-3.5 text-current" />}
      {children}
    </button>
  );
});

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}
