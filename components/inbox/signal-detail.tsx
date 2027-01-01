'use client';
import { useEffect, useRef, useState } from 'react';
import { Archive, ArrowLeft, ArrowSquareOut, ArrowUp, ArrowUUpLeft, BookmarkSimple, ChatCircle, Check, ClockCounterClockwise, Copy, Heart, MagicWand, Repeat, X } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { PlatformIcon } from '@/components/platform-icon';
import { IntentChip, ScoreRing } from '@/components/score';
import { HighlightText } from './highlight-text';
import { DetailChips } from './signal-row';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/menu';
import { Kbd, Segmented, Skeleton } from '@/components/ui/misc';
import { Tooltip } from '@/components/ui/tooltip';
import { generateDraft, saveSignalNotes } from '@/lib/actions/signals';
import { TONES, TONE_LABELS, type Tone } from '@/lib/ai/constants';
import { PLATFORM_META } from '@/lib/platforms';
import { createClient } from '@/lib/supabase/client';
import { cn, timeAgo } from '@/lib/utils';
import type { Draft, InboxSignal, SignalStatus } from './types';

const STATUS_LABEL: Record<SignalStatus, string> = {
  new: 'New',
  saved: 'Saved',
  replied: 'Replied',
  conversation: 'In conversation',
  won: 'Won',
  lost: 'Lost',
  archived: 'Archived',
};

