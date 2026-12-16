import type { Metadata, Viewport } from 'next';
import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
  title: { default: 'SignalReach: find buyers already asking for you', template: '%s · SignalReach' },
  description:
    'SignalReach watches Reddit, X, LinkedIn, Hacker News and Bluesky for people asking for what you sell, scores their intent with AI and drafts a reply that sounds like you.',
  openGraph: { type: 'website', siteName: 'SignalReach' },
};

export const viewport: Viewport = { themeColor: '#fafaf9' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-screen font-sans">
        <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        <Toaster position="bottom-right" toastOptions={{ className: 'font-sans text-[13px]' }} />
      </body>
    </html>
  );
}
