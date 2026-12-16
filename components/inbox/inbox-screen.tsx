'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowDownWideNarrow, Bookmark, Check, ChevronDown, Inbox, Loader2, Radar, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { PlatformIcon } from '@/components/platform-icon';
import { Button, buttonClass } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/menu';
import { EmptyState, Kbd, Segmented } from '@/components/ui/misc';
import { setSignalStatus } from '@/lib/actions/signals';
import { PLATFORMS, PLATFORM_META, type Platform } from '@/lib/platforms';
import { ago, cn, timeUntil } from '@/lib/utils';
import { SignalDetail } from './signal-detail';
import { SignalRow } from './signal-row';
import { VIEW_STATUSES, type InboxSignal, type InboxView, type InboxWorkspace, type ScanRunInfo, type SignalStatus } from './types';
import { useScan } from './use-scan';

interface Filters {
  view: InboxView;
  platform: Platform | null;
  sort: 'score' | 'recent';
  showLow: boolean;
  q: string;
}

export function InboxScreen({
  workspace,
  signals,
  counts,
  filters,
  initialSelected,
  latestRun,
  hasKeywords,
  welcome,
}: {
  workspace: InboxWorkspace;
  signals: InboxSignal[];
  counts: { new: number; low: number; saved: number; replied: number };
  filters: Filters;
  initialSelected: string | null;
  latestRun: ScanRunInfo | null;
  hasKeywords: boolean;
  welcome: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [items, setItems] = useState(signals);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelected && signals.some((s) => s.id === initialSelected) ? initialSelected : (signals[0]?.id ?? null),
  );
  const [mobileDetail, setMobileDetail] = useState(!!initialSelected);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState(filters.q);
  const [draftRequest, setDraftRequest] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const { run, scanning, scan } = useScan(workspace.id, latestRun);

  // Server refreshes (after an action revalidates) replace the optimistic list.
  const [prevSignals, setPrevSignals] = useState(signals);
  if (signals !== prevSignals) {
    setPrevSignals(signals);
    setItems(signals);
  }

  const selected = useMemo(() => items.find((s) => s.id === selectedId) ?? items[0] ?? null, [items, selectedId]);

  const setParams = useCallback(
    (patch: Partial<Record<'view' | 'platform' | 'sort' | 'low' | 'q', string | null>>) => {
      const params = new URLSearchParams();
      const next = { view: filters.view, platform: filters.platform, sort: filters.sort, low: filters.showLow ? '1' : null, q: filters.q || null, ...patch };
      if (next.view && next.view !== 'new') params.set('view', next.view);
      if (next.platform) params.set('platform', next.platform);
      if (next.sort && next.sort !== 'score') params.set('sort', next.sort);
      if (next.low) params.set('low', next.low);
      if (next.q) params.set('q', next.q);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [filters, pathname, router],
  );

  const select = useCallback((id: string) => {
    setSelectedId(id);
    setMobileDetail(true);
    const url = new URL(window.location.href);
    url.searchParams.set('s', id);
    url.searchParams.delete('welcome');
    window.history.replaceState(null, '', url);
  }, []);

  const onCheck = useCallback((id: string, value: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const changeStatus = useCallback(
    async (ids: string[], status: SignalStatus) => {
      if (!ids.length) return;
      const prev = items;
      const previous = new Map(prev.filter((s) => ids.includes(s.id)).map((s) => [s.id, s.status]));
      const stays = VIEW_STATUSES[filters.view].includes(status);
      const currentId = selectedId ?? prev[0]?.id ?? null;
      const idx = prev.findIndex((s) => s.id === currentId);
      if (stays) {
        setItems(prev.map((s) => (ids.includes(s.id) ? { ...s, status } : s)));
      } else {
        const remaining = prev.filter((s) => !ids.includes(s.id));
        setItems(remaining);
        if (currentId && ids.includes(currentId)) {
          const after = prev.slice(idx + 1).find((s) => !ids.includes(s.id)) ?? remaining[remaining.length - 1];
          setSelectedId(after?.id ?? null);
        }
      }
      setChecked(new Set());
      const pending = setSignalStatus(ids, status);
      // Offer Undo straight away rather than after the round trip.
      let toastId: string | number | undefined;
      if (!stays) {
        const label = status === 'archived' ? 'Archived' : `Moved to ${status}`;
        const removed = prev.filter((s) => ids.includes(s.id));
        toastId = toast(`${label}${ids.length > 1 ? ` (${ids.length})` : ''}`, {
          duration: 8000,
          action: {
            label: 'Undo',
            onClick: async () => {
              const done = await pending;
              if (!done.ok) return;
              setItems((curr) => {
                const have = new Set(curr.map((s) => s.id));
                const restored = [...curr];
                for (const s of removed) {
                  if (have.has(s.id)) continue;
                  restored.splice(Math.min(prev.indexOf(s), restored.length), 0, s);
                }
                return restored;
              });
              const groups = new Map<SignalStatus, string[]>();
              for (const [id, st] of previous) groups.set(st, [...(groups.get(st) ?? []), id]);
              for (const [st, group] of groups) {
                const undone = await setSignalStatus(group, st);
                if (!undone.ok) toast.error(undone.error);
              }
            },
          },
        });
      }
      const res = await pending;
      if (!res.ok) {
        if (toastId !== undefined) toast.dismiss(toastId);
        setItems(prev);
        toast.error(res.error);
      }
    },
    [items, filters.view, selectedId],
  );

  // Keyboard shortcuts (Linear/Superhuman style).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="menu"], [role="dialog"]')) return;
      if (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) {
        if (e.key === 'Escape') t.blur();
        return;
      }
      const idx = items.findIndex((s) => s.id === selected?.id);
      const cur = items[idx];
      switch (e.key) {
        case 'j':
        case 'ArrowDown':
          if (items[idx + 1]) select(items[idx + 1].id);
          break;
        case 'k':
        case 'ArrowUp':
          if (idx > 0) select(items[idx - 1].id);
          break;
        case 'e':
          if (checked.size) void changeStatus([...checked], 'archived');
          else if (cur) void changeStatus([cur.id], cur.status === 'archived' ? 'new' : 'archived');
          break;
        case 's':
          if (checked.size) void changeStatus([...checked], 'saved');
          else if (cur) void changeStatus([cur.id], cur.status === 'saved' ? 'new' : 'saved');
          break;
        case 'r':
          if (cur) void changeStatus([cur.id], 'replied');
          break;
        case 'o':
          if (cur?.url) window.open(cur.url, '_blank', 'noopener,noreferrer');
          break;
        case 'd':
          if (cur) setDraftRequest((n) => n + 1);
          break;
        case 'x':
          if (cur) onCheck(cur.id, !checked.has(cur.id));
          break;
        case '/':
          searchRef.current?.focus();
          break;
        case 'Escape':
          setChecked(new Set());
          break;
        default:
          return;
      }
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, selected, checked, changeStatus, select, onCheck]);

  const selectedKey = selected?.id;
  useEffect(() => {
    if (selectedKey) document.querySelector(`[data-signal-id="${selectedKey}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedKey]);

  const status = scanning
    ? 'Scanning now…'
    : workspace.lastScanAt
      ? `Last scan ${ago(workspace.lastScanAt)}${workspace.nextScanAt ? ` · next ${timeUntil(workspace.nextScanAt)}` : ''}`
      : 'No scans yet';

  const emptyCopy: Record<InboxView, { title: string; body: string }> = {
    new: { title: 'Inbox zero', body: 'Nothing new above your score threshold. New signals land here after each scan.' },
    saved: { title: 'Nothing saved', body: 'Press S on a signal to save it for later.' },
    replied: { title: 'No replies yet', body: 'Signals you reply to show up here and in your pipeline.' },
    all: { title: 'No signals yet', body: 'Run a scan to pull in matching posts.' },
    archived: { title: 'Archive is empty', body: 'Press E to archive signals you are not interested in.' },
  };

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col lg:h-screen">
      <PageHeader
        title="Inbox"
        description={
          <span className="inline-flex items-center gap-1.5" data-testid="scan-status">
            {scanning && <Loader2 className="h-3 w-3 animate-spin" />}
            {status}
          </span>
        }
        actions={
          <Button variant="secondary" size="sm" onClick={scan} loading={scanning} disabled={!hasKeywords} data-testid="scan-now">
            {!scanning && <RefreshCw className="h-3.5 w-3.5" />} Scan now
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 sm:px-5">
        <Segmented
          value={filters.view}
          onChange={(v) => setParams({ view: v, low: null })}
          options={[
            { value: 'new', label: 'New', count: counts.new },
            { value: 'saved', label: 'Saved', count: counts.saved },
            { value: 'replied', label: 'Replied', count: counts.replied },
            { value: 'all', label: 'All' },
            { value: 'archived', label: 'Archived' },
          ]}
        />
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="sm" data-testid="platform-filter">
              {filters.platform ? <PlatformIcon platform={filters.platform} size={14} /> : null}
              {filters.platform ? PLATFORM_META[filters.platform].short : 'All platforms'}
              <ChevronDown className="h-3.5 w-3.5 text-faint" />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => setParams({ platform: null })}>
              All platforms {!filters.platform && <Check className="ml-auto h-3.5 w-3.5" />}
            </MenuItem>
            {PLATFORMS.map((p) => (
              <MenuItem key={p} onSelect={() => setParams({ platform: p })}>
                <PlatformIcon platform={p} size={14} /> {PLATFORM_META[p].label}
                {filters.platform === p && <Check className="ml-auto h-3.5 w-3.5" />}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="sm">
              <ArrowDownWideNarrow className="h-3.5 w-3.5" /> {filters.sort === 'score' ? 'Highest intent' : 'Most recent'}
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>Sort by</MenuLabel>
            <MenuItem onSelect={() => setParams({ sort: 'score' })}>Highest intent {filters.sort === 'score' && <Check className="ml-auto h-3.5 w-3.5" />}</MenuItem>
            <MenuItem onSelect={() => setParams({ sort: 'recent' })}>Most recent {filters.sort === 'recent' && <Check className="ml-auto h-3.5 w-3.5" />}</MenuItem>
          </MenuContent>
        </Menu>
        <form
          className="relative ml-auto w-full sm:w-56"
          onSubmit={(e) => {
            e.preventDefault();
            setParams({ q: search.trim() || null });
          }}
        >
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search signals"
            aria-label="Search signals"
            className="h-8 w-full rounded-md border border-line bg-panel pl-8 pr-8 text-[13px] placeholder:text-faint focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          {filters.q ? (
            <button type="button" onClick={() => (setSearch(''), setParams({ q: null }))} className="absolute right-2 top-1/2 -translate-y-1/2 text-faint hover:text-ink" aria-label="Clear search">
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <Kbd className="absolute right-2 top-1/2 -translate-y-1/2">/</Kbd>
          )}
        </form>
      </div>

      {welcome && scanning && (
        <div className="flex items-center gap-3 border-b border-accent/15 bg-accent-soft/60 px-5 py-2.5 text-[13px]">
          <Sparkles className="h-4 w-4 text-accent" />
          <span>
            <span className="font-medium">Your first scan is running.</span> Signals will appear here as they are scored. This usually takes under a minute.
          </span>
        </div>
      )}

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(340px,440px)_1fr]">
        <div className={cn('flex min-h-0 flex-col border-line lg:border-r', mobileDetail && selected && 'hidden lg:flex')}>
          {checked.size > 0 && (
            <div className="flex items-center gap-2 border-b border-line bg-ink px-4 py-2 text-white animate-fade-in">
              <span className="text-[13px] font-medium">{checked.size} selected</span>
              <div className="flex-1" />
              <button onClick={() => changeStatus([...checked], 'saved')} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-white/10">
                <Bookmark className="h-3.5 w-3.5" /> Save
              </button>
              <button onClick={() => changeStatus([...checked], 'archived')} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-white/10">
                <Archive className="h-3.5 w-3.5" /> Archive
              </button>
              <button onClick={() => setChecked(new Set())} className="rounded p-1 hover:bg-white/10" aria-label="Clear selection">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto" role="listbox" aria-label="Signals" data-testid="signal-list">
            {items.map((s) => (
              <SignalRow key={s.id} signal={s} active={s.id === selected?.id} checked={checked.has(s.id)} onSelect={select} onCheck={onCheck} />
            ))}
            {items.length === 0 &&
              (!hasKeywords ? (
                <EmptyState
                  className="py-16"
                  icon={<Radar className="h-5 w-5" />}
                  title="Add keywords to start listening"
                  description="Tell SignalReach what phrases to look for and it will start scanning."
                  action={
                    <Link href={`/app/${workspace.id}/listening`} className={buttonClass('primary', 'sm')}>
                      Add keywords
                    </Link>
                  }
                />
              ) : scanning && run && !workspace.lastScanAt ? (
                <div className="space-y-px p-4" aria-busy>
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex gap-3 py-3">
                      <div className="h-[18px] w-[18px] animate-pulse rounded bg-subtle" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-4/5 animate-pulse rounded bg-subtle" />
                        <div className="h-2.5 w-2/5 animate-pulse rounded bg-subtle" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  className="py-16"
                  icon={<Inbox className="h-5 w-5" />}
                  title={filters.q || filters.platform ? 'No matches' : emptyCopy[filters.view].title}
                  description={filters.q || filters.platform ? 'Try clearing the search or platform filter.' : emptyCopy[filters.view].body}
                />
              ))}
            {filters.view === 'new' && counts.low > 0 && (
              <button
                onClick={() => setParams({ low: filters.showLow ? null : '1' })}
                className="w-full px-4 py-3 text-center text-2xs font-medium text-muted hover:bg-subtle hover:text-ink"
                data-testid="toggle-low"
              >
                {filters.showLow ? `Hide ${counts.low} below your ${workspace.minScore}+ threshold` : `Show ${counts.low} lower-intent signal${counts.low === 1 ? '' : 's'} (below ${workspace.minScore})`}
              </button>
            )}
          </div>
          {items.length > 0 && (
            <div className="hidden items-center gap-3 border-t border-line px-4 py-2 text-2xs text-faint lg:flex">
              <span><Kbd>J</Kbd> <Kbd>K</Kbd> move</span>
              <span><Kbd>S</Kbd> save</span>
              <span><Kbd>E</Kbd> archive</span>
              <span><Kbd>D</Kbd> draft</span>
              <span><Kbd>O</Kbd> open</span>
            </div>
          )}
        </div>
        <div className={cn('min-h-0 bg-panel', mobileDetail && selected ? 'block' : 'hidden lg:block')}>
          {selected ? (
            <SignalDetail
              key={selected.id}
              signal={selected}
              defaultTone={workspace.replyTone}
              onStatus={(id, st) => changeStatus([id], st)}
              onBack={() => setMobileDetail(false)}
              draftRequest={draftRequest}
            />
          ) : (
            <EmptyState className="h-full" icon={<Inbox className="h-5 w-5" />} title="Select a signal" description="Pick a post on the left to read it and draft a reply." />
          )}
        </div>
      </div>
    </div>
  );
}
