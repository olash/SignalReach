'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CaretUpDown, ChartBar, Check, CreditCard, GearSix, Kanban, List, Plus, SignOut, Tray, UserCircle, WaveTriangle, X } from '@phosphor-icons/react/ssr';
import { LogoMark, Wordmark } from '@/components/logo';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Avatar, Kbd } from '@/components/ui/misc';
import { signOut } from '@/lib/actions/account';
import type { PlanTier } from '@/lib/plans';
import { cn } from '@/lib/utils';

type WsItem = { id: string; name: string; persona: string; role: string; isOwner: boolean };

export function Sidebar({
  user,
  plan,
  limits,
  usage,
  workspaces,
  currentId,
  inWorkspace,
  newCount,
}: {
  user: { name: string | null; email: string; avatar: string | null };
  plan: PlanTier;
  limits: { drafts: number; workspaces: number; name: string };
  usage: { drafts: number; manualScans: number; searches: number };
  workspaces: WsItem[];
  currentId: string | null;
  inWorkspace: boolean;
  newCount: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prevPath, setPrevPath] = useState(pathname);
  if (pathname !== prevPath) {
    setPrevPath(pathname);
    setOpen(false);
  }
  const current = workspaces.find((w) => w.id === currentId) ?? null;
  const base = current ? `/app/${current.id}` : null;
  const nav = base
    ? [
        { href: `${base}/inbox`, label: 'Inbox', icon: Tray, count: newCount, key: 'G I' },
        { href: `${base}/pipeline`, label: 'Pipeline', icon: Kanban, key: 'G P' },
        { href: `${base}/analytics`, label: 'Analytics', icon: ChartBar, key: 'G A' },
        { href: `${base}/listening`, label: 'Listening', icon: WaveTriangle, key: 'G L' },
        { href: `${base}/settings`, label: 'Settings', icon: GearSix, key: 'G S' },
      ]
    : [];
  const ownedCount = workspaces.filter((w) => w.isOwner).length;
  const draftPct = Math.min(100, Math.round((usage.drafts / limits.drafts) * 100));

  // "g then i" style navigation, like Linear.
  useEffect(() => {
    let pending = false;
    let timer: ReturnType<typeof setTimeout>;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'g') {
        pending = true;
        clearTimeout(timer);
        timer = setTimeout(() => (pending = false), 800);
        return;
      }
      if (!pending || !base) return;
      pending = false;
      const map: Record<string, string> = { i: 'inbox', p: 'pipeline', a: 'analytics', l: 'listening', s: 'settings' };
      if (map[e.key]) {
        e.preventDefault();
        router.push(`${base}/${map[e.key]}`);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [base, router]);

  const content = (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-4 pt-5">
        <Link href="/app" aria-label="SignalReach home" className="inline-flex items-center gap-1.5 rounded-lg">
          <LogoMark size={26} tone="paper" />
          <Wordmark height={16} tone="paper" />
        </Link>
      </div>
      <div className="px-3">
        <Menu>
          <MenuTrigger asChild>
            <button
              className="flex w-full items-center gap-2.5 rounded-2xl bg-white/[0.06] px-2.5 py-2 text-left ring-1 ring-white/10 transition-colors hover:bg-white/[0.1]"
              data-testid="workspace-switcher"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-lemon font-display text-sm font-extrabold uppercase text-ink">
                {(current?.name ?? 'S').slice(0, 1)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold text-white">{current?.name ?? 'SignalReach'}</span>
                <span className="block text-2xs capitalize text-white/55">{limits.name} plan</span>
              </span>
              <CaretUpDown className="h-4 w-4 text-white/50" weight="bold" />
            </button>
          </MenuTrigger>
          <MenuContent className="w-60">
            <MenuLabel>Workspaces</MenuLabel>
            {workspaces.map((w) => (
              <MenuItem key={w.id} onSelect={() => router.push(`/app/${w.id}/inbox`)}>
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-lemon text-2xs font-extrabold uppercase">{w.name.slice(0, 1)}</span>
                <span className="flex-1 truncate">{w.name}</span>
                {w.id === currentId && <Check weight="bold" />}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem onSelect={() => router.push(ownedCount >= limits.workspaces ? '/app/billing' : '/onboarding?new=1')}>
              <Plus weight="bold" /> New workspace
              {ownedCount >= limits.workspaces && <span className="ml-auto rounded-full bg-lemon px-1.5 text-2xs font-bold">Upgrade</span>}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>

      <nav className="mt-5 flex-1 space-y-0.5 px-3" aria-label="Workspace">
        {nav.map((item) => {
          const active = inWorkspace && pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group flex h-10 items-center gap-3 rounded-full px-3 text-sm font-semibold transition-colors',
                active ? 'bg-lemon text-ink' : 'text-white/70 hover:bg-white/[0.08] hover:text-white',
              )}
              aria-current={active ? 'page' : undefined}
            >
              <item.icon className="h-5 w-5" weight={active ? 'fill' : 'regular'} />
              <span className="flex-1">{item.label}</span>
              {item.count ? (
                <span className={cn('rounded-full px-2 text-2xs font-bold tabular-nums', active ? 'bg-ink text-lemon' : 'bg-lemon text-ink')}>
                  {item.count > 99 ? '99+' : item.count}
                </span>
              ) : (
                <Kbd className="hidden border-white/15 border-b-white/25 bg-white/5 text-white/60 opacity-0 group-hover:opacity-100 lg:inline-flex">{item.key}</Kbd>
              )}
            </Link>
          );
        })}
        {!current && (
          <Link href="/onboarding" className="flex h-10 items-center gap-3 rounded-full bg-lemon px-3 text-sm font-bold text-ink hover:bg-lemon-deep">
            <Plus className="h-5 w-5" weight="bold" /> Create a workspace
          </Link>
        )}
      </nav>

      <div className="space-y-3 p-3">
        <div className="rounded-2xl bg-white/[0.06] p-3.5 ring-1 ring-white/10">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">AI drafts this month</span>
            <span className="tabular-nums text-white/60">
              {usage.drafts}/{limits.drafts}
            </span>
          </div>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={usage.drafts} aria-valuemin={0} aria-valuemax={limits.drafts} aria-label="AI drafts used">
            <div className={cn('h-full rounded-full', draftPct >= 90 ? 'bg-peach' : 'bg-lemon')} style={{ width: `${Math.max(draftPct, 2)}%` }} />
          </div>
          {plan !== 'agency' && (
            <Link href="/app/billing" className="mt-3 block text-xs font-semibold text-lemon underline-offset-4 hover:underline">
              {plan === 'free' ? 'Upgrade for more searches, drafts & alerts →' : 'Upgrade to Agency →'}
            </Link>
          )}
        </div>
        <Menu>
          <MenuTrigger asChild>
            <button className="flex w-full items-center gap-2.5 rounded-2xl px-2 py-2 text-left transition-colors hover:bg-white/[0.08]" data-testid="user-menu">
              <Avatar name={user.name ?? user.email} src={user.avatar} size={30} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold text-white">{user.name ?? 'Account'}</span>
                <span className="block truncate text-2xs text-white/55">{user.email}</span>
              </span>
            </button>
          </MenuTrigger>
          <MenuContent className="w-56" align="start">
            <MenuItem onSelect={() => router.push('/app/account')}>
              <UserCircle /> Account
            </MenuItem>
            <MenuItem onSelect={() => router.push('/app/billing')}>
              <CreditCard /> Billing
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => void signOut()}>
              <SignOut /> Sign out
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 bg-ink lg:block">{content}</aside>
      <div className="fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-2 bg-ink px-3 text-white lg:hidden">
        <button onClick={() => setOpen(true)} className="rounded-full p-2 hover:bg-white/10" aria-label="Open menu">
          <List className="h-5 w-5" weight="bold" />
        </button>
        <LogoMark size={24} tone="paper" />
        <span className="truncate text-sm font-bold">{current?.name ?? 'SignalReach'}</span>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[280px] bg-ink shadow-pop animate-slide-up">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-4 rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Close menu">
              <X className="h-4 w-4" weight="bold" />
            </button>
            {content}
          </div>
        </div>
      )}
    </>
  );
}
