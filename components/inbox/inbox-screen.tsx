'use client';
import Link from 'next/link';
import { automaticScans } from '@/lib/plans';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowsClockwise, BookmarkSimple, CaretDown, Check, Archive, MagnifyingGlass, Rows, SortDescending, SquaresFour, Tray, WaveTriangle, X } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { PlatformIcon } from '@/components/platform-icon';
import { Button, buttonClass } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/menu';
import { MarkerNote } from '@/components/brand/scribbles';
import { Masonry } from '@/components/ui/masonry';
import { EmptyState, Kbd, Segmented, Spinner } from '@/components/ui/misc';
import { setSignalStatus } from '@/lib/actions/signals';
import { PLATFORMS, PLATFORM_META, type Platform } from '@/lib/platforms';
import { ago, cn, timeUntil } from '@/lib/utils';
import { SignalDetail } from './signal-detail';
import { SignalCard, SignalRow } from './signal-row';
import { ScanReportCard } from './scan-report';
import { VIEW_STATUSES, type InboxSignal, type InboxView, type InboxWorkspace, type ScanReport, type ScanRunInfo, type SignalStatus } from './types';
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
  report,
  hasKeywords,
  welcome,
}: {
  workspace: InboxWorkspace;
  signals: InboxSignal[];
  counts: { new: number; maybe: number; low: number; saved: number; replied: number };
  filters: Filters;
  initialSelected: string | null;
  latestRun: ScanRunInfo | null;
  report: ScanReport | null;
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
  const [layout, setLayout] = useState<'list' | 'board'>('list');
  useEffect(() => {
    const saved = window.localStorage.getItem('sr-inbox-layout');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read a client-only preference after hydration
    if (saved === 'board') setLayout('board');
  }, []);
  const changeLayout = useCallback((l: 'list' | 'board') => {
    setLayout(l);
    setMobileDetail(false);
    window.localStorage.setItem('sr-inbox-layout', l);
  }, []);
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
      if (document.querySelector('[role="menu"], [role="dialog"]:not([data-inbox-sheet])')) return;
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
          setMobileDetail(false);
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
      ? `Last scan ${ago(workspace.lastScanAt)}${automaticScans() && workspace.nextScanAt ? ` · next ${timeUntil(workspace.nextScanAt)}` : ''}`
      : 'No scans yet';

  const emptyCopy: Record<InboxView, { title: string; body: string }> = {
    new: { title: 'Inbox zero', body: 'Nothing new above your score threshold. New signals land here after each scan.' },
    maybe: { title: 'No maybes', body: `Posts scoring ${workspace.maybeFloor}–${workspace.minScore - 1} land here: possible leads worth a quick look.` },
    saved: { title: 'Nothing saved', body: 'Press S on a signal to save it for later.' },
    replied: { title: 'No replies yet', body: 'Signals you reply to show up here and in your pipeline.' },
    all: { title: 'No signals yet', body: 'Run a scan to pull in matching posts.' },
    archived: { title: 'Archive is empty', body: 'Press E to archive signals you are not interested in.' },
  };

  const lowToggle =
    filters.view === 'new' && counts.low + counts.maybe > 0 ? (
      <button
        onClick={() => setParams({ low: filters.showLow ? null : '1' })}
        className="mx-auto my-2 block rounded-full px-4 py-2 text-center text-xs font-semibold text-muted hover:bg-ink/[0.06] hover:text-ink"
        data-testid="toggle-low"
      >
        {filters.showLow
          ? `Hide signals below your ${workspace.minScore}+ threshold`
          : `Show ${counts.low + counts.maybe} lower-intent signal${counts.low + counts.maybe === 1 ? '' : 's'} (below ${workspace.minScore})`}
      </button>
    ) : null;

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col lg:h-screen">
      <PageHeader
        className="pb-4"
        title="Inbox"
        description={
          <span className="inline-flex items-center gap-1.5" data-testid="scan-status">
            {scanning ? <Spinner className="h-3.5 w-3.5 text-ink" /> : <span aria-hidden className="h-2 w-2 rounded-full bg-success" />}
            {status}
          </span>
        }
        actions={
          <>
            <Segmented
              label="Layout"
              value={layout}
              onChange={changeLayout}
              options={[
                { value: 'list', label: <><Rows className="h-4 w-4" weight="bold" /><span className="sr-only sm:not-sr-only">List</span></> },
                { value: 'board', label: <><SquaresFour className="h-4 w-4" weight="bold" /><span className="sr-only sm:not-sr-only">Board</span></> },
              ]}
            />
            <Button variant="primary" size="sm" onClick={scan} loading={scanning} disabled={!hasKeywords} data-testid="scan-now">
              {!scanning && <ArrowsClockwise className="h-4 w-4" weight="bold" />} Scan now
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2 px-4 pb-3 sm:px-8">
        <Segmented
          value={filters.view}
          onChange={(v) => setParams({ view: v, low: null })}
          options={[
            { value: 'new', label: 'New', count: counts.new },
            { value: 'maybe', label: 'Maybe', count: counts.maybe },
            { value: 'saved', label: 'Saved', count: counts.saved },
            { value: 'replied', label: 'Replied', count: counts.replied },
            { value: 'all', label: 'All' },
            { value: 'archived', label: 'Archived' },
          ]}
        />
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="sm" data-testid="platform-filter">
              {filters.platform ? <PlatformIcon platform={filters.platform} size={16} className="rounded-full" /> : null}
              {filters.platform ? PLATFORM_META[filters.platform].short : 'All platforms'}
              <CaretDown className="h-3.5 w-3.5" weight="bold" />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => setParams({ platform: null })}>
              All platforms {!filters.platform && <Check className="ml-auto" weight="bold" />}
            </MenuItem>
            {PLATFORMS.map((p) => (
              <MenuItem key={p} onSelect={() => setParams({ platform: p })}>
                <PlatformIcon platform={p} size={18} className="rounded-full" /> {PLATFORM_META[p].label}
                {filters.platform === p && <Check className="ml-auto" weight="bold" />}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="sm">
              <SortDescending className="h-4 w-4" weight="bold" /> {filters.sort === 'score' ? 'Highest intent' : 'Most recent'}
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>Sort by</MenuLabel>
            <MenuItem onSelect={() => setParams({ sort: 'score' })}>Highest intent {filters.sort === 'score' && <Check className="ml-auto" weight="bold" />}</MenuItem>
            <MenuItem onSelect={() => setParams({ sort: 'recent' })}>Most recent {filters.sort === 'recent' && <Check className="ml-auto" weight="bold" />}</MenuItem>
          </MenuContent>
        </Menu>
        <form
          className="relative ml-auto w-full sm:w-64"
          onSubmit={(e) => {
            e.preventDefault();
            setParams({ q: search.trim() || null });
          }}
        >
          <MagnifyingGlass className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" weight="bold" />
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search signals"
            aria-label="Search signals"
            className="h-9 w-full rounded-full border border-ink/[0.1] bg-panel pl-10 pr-9 text-[13px] placeholder:text-faint hover:border-ink/25 focus:border-ink focus:outline-none focus:ring-4 focus:ring-lemon/70"
          />
          {filters.q ? (
            <button type="button" onClick={() => (setSearch(''), setParams({ q: null }))} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full text-muted hover:text-ink" aria-label="Clear search">
              <X className="h-3.5 w-3.5" weight="bold" />
            </button>
          ) : (
            <Kbd className="absolute right-3 top-1/2 -translate-y-1/2">/</Kbd>
          )}
        </form>
      </div>

      {welcome && scanning && (
        <div className="mx-4 mb-3 flex items-center gap-3 rounded-2xl bg-lemon px-4 py-3 text-[13px] sm:mx-8">
          <Spinner className="h-4 w-4 text-ink" />
          <span>
            <span className="font-bold">Your first scan is running.</span> Signals will appear here as they are scored. This usually takes under a minute.
          </span>
        </div>
      )}

      {report && !scanning && (filters.view === 'new' || filters.view === 'maybe') && !filters.q && !filters.platform && (
        <ScanReportCard report={report} workspaceId={workspace.id} minScore={workspace.minScore} onShowMaybe={() => setParams({ view: 'maybe', low: null })} />
      )}

      {layout === 'board' ? (
        <div className="relative min-h-0 flex-1">
          <div className="scrollbar-thin h-full overflow-y-auto px-4 pb-10 pt-1 sm:px-8" data-testid="signal-board">
            {items.length > 0 ? (
              <Masonry
                items={items}
                minColumn={290}
                render={(s) => <SignalCard key={s.id} signal={s} active={mobileDetail && s.id === selected?.id} onSelect={select} />}
              />
            ) : (
              <EmptyState
                className="py-20"
                icon={<Tray weight="duotone" />}
                title={filters.q || filters.platform ? 'No matches' : emptyCopy[filters.view].title}
                description={filters.q || filters.platform ? 'Try clearing the search or platform filter.' : emptyCopy[filters.view].body}
              />
            )}
            {lowToggle}
          </div>
          {mobileDetail && selected && (
            <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Signal" data-inbox-sheet>
              <div className="absolute inset-0 bg-ink/30 animate-fade-in" onClick={() => setMobileDetail(false)} />
              <div className="absolute inset-y-0 right-0 w-full max-w-[680px] overflow-hidden bg-panel shadow-pop animate-slide-up sm:inset-y-2 sm:right-2 sm:rounded-[24px]">
                <SignalDetail
                  key={selected.id}
                  signal={selected}
                  defaultTone={workspace.replyTone}
                  onStatus={(id, st) => changeStatus([id], st)}
                  onBack={() => setMobileDetail(false)}
                  draftRequest={draftRequest}
                  sheet
                />
              </div>
            </div>
          )}
        </div>
      ) : (
      <div className="grid min-h-0 flex-1 gap-0 lg:grid-cols-[minmax(360px,460px)_1fr] lg:gap-3 lg:px-3 lg:pb-3">
        <div className={cn('flex min-h-0 flex-col', mobileDetail && selected && 'hidden lg:flex')}>
          {checked.size > 0 && (
            <div className="mx-2 mb-1 flex items-center gap-1 rounded-full bg-ink py-1 pl-4 pr-1 text-white animate-slide-up">
              <span className="text-[13px] font-bold">{checked.size} selected</span>
              <div className="flex-1" />
              <button onClick={() => changeStatus([...checked], 'saved')} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold hover:bg-white/10">
                <BookmarkSimple className="h-4 w-4" weight="bold" /> Save
              </button>
              <button onClick={() => changeStatus([...checked], 'archived')} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold hover:bg-white/10">
                <Archive className="h-4 w-4" weight="bold" /> Archive
              </button>
              <button onClick={() => setChecked(new Set())} className="rounded-full p-2 hover:bg-white/10" aria-label="Clear selection">
                <X className="h-3.5 w-3.5" weight="bold" />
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
                  icon={<WaveTriangle weight="duotone" />}
                  title="Add keywords to start listening"
                  description="Tell SignalReach what phrases to look for and it will start scanning."
                  action={
                    <Link href={`/app/${workspace.id}/listening`} className={buttonClass('primary', 'sm')}>
                      Add keywords
                    </Link>
                  }
                />
              ) : scanning && run && !workspace.lastScanAt ? (
                <div className="space-y-2 p-3" aria-busy>
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex gap-3 rounded-2xl bg-panel/70 p-3.5">
                      <div className="h-6 w-6 animate-pulse rounded-full bg-ink/[0.07]" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-2/5 animate-pulse rounded-full bg-ink/[0.07]" />
                        <div className="h-3 w-4/5 animate-pulse rounded-full bg-ink/[0.07]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  className="py-16"
                  icon={<Tray weight="duotone" />}
                  title={filters.q || filters.platform ? 'No matches' : emptyCopy[filters.view].title}
                  description={filters.q || filters.platform ? 'Try clearing the search or platform filter.' : emptyCopy[filters.view].body}
                />
              ))}
            {lowToggle}
          </div>
          {items.length > 0 && (
            <div className="hidden items-center gap-3 px-4 py-2.5 text-2xs text-muted lg:flex">
              <span><Kbd>J</Kbd> <Kbd>K</Kbd> move</span>
              <span><Kbd>S</Kbd> save</span>
              <span><Kbd>E</Kbd> archive</span>
              <span><Kbd>D</Kbd> draft</span>
              <span><Kbd>O</Kbd> open</span>
            </div>
          )}
        </div>
        <div className={cn('min-h-0 bg-panel lg:overflow-hidden lg:rounded-[24px] lg:shadow-card lg:ring-1 lg:ring-ink/[0.07]', mobileDetail && selected ? 'block' : 'hidden lg:block')}>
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
            <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
              <MarkerNote rotate={-3}>pick a conversation</MarkerNote>
              <p className="max-w-xs text-[13px] text-muted">Read it in full, see why it scored the way it did, and draft a reply.</p>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
