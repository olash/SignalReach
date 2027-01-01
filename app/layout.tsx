import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { GeistMono } from 'geist/font/mono';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import './globals.css';

// Mona Sans (variable weight + width). Headlines use it a little expanded.
const display = localFont({
  src: './fonts/mona-sans.woff2',
  variable: '--font-display',
  weight: '200 900',
  display: 'swap',
  declarations: [{ prop: 'font-stretch', value: '75% 125%' }],
});

const sans = localFont({
  src: [
    { path: './fonts/figtree.woff2', weight: '300 900', style: 'normal' },
    { path: './fonts/figtree-italic.woff2', weight: '300 900', style: 'italic' },
  ],
  variable: '--font-sans',
  display: 'swap',
});

const marker = localFont({
  src: './fonts/caveat-brush.woff2',
  variable: '--font-marker',
  weight: '400',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
  title: { default: 'SignalReach: find people already asking for what you sell', template: '%s · SignalReach' },
  description:
    'SignalReach reads Reddit, X, LinkedIn, Hacker News, Bluesky and YouTube for people asking for what you sell, highlights the line that matters and helps you reply while it is still warm.',
  openGraph: { type: 'website', siteName: 'SignalReach' },
};

export const viewport: Viewport = { themeColor: '#F4F4F0' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${marker.variable} ${GeistMono.variable}`}>
      <body className="min-h-screen font-sans">
        <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        <Toaster
          position="bottom-right"
          toastOptions={{
            className: 'font-sans text-[13px] !rounded-2xl !border-ink/10 !shadow-pop',
          }}
        />
      </body>
    </html>
  );
}
