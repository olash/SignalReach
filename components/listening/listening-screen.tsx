'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState, useTransition } from 'react';
import { ArrowsClockwise, CheckCircle, Clock, Lock, MagicWand, Plus, Warning, X, XCircle } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { useScan } from '@/components/inbox/use-scan';
import { PlatformIcon } from '@/components/platform-icon';
import { TagInput } from '@/components/tag-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/misc';
import { Switch } from '@/components/ui/switch';
import { addKeywords, removeKeyword, suggestMoreKeywords, updateWorkspace } from '@/lib/actions/workspace';
import { SCAN_FILTER_LABEL, type ScanFilterReason } from '@/lib/pipeline/quality';
import { automaticScans } from '@/lib/plans';
import { PLATFORMS, PLATFORM_META, type Platform } from '@/lib/platforms';
import { ago, cn, timeUntil } from '@/lib/utils';

interface Keyword {
  id: string;
  term: string;
  kind: 'include' | 'exclude';
}
interface Run {
  id: string;
  trigger: 'manual' | 'schedule' | 'onboarding';
  status: 'queued' | 'running' | 'succeeded' | 'partial' | 'failed';
  started_at: string | null;
  finished_at: string | null;
  fetched: number;
  matched: number;
  inserted: number;
  filtered: Partial<Record<ScanFilterReason, number>> | null;
  skipped: number | null;
  errors: { platform?: string; provider?: string; query?: string; message: string }[];
  created_at: string;
}
interface SearchStat {
  platform: Platform;
  term: string;
  searches: number;
  useful: number;
  empty_streak: number;
  next_search_at: string | null;
}

/** Keywords whose every search keeps finding nothing useful: scheduled scans check them less often. */
function quietKeywords(stats: SearchStat[]): Map<string, number> {
  const byTerm = new Map<string, SearchStat[]>();
  for (const s of stats) byTerm.set(s.term, [...(byTerm.get(s.term) ?? []), s]);
  const quiet = new Map<string, number>();
  for (const [term, rows] of byTerm) {
    const streak = Math.min(...rows.map((r) => r.empty_streak));
    if (streak >= 2) quiet.set(term, streak);
  }
  return quiet;
}

