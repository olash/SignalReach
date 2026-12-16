import { cn } from '@/lib/utils';

export function LogoMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <rect width="24" height="24" rx="6" fill="rgb(var(--ink))" />
      <circle cx="8" cy="16" r="2" fill="#fff" />
      <path d="M8 10.5a5.5 5.5 0 0 1 5.5 5.5" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d="M8 5.5A10.5 10.5 0 0 1 18.5 16" stroke="rgb(var(--accent))" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-[15px] font-semibold tracking-tight text-ink', className)}>
      <LogoMark />
      SignalReach
    </span>
  );
}