export function SignalDetail({
  signal,
  defaultTone,
  onStatus,
  onBack,
  draftRequest,
  sheet = false,
}: {
  signal: InboxSignal;
  defaultTone: Tone;
  onStatus: (id: string, status: SignalStatus) => void;
  onBack: () => void;
  /** Incremented by the "d" shortcut to trigger a draft. */
  draftRequest: number;
  /** Rendered in the board layout's side sheet. */
  sheet?: boolean;
}) {
  const s = signal;
  const meta = PLATFORM_META[s.platform];
  const [tone, setTone] = useState<Tone>(defaultTone);
  const [instructions, setInstructions] = useState('');
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState<Draft[] | null>(null);
  const [generating, setGenerating] = useState(false);
  const [variant, setVariant] = useState(0);
  const [copied, setCopied] = useState(false);
  const [notes, setNotes] = useState(s.notes ?? '');
  const notesSaved = useRef(s.notes ?? '');
  const lastDraftReq = useRef(draftRequest);

  useEffect(() => {
    // The parent keys this component by signal id, so state starts fresh for each signal.
    let cancelled = false;
    createClient()
      .from('drafts')
      .select('id, content, tone, instructions, created_at')
      .eq('signal_id', s.id)
      .order('created_at', { ascending: false })
      .limit(10)
      .then(({ data }) => {
        if (cancelled) return;
        setHistory(data ?? []);
        if (data?.[0]) setDraft(data[0].content);
      });
    return () => {
      cancelled = true;
    };
  }, [s.id]);

  async function generate() {
    if (generating) return;
    setGenerating(true);
    const rewriting = draft.trim().length > 0;
    const res = await generateDraft({ signalId: s.id, tone, instructions: instructions.trim() || undefined, previousDraft: rewriting ? draft : null, variant: rewriting ? variant + 1 : 0 });
    setGenerating(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setVariant((v) => v + 1);
    setDraft(res.data.content);
    setHistory((h) => [res.data as Draft, ...(h ?? [])].slice(0, 10));
  }

  useEffect(() => {
    if (draftRequest !== lastDraftReq.current) {
      lastDraftReq.current = draftRequest;
      void generate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftRequest]);

  async function copy(open: boolean) {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      toast.success(open ? 'Copied. Paste it in the thread.' : 'Copied to clipboard');
    } catch {
      toast.error('Could not access the clipboard. Select the text and copy it manually.');
    }
    if (open && s.url) window.open(s.url, '_blank', 'noopener,noreferrer');
  }

  async function persistNotes() {
    if (notes === notesSaved.current) return;
    const res = await saveSignalNotes(s.id, notes);
    if (res.ok) notesSaved.current = notes;
    else toast.error(res.error);
  }

  const over = draft.length > meta.replyLimit;
  const engagement = [
    s.engagement.score !== undefined && { icon: ArrowUp, value: s.engagement.score, label: 'points' },
    s.engagement.likes !== undefined && { icon: Heart, value: s.engagement.likes, label: 'likes' },
    s.engagement.replies !== undefined && { icon: ChatCircle, value: s.engagement.replies, label: 'replies' },
    s.engagement.reposts !== undefined && { icon: Repeat, value: s.engagement.reposts, label: 'reposts' },
  ].filter(Boolean) as { icon: typeof Heart; value: number; label: string }[];

  return (
    <div className="flex h-full flex-col" data-testid="signal-detail">
      <div className="flex items-center gap-1 border-b border-ink/[0.07] px-3 py-2.5 sm:px-4">
        {sheet ? (
          <Button variant="ghost" size="icon" onClick={onBack} aria-label="Close">
            <X className="h-4 w-4" weight="bold" />
          </Button>
        ) : (
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={onBack} aria-label="Back to list">
            <ArrowLeft className="h-4 w-4" weight="bold" />
          </Button>
        )}
        <Tooltip content={<span>Save <Kbd>S</Kbd></span>}>
          <Button variant={s.status === 'saved' ? 'secondary' : 'ghost'} size="sm" onClick={() => onStatus(s.id, s.status === 'saved' ? 'new' : 'saved')}>
            <BookmarkSimple className="h-4 w-4" weight={s.status === 'saved' ? 'fill' : 'bold'} />
            <span className="hidden sm:inline">{s.status === 'saved' ? 'Saved' : 'Save'}</span>
          </Button>
        </Tooltip>
        <Tooltip content={<span>Archive <Kbd>E</Kbd></span>}>
          <Button variant="ghost" size="sm" onClick={() => onStatus(s.id, s.status === 'archived' ? 'new' : 'archived')}>
            {s.status === 'archived' ? <ArrowUUpLeft className="h-4 w-4" weight="bold" /> : <Archive className="h-4 w-4" weight="bold" />}
            <span className="hidden sm:inline">{s.status === 'archived' ? 'Restore' : 'Archive'}</span>
          </Button>
        </Tooltip>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="sm" data-testid="status-menu">
              <span className="h-2 w-2 rounded-full bg-ink" />
              {STATUS_LABEL[s.status]}
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>Move to</MenuLabel>
            {(['new', 'saved', 'replied', 'conversation', 'won', 'lost', 'archived'] as SignalStatus[]).map((st) => (
              <MenuItem key={st} onSelect={() => onStatus(s.id, st)}>
                {STATUS_LABEL[st]}
                {st === s.status && <Check className="ml-auto" weight="bold" />}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        <div className="flex-1" />
        {s.url && (
          <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-muted hover:bg-ink/[0.06] hover:text-ink">
            Open <ArrowSquareOut className="h-4 w-4" weight="bold" />
          </a>
        )}
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <article className="px-5 py-6 sm:px-8">
          <div className="flex items-center gap-2.5 text-[13px]">
            <PlatformIcon platform={s.platform} size={28} className="rounded-full" />
            <span className="font-bold text-ink">{s.community ?? meta.label}</span>
            <span className="text-faint" aria-hidden>·</span>
            {s.author_url ? (
              <a href={s.author_url} target="_blank" rel="noopener noreferrer" className="truncate text-muted hover:text-ink hover:underline">
                {s.author_name ?? s.author_handle}
              </a>
            ) : (
              <span className="truncate text-muted">{s.author_name ?? s.author_handle ?? 'unknown'}</span>
            )}
            <span className="text-faint" aria-hidden>·</span>
            <time className="shrink-0 text-muted" dateTime={s.posted_at ?? s.created_at} title={new Date(s.posted_at ?? s.created_at).toLocaleString()}>
              {timeAgo(s.posted_at ?? s.created_at)}
            </time>
          </div>
          {s.title && (
            <h2 className="mt-4 font-display text-[24px] font-extrabold leading-[1.1] tracking-[-0.018em] text-balance">
              <HighlightText text={s.title} terms={s.matched_keywords} intent={s.intent} />
            </h2>
          )}
          <p className={cn('whitespace-pre-line text-[15px] leading-[1.65] text-ink/90', s.title ? 'mt-3' : 'mt-4')}>
            <HighlightText text={s.content} terms={s.matched_keywords} intent={s.intent} max={6} />
          </p>
          {engagement.length > 0 && (
            <div className="mt-4 flex gap-4 text-xs font-semibold text-muted">
              {engagement.map((e) => (
                <span key={e.label} className="inline-flex items-center gap-1" title={e.label}>
                  <e.icon className="h-3.5 w-3.5" weight="bold" /> {e.value}
                </span>
              ))}
            </div>
          )}

          <div className="mt-6 flex gap-4 rounded-[20px] bg-canvas p-4 ring-1 ring-inset ring-ink/[0.05]">
            <ScoreRing score={s.score} size={64} />
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-ink">Why it scored this way</p>
              <div className="mt-1.5">{s.intent ? <IntentChip intent={s.intent} /> : <span className="text-[13px] font-semibold">Not scored yet</span>}</div>
              <p className="mt-2 text-[14px] leading-relaxed text-ink/85">
                {s.score_reason ?? (s.score === null ? 'The AI couldn’t score this post yet. It is tried again on the next scan.' : 'No reasoning available.')}
              </p>
              <DetailChips details={s.details} className="mt-2.5" />
              {s.also_in?.length > 0 && (
                <p className="mt-2.5 text-2xs font-semibold text-muted">
                  Also posted in {s.also_in.join(', ')}
                </p>
              )}
              {s.matched_keywords.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1">
                  <span className="text-2xs font-semibold text-muted">Matched</span>
                  {s.matched_keywords.map((k) => (
                    <span key={k} className="rounded-full bg-panel px-2 py-0.5 text-2xs font-semibold text-ink ring-1 ring-ink/10">
                      {k}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </article>

        <section className="mx-3 mb-3 rounded-[22px] bg-subtle/70 px-4 py-5 sm:mx-5 sm:px-5" aria-label="Reply composer">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-extrabold tracking-[-0.015em]">{meta.outreach ? 'Your message' : 'Your reply'}</h3>
            <Segmented size="xs" value={tone} onChange={setTone} options={TONES.map((t) => ({ value: t, label: TONE_LABELS[t].label }))} />
          </div>
          <Input
            className="mt-3 h-10 text-[13px]"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            maxLength={300}
            placeholder="Optional: steer it, e.g. “mention my free 15-min audit”"
            aria-label="Instructions for the AI"
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), generate())}
          />
          {history === null ? (
            <Skeleton className="mt-3 h-28 w-full rounded-xl" />
          ) : draft || generating ? (
            <div className="relative mt-3">
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={Math.min(12, Math.max(5, Math.ceil(draft.length / 70)))}
                aria-label="Draft reply"
                data-testid="draft-text"
                className={cn('text-[14px]', generating && 'opacity-50')}
              />
              <span className={cn('absolute bottom-2.5 right-3 rounded-full px-1.5 text-2xs font-semibold tabular-nums', over ? 'bg-danger-soft text-danger' : 'text-faint')}>
                {draft.length}/{meta.replyLimit}
              </span>
            </div>
          ) : (
            <button
              onClick={generate}
              className="group mt-3 flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed border-ink/15 bg-panel px-4 py-7 text-center transition-colors hover:border-ink hover:bg-lemon-soft"
            >
              <MagicWand className="h-6 w-6" weight="duotone" />
              <span className="text-sm font-bold">{meta.outreach ? 'Draft a message to the company' : 'Draft a reply'}</span>
              <span className="text-xs text-muted">
                Written for {meta.label}, in your offer&apos;s voice. Press <Kbd>D</Kbd>
              </span>
            </button>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button onClick={generate} loading={generating} variant={draft ? 'secondary' : 'lemon'} size="sm" data-testid="generate-draft">
              {!generating && <MagicWand className="h-4 w-4" weight="bold" />} {draft ? 'Rewrite' : 'Generate'}
            </Button>
            {draft && (
              <>
                <Button size="sm" onClick={() => copy(true)} disabled={!s.url}>
                  <Copy className="h-4 w-4" weight="bold" /> {meta.outreach ? <>Copy &amp; open {s.platform === 'jobs' ? 'listing' : 'article'}</> : <>Copy &amp; open thread</>}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => copy(false)}>
                  Copy
                </Button>
              </>
            )}
            {history && history.length > 1 && (
              <Menu>
                <MenuTrigger asChild>
                  <Button size="sm" variant="ghost" className="ml-auto">
                    <ClockCounterClockwise className="h-4 w-4" weight="bold" /> {history.length}
                  </Button>
                </MenuTrigger>
                <MenuContent align="end" className="w-80">
                  <MenuLabel>Previous drafts</MenuLabel>
                  {history.map((h) => (
                    <MenuItem key={h.id} onSelect={() => setDraft(h.content)} className="flex-col items-start gap-0.5">
                      <span className="line-clamp-2 text-[13px]">{h.content}</span>
                      <span className="text-2xs text-faint">
                        {h.tone ?? 'default'} · {timeAgo(h.created_at)}
                      </span>
                    </MenuItem>
                  ))}
                </MenuContent>
              </Menu>
            )}
          </div>
          {copied && !['replied', 'conversation', 'won', 'lost'].includes(s.status) && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-lemon px-4 py-3 animate-slide-up">
              <span className="text-[13px] font-semibold text-ink">{meta.outreach ? 'Sent it?' : 'Posted it?'} Track it in your pipeline.</span>
              <Button size="xs" onClick={() => onStatus(s.id, 'replied')}>
                <Check className="h-3.5 w-3.5" weight="bold" /> Mark replied
              </Button>
            </div>
          )}
          <p className="mt-3 text-xs text-muted">{meta.replyGuidance.split('.')[0]}. {meta.outreach ? 'You send it yourself, always.' : 'You post it yourself, always.'}</p>
        </section>

        <section className="px-5 pb-8 pt-3 sm:px-8">
          <label htmlFor="notes" className="text-[13px] font-bold">
            Notes
          </label>
          <Textarea id="notes" rows={3} className="mt-2 text-[13px]" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={persistNotes} placeholder="Private to your workspace. Saved when you click away." maxLength={5000} />
        </section>
      </div>
    </div>
  );
}
