'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, Lock, Plus, RefreshCw, Sparkles, X, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/app/page-header';
import { useScan } from '@/components/inbox/use-scan';
import { PlatformIcon } from '@/components/platform-icon';
import { TagInput } from '@/components/tag-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { addKeywords, removeKeyword, suggestMoreKeywords, updateWorkspace } from '@/lib/actions/workspace';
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
  errors: { platform?: string; provider?: string; query?: string; message: string }[];
  created_at: string;
}

export function ListeningScreen({
  workspace,
  canEdit,
  keywords,
  runs,
  limits,
  manualScansUsed,
  available,
}: {
  workspace: { id: string; platforms: Platform[]; minScore: number; excludedCommunities: string[]; lastScanAt: string | null; nextScanAt: string | null };
  canEdit: boolean;
  keywords: Keyword[];
  runs: Run[];
  limits: { keywords: number; platforms: Platform[]; interval: string; manualScans: number; planName: string };
  manualScansUsed: number;
  available: Record<Platform, boolean>;
}) {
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
        description={`Automatic scans run ${limits.interval} on your ${limits.planName} plan.`}
        actions={
          <Button variant="secondary" size="sm" onClick={scan} loading={scanning} disabled={!includes.length} data-testid="scan-now">
            {!scanning && <RefreshCw className="h-3.5 w-3.5" />} Scan now
          </Button>
        }
      />
      <div className="mx-auto grid max-w-5xl gap-5 px-5 py-6 sm:px-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Keywords"
              description="Posts that mention any of these are scored. Short phrases people actually type work best."
              action={
                <Badge tone={includes.length >= limits.keywords ? 'warm' : 'neutral'}>
                  {includes.length}/{limits.keywords}
                </Badge>
              }
            />
            <CardBody className="space-y-4">
              <KeywordList items={includes} onRemove={remove} tone="accent" />
              <AddKeyword onAdd={(t) => add(t, 'include')} disabled={includes.length >= limits.keywords} placeholder="e.g. need a landing page designer" testId="add-keyword" />
              {includes.length >= limits.keywords && (
                <p className="text-xs text-muted">
                  You&apos;re at your plan&apos;s keyword limit. <Link href="/app/billing" className="font-medium text-accent hover:underline">Upgrade</Link> to track more.
                </p>
              )}
            </CardBody>
            <CardFooter className="justify-between">
              <span className="text-xs text-muted">Not sure what to track? Let the AI suggest phrases from your offer.</span>
              <Button
                size="sm"
                variant="secondary"
                loading={suggesting}
                onClick={() =>
                  startSuggest(async () => {
                    const res = await suggestMoreKeywords(workspace.id);
                    if (!res.ok) toast.error(res.error);
                    else setSuggestions(res.data);
                  })
                }
              >
                <Sparkles className="h-3.5 w-3.5 text-accent" /> Suggest
              </Button>
            </CardFooter>
            {suggestions && (
              <div className="border-t border-line bg-accent-soft/30 px-5 py-4 animate-fade-in">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-medium">Suggestions</p>
                  <button onClick={() => setSuggestions(null)} className="text-faint hover:text-ink" aria-label="Dismiss suggestions">
                    <X className="h-4 w-4" />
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
                      className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-panel px-2 py-1 text-xs font-medium text-accent hover:bg-accent hover:text-white"
                    >
                      <Plus className="h-3 w-3" /> {k}
                    </button>
                  ))}
                  {suggestions.negativeKeywords.map((k) => (
                    <button
                      key={k}
                      onClick={async () => {
                        if (await add([k], 'exclude')) setSuggestions((s) => s && { ...s, negativeKeywords: s.negativeKeywords.filter((x) => x !== k) });
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-danger/30 bg-panel px-2 py-1 text-xs font-medium text-danger hover:bg-danger hover:text-white"
                      title="Add as negative keyword"
                    >
                      <Plus className="h-3 w-3" /> ignore “{k}”
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Negative keywords" description="Skip any post that mentions one of these, like job boards or self-promotion." />
            <CardBody className="space-y-4">
              <KeywordList items={excludes} onRemove={remove} tone="danger" />
              <AddKeyword onAdd={(t) => add(t, 'exclude')} placeholder="e.g. [for hire]" testId="add-negative" />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Filters" description="Tune what reaches your inbox." />
            <CardBody className="space-y-6">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="min-score" className="text-[13px] font-medium">
                    Inbox threshold
                  </label>
                  <span className="text-[13px] font-semibold tabular-nums">{minScore}+</span>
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
                <label htmlFor="excluded" className="text-[13px] font-medium">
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

        <div className="space-y-5">
          <Card>
            <CardHeader title="Platforms" />
            <div className="divide-y divide-line">
              {PLATFORMS.map((p) => {
                const locked = !limits.platforms.includes(p);
                const unavailable = !available[p];
                return (
                  <div key={p} className="flex items-center gap-3 px-5 py-3">
                    <PlatformIcon platform={p} size={20} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-[13px] font-medium">
                        {PLATFORM_META[p].label}
                        {PLATFORM_META[p].beta && <Badge tone="outline">Beta</Badge>}
                      </p>
                      {(locked || unavailable) && <p className="text-2xs text-muted">{locked ? 'Pro and Agency' : 'Not connected on this server'}</p>}
                    </div>
                    {locked ? (
                      <Link href="/app/billing" aria-label="Upgrade to unlock">
                        <Lock className="h-4 w-4 text-faint" />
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
            <CardHeader title="Schedule" />
            <CardBody className="space-y-3 text-[13px]">
              <Row label="Last scan" value={workspace.lastScanAt ? ago(workspace.lastScanAt) : 'Never'} />
              <Row label="Next automatic scan" value={workspace.nextScanAt ? timeUntil(workspace.nextScanAt) : 'Soon'} />
              <Row label="Manual scans this month" value={`${manualScansUsed} / ${limits.manualScans}`} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Recent scans" />
            <ol className="divide-y divide-line" data-testid="scan-runs">
              {runs.length === 0 && <li className="px-5 py-4 text-[13px] text-muted">No scans yet.</li>}
              {runs.map((r) => (
                <li key={r.id} className="px-5 py-3">
                  <div className="flex items-center gap-2 text-[13px]">
                    <RunIcon status={r.status} />
                    <span className="font-medium capitalize">{r.trigger}</span>
                    <span className="ml-auto text-2xs text-muted">{ago(r.created_at)}</span>
                  </div>
                  <p className="mt-0.5 pl-6 text-2xs text-muted">
                    {r.status === 'queued' || r.status === 'running' ? 'In progress…' : `${r.fetched} fetched · ${r.matched} matched · ${r.inserted} new`}
                  </p>
                  {r.errors.filter((e) => e.provider !== 'none').length > 0 && (
                    <details className="mt-1 pl-6 text-2xs text-warm">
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

function RunIcon({ status }: { status: Run['status'] }) {
  if (status === 'queued') return <Clock className="h-4 w-4 text-faint" />;
  if (status === 'running') return <Loader2 className="h-4 w-4 animate-spin text-accent" />;
  if (status === 'succeeded') return <CheckCircle2 className="h-4 w-4 text-hot" />;
  if (status === 'partial') return <AlertTriangle className="h-4 w-4 text-warm" />;
  return <XCircle className="h-4 w-4 text-danger" />;
}

function KeywordList({ items, onRemove, tone }: { items: Keyword[]; onRemove: (id: string) => void; tone: 'accent' | 'danger' }) {
  if (!items.length) return <p className="text-[13px] text-faint">None yet.</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((k) => (
        <li
          key={k.id}
          className={cn(
            'inline-flex items-center gap-1 rounded-md py-1 pl-2 pr-1 text-[13px] font-medium',
            tone === 'accent' ? 'bg-accent-soft text-accent' : 'bg-danger-soft text-danger',
          )}
        >
          {k.term}
          <button onClick={() => onRemove(k.id)} className="rounded p-0.5 opacity-60 hover:bg-black/5 hover:opacity-100" aria-label={`Remove ${k.term}`}>
            <X className="h-3 w-3" />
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