export function ListeningScreen({
  workspace,
  canEdit,
  keywords,
  searchPlan,
  runs,
  searchStats,
  limits,
  manualScansUsed,
  searchesUsed,
  available,
}: {
  workspace: { id: string; platforms: Platform[]; minScore: number; excludedCommunities: string[]; lastScanAt: string | null; nextScanAt: string | null };
  canEdit: boolean;
  keywords: Keyword[];
  searchPlan: { topics: { keyword: string; terms: string[] }[]; competitors: string[]; subreddits: string[] } | null;
  runs: Run[];
  searchStats: SearchStat[];
  limits: { keywords: number; platforms: Platform[]; interval: string; automatic: boolean; canToggle: boolean; manualScans: number; searches: number; planName: string };
  manualScansUsed: number;
  searchesUsed: number | null;
  available: Record<Platform, boolean>;
}) {
  const automatic = limits.automatic;
  const router = useRouter();
  const includes = keywords.filter((k) => k.kind === 'include');
  const excludes = keywords.filter((k) => k.kind === 'exclude');
  const { scanning, scan } = useScan(workspace.id, runs[0] ? { id: runs[0].id, status: runs[0].status, inserted: runs[0].inserted, created_at: runs[0].created_at, finished_at: runs[0].finished_at } : null);
  const [platforms, setPlatforms] = useState(workspace.platforms);
  const [savingPlatforms, setSavingPlatforms] = useState(false);
  const [minScore, setMinScore] = useState(workspace.minScore);
  const [excluded, setExcluded] = useState(workspace.excludedCommunities);
  const [suggestions, setSuggestions] = useState<{ keywords: string[]; negativeKeywords: string[] } | null>(null);
  const [suggesting, startSuggest] = useTransition();
  const [saving, startSave] = useTransition();
  const quiet = quietKeywords(searchStats);
  const filtersDirty = minScore !== workspace.minScore || excluded.join('|') !== workspace.excludedCommunities.join('|');

  async function add(terms: string[], kind: 'include' | 'exclude') {
    const res = await addKeywords(workspace.id, terms, kind);
    if (!res.ok) toast.error(res.error);
    else router.refresh();
    return res.ok;
  }

  async function remove(id: string) {
    const res = await removeKeyword(workspace.id, id);
    if (!res.ok) toast.error(res.error);
  }

  async function togglePlatform(p: Platform, on: boolean) {
    const next = on ? [...platforms, p] : platforms.filter((x) => x !== p);
    if (!next.length) return toast.error('Keep at least one platform on.');
    const prev = platforms;
    setPlatforms(next);
    setSavingPlatforms(true);
    const res = await updateWorkspace(workspace.id, { platforms: next }).finally(() => setSavingPlatforms(false));
    if (!res.ok) {
      setPlatforms(prev);
      toast.error(res.error);
    } else toast.success(`${PLATFORM_META[p].label} ${on ? 'on' : 'off'}`);
  }

  function saveFilters() {
    startSave(async () => {
      const res = await updateWorkspace(workspace.id, { min_score: minScore, excluded_communities: excluded });
      if (!res.ok) toast.error(res.error);
      else toast.success('Filters saved');
    });
  }

  return (
    <div>
      <PageHeader
        title="Listening"
        description={
          automatic
            ? `Automatic scans run ${limits.interval} on your ${limits.planName} plan.`
            : `Scans run when you press Scan now: ${limits.manualScans.toLocaleString('en-US')} a month on your ${limits.planName} plan.${limits.canToggle && automaticScans() ? ' Turn on daily automatic scans in Settings.' : ''}`
        }
        actions={
          <Button variant="primary" size="sm" onClick={scan} loading={scanning} disabled={!includes.length} data-testid="scan-now">
            {!scanning && <ArrowsClockwise className="h-4 w-4" weight="bold" />} Scan now
          </Button>
        }
      />
      <div className="grid max-w-6xl gap-4 px-4 pb-10 sm:px-8 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Keywords"
              description="Posts that mention any of these are scored. Short phrases people actually type work best."
              action={
                <Badge tone={includes.length >= limits.keywords ? 'peach' : 'neutral'}>
                  {includes.length}/{limits.keywords}
                </Badge>
              }
            />
            <CardBody className="space-y-4">
              <KeywordList items={includes} onRemove={remove} tone="include" quiet={quiet} />
              {searchPlan && <HowWeSearch plan={searchPlan} keywords={includes.map((k) => k.term)} />}
              {quiet.size > 0 && (
                <p className="flex items-start gap-1.5 text-xs text-muted" data-testid="quiet-keywords">
                  <Clock className="mt-px h-3.5 w-3.5 shrink-0" weight="bold" />
                  <span>
                    Keywords marked with a clock haven&apos;t found a useful post lately
                    {automatic ? ', so automatic scans check them less often to save searches. Scan now always checks everything.' : '.'} Try rewording them the way a buyer
                    would ask.
                  </span>
                </p>
              )}
              <AddKeyword onAdd={(t) => add(t, 'include')} disabled={includes.length >= limits.keywords} placeholder="e.g. need a landing page designer" testId="add-keyword" />
              {includes.length >= limits.keywords && (
                <p className="text-xs text-muted">
                  You&apos;re at your plan&apos;s keyword limit. <Link href="/app/billing" className="font-semibold text-ink underline decoration-lemon decoration-2 underline-offset-2">Upgrade</Link> to track more.
                </p>
              )}
            </CardBody>
            <CardFooter className="justify-between">
              <span className="text-xs text-muted">Not sure what to track? Let the AI suggest phrases from your offer.</span>
              <Button
                size="sm"
                variant="lemon"
                loading={suggesting}
                onClick={() =>
                  startSuggest(async () => {
                    const res = await suggestMoreKeywords(workspace.id);
                    if (!res.ok) toast.error(res.error);
                    else setSuggestions(res.data);
                  })
                }
              >
                {!suggesting && <MagicWand className="h-4 w-4" weight="bold" />} Suggest
              </Button>
            </CardFooter>
            {suggestions && (
              <div className="rounded-b-card border-t border-ink/[0.07] bg-lemon-soft px-5 py-4 animate-fade-in sm:px-6">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-bold">Suggestions</p>
                  <button onClick={() => setSuggestions(null)} className="rounded-full p-1 text-muted hover:bg-ink/[0.06] hover:text-ink" aria-label="Dismiss suggestions">
                    <X className="h-4 w-4" weight="bold" />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {suggestions.keywords.length === 0 && <span className="text-xs text-muted">No new keyword ideas. Add more detail to your offer in Settings.</span>}
                  {suggestions.keywords.map((k) => (
                    <button
                      key={k}
                      onClick={async () => {
                        if (await add([k], 'include')) setSuggestions((s) => s && { ...s, keywords: s.keywords.filter((x) => x !== k) });
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-panel px-2.5 py-1 text-xs font-semibold text-ink ring-1 ring-ink/15 hover:bg-lemon hover:ring-ink/30"
                    >
                      <Plus className="h-3 w-3" weight="bold" /> {k}
                    </button>
                  ))}
                  {suggestions.negativeKeywords.map((k) => (
                    <button
                      key={k}
                      onClick={async () => {
                        if (await add([k], 'exclude')) setSuggestions((s) => s && { ...s, negativeKeywords: s.negativeKeywords.filter((x) => x !== k) });
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-panel px-2.5 py-1 text-xs font-semibold text-muted ring-1 ring-ink/10 hover:bg-ink/[0.06] hover:text-ink"
                      title="Add as negative keyword"
                    >
                      <Plus className="h-3 w-3" weight="bold" /> ignore “{k}”
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Negative keywords" description="Skip any post that mentions one of these, like job boards or self-promotion." />
            <CardBody className="space-y-4">
              <KeywordList items={excludes} onRemove={remove} tone="exclude" />
              <AddKeyword onAdd={(t) => add(t, 'exclude')} placeholder="e.g. [for hire]" testId="add-negative" />
            </CardBody>
          </Card>

          <Card id="threshold" className="scroll-mt-6">
            <CardHeader title="Filters" description="Tune what reaches your inbox." />
            <CardBody className="space-y-6">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="min-score" className="text-[13px] font-bold">
                    Inbox threshold
                  </label>
                  <span className="rounded-full bg-lemon px-2 py-0.5 text-[13px] font-bold tabular-nums">{minScore}+</span>
                </div>
                <input
                  id="min-score"
                  type="range"
                  min={0}
                  max={90}
                  step={5}
                  value={minScore}
                  disabled={!canEdit}
                  onChange={(e) => setMinScore(Number(e.target.value))}
                  className="mt-3 w-full accent-[rgb(var(--ink))]"
                />
                <p className="mt-1 text-xs text-muted">Signals scoring below this stay out of the New tab. You can still reveal them from the inbox.</p>
              </div>
              <div>
                <label htmlFor="excluded" className="text-[13px] font-bold">
                  Excluded communities
                </label>
                <div className="mt-2">
                  <TagInput id="excluded" value={excluded} onChange={setExcluded} max={50} tone="danger" placeholder="r/forhire, r/slavelabour…" disabled={!canEdit} />
                </div>
                <p className="mt-1.5 text-xs text-muted">Subreddits or communities to ignore completely.</p>
              </div>
            </CardBody>
            {canEdit && (
              <CardFooter>
                <Button size="sm" onClick={saveFilters} loading={saving} disabled={!filtersDirty}>
                  Save filters
                </Button>
              </CardFooter>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Platforms" />
            <div className="space-y-1 px-3 pb-3 pt-2">
              {PLATFORMS.map((p) => {
                const locked = !limits.platforms.includes(p);
                const unavailable = !available[p];
                return (
                  <div key={p} className="flex items-center gap-3 rounded-2xl px-2.5 py-2.5 hover:bg-ink/[0.03]">
                    <PlatformIcon platform={p} size={28} className="rounded-full" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-bold">
                        {PLATFORM_META[p].label}
                        {PLATFORM_META[p].beta && <Badge tone="lilac">beta</Badge>}
                      </p>
                      {locked || unavailable ? (
                        <p className="text-xs text-muted">{unavailable ? 'Not connected yet' : 'Pro and Agency'}</p>
                      ) : (
                        PLATFORM_META[p].blurb && <p className="text-xs text-muted">{PLATFORM_META[p].blurb}</p>
                      )}
                    </div>
                    {locked && !unavailable ? (
                      <Link href="/app/billing" aria-label="Upgrade to unlock" className="rounded-full p-1.5 hover:bg-ink/[0.06]">
                        <Lock className="h-4 w-4 text-muted" weight="bold" />
                      </Link>
                    ) : (
                      <Switch label={PLATFORM_META[p].label} checked={platforms.includes(p)} disabled={!canEdit || unavailable || savingPlatforms} onCheckedChange={(v) => togglePlatform(p, v)} />
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <CardHeader title={automatic ? 'Schedule' : 'Scans'} />
            <CardBody className="space-y-3 text-[13px]">
              <Row label="Last scan" value={workspace.lastScanAt ? ago(workspace.lastScanAt) : 'Never'} />
              {automatic ? (
                <Row label="Next automatic scan" value={workspace.nextScanAt ? timeUntil(workspace.nextScanAt) : 'Soon'} />
              ) : (
                <Row label="Automatic scans" value={!automaticScans() ? 'Paused' : limits.canToggle ? <Link href={`/app/${workspace.id}/settings#section-scans`} className="font-semibold underline decoration-lemon decoration-2 underline-offset-2">Off · turn on</Link> : 'Off'} />
              )}
              <Row label={automatic ? 'Manual scans this month' : 'Scans this month'} value={`${manualScansUsed} / ${limits.manualScans}`} />
              <Row
                label="Searches this month"
                value={searchesUsed === null ? `${limits.searches.toLocaleString('en-US')} a month` : `${searchesUsed.toLocaleString('en-US')} / ${limits.searches.toLocaleString('en-US')}`}
              />
              <p className="text-xs text-muted" data-testid="search-allowance">
                One search is one page of results on a paid source: Reddit, X, LinkedIn, YouTube, hiring signals or company news. A keyword usually
                takes one or two on each ({includes.length} keywords here), YouTube up to three, and company news one a scan. Hacker News and Bluesky
                are free and unlimited.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Recent scans" />
            <ol className="divide-y divide-ink/[0.06] pb-2" data-testid="scan-runs">
              {runs.length === 0 && <li className="px-5 py-4 text-[13px] text-muted sm:px-6">No scans yet.</li>}
              {runs.map((r) => (
                <li key={r.id} className="px-5 py-3 sm:px-6">
                  <div className="flex items-center gap-2 text-[13px]">
                    <RunIcon status={r.status} />
                    <span className="font-bold capitalize">{r.trigger}</span>
                    <span className="ml-auto text-2xs text-muted">{ago(r.created_at)}</span>
                  </div>
                  <p className="mt-0.5 pl-6 text-2xs text-muted">
                    {r.status === 'queued' || r.status === 'running'
                      ? 'In progress…'
                      : `${r.fetched} fetched · ${r.matched} matched · ${r.inserted} new${r.skipped ? ` · ${r.skipped} quiet search${r.skipped === 1 ? '' : 'es'} skipped` : ''}`}
                  </p>
                  <FilteredSummary filtered={r.filtered} />
                  {r.errors.filter((e) => e.provider !== 'none').length > 0 && (
                    <details className="mt-1 pl-6 text-2xs font-semibold text-ink">
                      <summary className="cursor-pointer">{r.errors.length} issue{r.errors.length === 1 ? '' : 's'}</summary>
                      <ul className="mt-1 space-y-0.5 text-muted">
                        {r.errors.slice(0, 5).map((e, i) => (
                          <li key={i}>
                            {e.platform ? `${e.platform}: ` : ''}
                            {e.message}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** What the free checks removed before the AI saw anything. */
function FilteredSummary({ filtered }: { filtered: Run['filtered'] }) {
  const rows = Object.entries(filtered ?? {})
    .filter(([, n]) => (n ?? 0) > 0)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)) as [ScanFilterReason, number][];
  const total = rows.reduce((sum, [, n]) => sum + n, 0);
  if (!total) return null;
  return (
    <details className="mt-1 pl-6 text-2xs text-muted">
      <summary className="cursor-pointer font-semibold text-ink">{total} filtered out</summary>
      <ul className="mt-1 space-y-0.5">
        {rows.map(([reason, n]) => (
          <li key={reason}>
            {n} {SCAN_FILTER_LABEL[reason] ?? reason}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{label}</span>
      <span className="font-bold tabular-nums">{value}</span>
    </div>
  );
}

function RunIcon({ status }: { status: Run['status'] }) {
  if (status === 'queued') return <Clock className="h-4 w-4 text-muted" weight="bold" aria-label="Queued" />;
  if (status === 'running') return <Spinner className="h-4 w-4 text-ink" />;
  if (status === 'succeeded') return <CheckCircle className="h-4 w-4 text-success" weight="fill" aria-label="Succeeded" />;
  if (status === 'partial') return <Warning className="h-4 w-4 text-ink" weight="fill" aria-label="Partly succeeded" />;
  return <XCircle className="h-4 w-4 text-danger" weight="fill" aria-label="Failed" />;
}

/** The phrases, product names and communities each keyword is actually searched with. */
function HowWeSearch({ plan, keywords }: { plan: NonNullable<Parameters<typeof ListeningScreen>[0]['searchPlan']>; keywords: string[] }) {
  const topics = plan.topics.filter((t) => keywords.includes(t.keyword) && t.terms.length > 0);
  if (topics.length === 0 && plan.competitors.length === 0) return null;
  return (
    <details className="group rounded-2xl bg-canvas px-4 py-3 text-[13px] ring-1 ring-inset ring-ink/[0.05]" data-testid="search-plan">
      <summary className="cursor-pointer select-none font-bold text-ink marker:text-muted">How we search for these</summary>
      <p className="mt-1.5 text-xs text-muted">
        Each keyword is searched with the short phrases buyers actually write. A post that uses any of them counts. Rebuilt when you change your keywords or offer.
      </p>
      <dl className="mt-3 space-y-2">
        {topics.map((t) => (
          <div key={t.keyword}>
            <dt className="text-xs font-semibold text-muted">{t.keyword}</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {t.terms.map((term) => (
                <span key={term} className="rounded-full bg-panel px-2 py-0.5 text-2xs font-semibold ring-1 ring-ink/10">
                  {term}
                </span>
              ))}
            </dd>
          </div>
        ))}
        {plan.competitors.length > 0 && (
          <div>
            <dt className="text-xs font-semibold text-muted">Products people switch from</dt>
            <dd className="mt-1 text-xs text-ink">{plan.competitors.join(', ')}</dd>
          </div>
        )}
        {plan.subreddits.length > 0 && (
          <div>
            <dt className="text-xs font-semibold text-muted">Communities we also search</dt>
            <dd className="mt-1 text-xs text-ink">{plan.subreddits.map((r) => `r/${r.replace(/^r\//i, '')}`).join(', ')}</dd>
          </div>
        )}
      </dl>
    </details>
  );
}

function KeywordList({ items, onRemove, tone, quiet }: { items: Keyword[]; onRemove: (id: string) => void; tone: 'include' | 'exclude'; quiet?: Map<string, number> }) {
  if (!items.length) return <p className="text-[13px] text-muted">None yet.</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((k) => (
        <li
          key={k.id}
          className={cn(
            'inline-flex items-center gap-1 rounded-full py-1 pl-3 pr-1 text-[13px] font-semibold',
            tone === 'include' ? 'bg-lemon text-ink' : 'bg-ink/[0.06] text-muted line-through decoration-ink/30',
          )}
        >
          {quiet?.has(k.term) && (
            <span title={`No useful posts in the last ${quiet.get(k.term)} searches`} className="inline-flex">
              <Clock className="h-3.5 w-3.5 opacity-70" weight="bold" aria-label={`Quiet: no useful posts in the last ${quiet.get(k.term)} searches`} />
            </span>
          )}
          {k.term}
          <button onClick={() => onRemove(k.id)} className="rounded-full p-1 opacity-60 hover:bg-ink/10 hover:opacity-100" aria-label={`Remove ${k.term}`}>
            <X className="h-3 w-3" weight="bold" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function AddKeyword({ onAdd, disabled, placeholder, testId }: { onAdd: (terms: string[]) => Promise<boolean>; disabled?: boolean; placeholder: string; testId: string }) {
  const [value, setValue] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const terms = value.split(',').map((t) => t.trim()).filter(Boolean);
    if (!terms.length) return;
    setPending(true);
    if (await onAdd(terms)) setValue('');
    setPending(false);
  }
  return (
    <form onSubmit={submit} className="flex gap-2">
      <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} disabled={disabled} maxLength={100} aria-label={placeholder} data-testid={testId} />
      <Button type="submit" variant="secondary" loading={pending} disabled={disabled || !value.trim()}>
        Add
      </Button>
    </form>
  );
}
