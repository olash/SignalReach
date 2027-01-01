import { PLATFORM_META, type Platform } from '@/lib/platforms';
import { cn } from '@/lib/utils';

// Small monochrome brand marks in a coloured tile. Simple glyphs keep them crisp at 16–20px.
const GLYPHS: Record<Platform, React.ReactNode> = {
  reddit: (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <circle cx="10" cy="11.5" r="5.2" />
      <circle cx="14.6" cy="5" r="1.3" />
      <path d="M10 6.4 11 3.6l3.4.9" stroke="currentColor" strokeWidth="1" fill="none" />
      <circle cx="8" cy="11" r=".9" fill="var(--tile)" />
      <circle cx="12" cy="11" r=".9" fill="var(--tile)" />
      <path d="M8.2 13.4c1 .7 2.6.7 3.6 0" stroke="var(--tile)" strokeWidth=".8" fill="none" strokeLinecap="round" />
    </svg>
  ),
  twitter: (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M14.9 3h2.4l-5.3 6 6.2 8h-4.9l-3.8-5-4.4 5H2.7l5.6-6.4L2.4 3h5l3.5 4.6L14.9 3Zm-.8 12.6h1.3L6.8 4.3H5.4l8.7 11.3Z" />
    </svg>
  ),
  linkedin: (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M4.2 7.5h2.6V16H4.2V7.5Zm1.3-4.2a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM8.5 7.5H11v1.2h.1c.4-.7 1.2-1.4 2.6-1.4 2.7 0 3.2 1.8 3.2 4.1V16h-2.6v-4c0-1 0-2.2-1.3-2.2-1.4 0-1.6 1-1.6 2.1V16H8.5V7.5Z" />
    </svg>
  ),
  hackernews: (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M5 4h2.3l2.7 5.3L12.7 4H15l-3.9 7.2V16H8.9v-4.8L5 4Z" />
    </svg>
  ),
  bluesky: (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M5.6 4.2C7.4 5.6 9.4 8.3 10 9.7c.6-1.4 2.6-4.1 4.4-5.5 1.3-1 3.4-1.7 3.4.7 0 .5-.3 4-.4 4.6-.6 2-2.6 2.5-4.4 2.2 3.1.5 3.9 2.3 2.2 4.1-3.3 3.4-4.7-.9-5.1-2l-.1-.3-.1.3c-.4 1.1-1.8 5.4-5.1 2-1.7-1.8-.9-3.6 2.2-4.1-1.8.3-3.8-.2-4.4-2.2-.1-.6-.4-4.1-.4-4.6 0-2.4 2.1-1.7 3.4-.7Z" />
    </svg>
  ),
  youtube: (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M8 6.5v7l6-3.5-6-3.5Z" />
    </svg>
  ),
  // A briefcase: a company hiring.
  jobs: (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M7.5 5V4a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 12.5 4v1H16a1 1 0 0 1 1 1v3.2c-2 .9-4.4 1.3-7 1.3s-5-.4-7-1.3V6a1 1 0 0 1 1-1h3.5Zm1.5 0h2V4H9v1Zm-6 5.8c2.1.8 4.5 1.2 7 1.2s4.9-.4 7-1.2V16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5.2Z" />
    </svg>
  ),
  // A folded newspaper.
  news: (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path d="M3 4h11v10.5a1.5 1.5 0 0 0 1.5 1.5H4.5A1.5 1.5 0 0 1 3 14.5V4Zm2 2v3h7V6H5Zm0 4.5v1h7v-1H5Zm0 2.5v1h7v-1H5Zm10.5-6H17v7.5a1.5 1.5 0 0 1-1.5 1.5V7Z" />
    </svg>
  ),
};

export function PlatformIcon({ platform, size = 18, className }: { platform: Platform; size?: number; className?: string }) {
  const meta = PLATFORM_META[platform];
  return (
    <span
      title={meta.label}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-[5px] text-white', className)}
      style={{ width: size, height: size, background: meta.color, ['--tile' as string]: meta.color, padding: size * 0.14 }}
    >
      {GLYPHS[platform]}
    </span>
  );
}
