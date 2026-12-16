'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BarChart3, Check, ChevronsUpDown, CreditCard, Inbox, KanbanSquare, LogOut, Menu as MenuIcon, Plus, Radar, Settings, User, X } from 'lucide-react';
import { LogoMark } from '@/components/logo';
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
  usage: { drafts: number; manualScans: number };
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
        { href: `${base}/inbox`, label: 'Inbox', icon: Inbox, count: newCount, key: 'G I' },
        { href: `${base}/pipeline`, label: 'Pipeline', icon: KanbanSquare, key: 'G P' },
        { href: `${base}/analytics`, label: 'Analytics', icon: BarChart3, key: 'G A' },
        { href: `${base}/listening`, label: 'Listening', icon: Radar, key: 'G L' },
        { href: `${base}/settings`, label: 'Settings', icon: Settings, key: 'G S' },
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
      <div className="px-3 pt-3">
        <Menu>
          <MenuTrigger asChild>
            <button className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-subtle" data-testid="workspace-switcher">
              <LogoMark size={22} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{current?.name ?? 'SignalReach'}</span>
                <span className="block text-2xs capitalize text-muted">{limits.name} plan</span>
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 text-faint" />
            </button>
          </MenuTrigger>
          <MenuContent className="w-60">
            <MenuLabel>Workspaces</MenuLabel>
            {workspaces.map((w) => (
              <MenuItem key={w.id} onSelect={() => router.push(`/app/${w.id}/inbox`)}>
                <span className="flex h-5 w-5 items-center justify-center rounded bg-subtle text-2xs font-semibold uppercase">{w.name.slice(0, 1)}</span>
                <span className="flex-1 truncate">{w.name}</span>
                {w.id === currentId && <Check className="h-3.5 w-3.5" />}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem onSelect={() => router.push(ownedCount >= limits.workspaces ? '/app/billing' : '/onboarding?new=1')}>
              <Plus className="h-3.5 w-3.5" /> New workspace
              {ownedCount >= limits.workspaces && <span className="ml-auto text-2xs text-faint">Upgrade</span>}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>

      <nav className="mt-4 flex-1 space-y-0.5 px-3" aria-label="Workspace">
        {nav.map((item) => {
          const active = inWorkspace && pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium transition-colors',
                active ? 'bg-panel text-ink shadow-xs ring-1 ring-line' : 'text-muted hover:bg-subtle hover:text-ink',
              )}
              aria-current={active ? 'page' : undefined}
            >
              <item.icon className={cn('h-4 w-4', active ? 'text-ink' : 'text-faint group-hover:text-muted')} />
              <span className="flex-1">{item.label}</span>
              {item.count ? <span className="rounded-full bg-accent px-1.5 text-2xs font-semibold tabular-nums text-white">{item.count > 99 ? '99+' : item.count}</span> : <Kbd className="hidden opacity-0 group-hover:opacity-100 lg:inline-flex">{item.key}</Kbd>}
            </Link>
          );
        })}
        {!current && (
          <Link href="/onboarding" className="flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium text-accent hover:bg-subtle">
            <Plus className="h-4 w-4" /> Create a workspace
          </Link>
        )}
      </nav>

      <div className="space-y-3 p-3">
        <div className="rounded-lg border border-line bg-panel p-3">
          <div className="flex items-center justify-between text-2xs">
            <span className="font-medium text-ink">AI drafts this month</span>
            <span className="tabular-nums text-muted">
              {usage.drafts}/{limits.drafts}
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuenow={usage.drafts} aria-valuemin={0} aria-valuemax={limits.drafts} aria-label="AI drafts used">
            <div className={cn('h-full rounded-full', draftPct >= 90 ? 'bg-danger' : 'bg-accent')} style={{ width: `${draftPct}%` }} />
          </div>
          {plan !== 'agency' && (
            <Link href="/app/billing" className="mt-2.5 block text-2xs font-medium text-accent hover:underline">
              {plan === 'free' ? 'Upgrade for more drafts, LinkedIn & alerts →' : 'Upgrade to Agency →'}
            </Link>
          )}
        </div>
        <Menu>
          <MenuTrigger asChild>
            <button className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-subtle" data-testid="user-menu">
              <Avatar name={user.name ?? user.email} src={user.avatar} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{user.name ?? 'Account'}</span>
                <span className="block truncate text-2xs text-muted">{user.email}</span>
              </span>
            </button>
          </MenuTrigger>
          <MenuContent className="w-56" align="start">
            <MenuItem onSelect={() => router.push('/app/account')}>
              <User className="h-3.5 w-3.5" /> Account
            </MenuItem>
            <MenuItem onSelect={() => router.push('/app/billing')}>
              <CreditCard className="h-3.5 w-3.5" /> Billing
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => void signOut()}>
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-line bg-subtle/50 lg:block">{content}</aside>
      <div className="fixed inset-x-0 top-0 z-30 flex h-12 items-center gap-2 border-b border-line bg-canvas/90 px-3 backdrop-blur lg:hidden">
        <button onClick={() => setOpen(true)} className="rounded-md p-1.5 hover:bg-subtle" aria-label="Open menu">
          <MenuIcon className="h-5 w-5" />
        </button>
        <span className="truncate text-sm font-semibold">{current?.name ?? 'SignalReach'}</span>
      </div>
      <div className="h-12 lg:hidden" />
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/30" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 bg-canvas shadow-pop animate-slide-up">
            <button onClick={() => setOpen(false)} className="absolute right-2 top-3 rounded-md p-1.5 hover:bg-subtle" aria-label="Close menu">
              <X className="h-4 w-4" />
            </button>
            {content}
          </div>
        </div>
      )}
    </>
  );
}
