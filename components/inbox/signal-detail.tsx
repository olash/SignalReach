'use client';
import { useEffect, useRef, useState } from 'react';
import { Archive, ArrowLeft, Bookmark, BookmarkCheck, Check, Copy, ExternalLink, History, MessageCircle, RotateCcw, Sparkles, ThumbsUp, Repeat2, ArrowUp } from 'lucide-react';
import { toast } from 'sonner';
import { PlatformIcon } from '@/components/platform-icon';
import { INTENT_LABEL, ScoreRing } from '@/components/score';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/menu';
import { Kbd, Segmented, Skeleton } from '@/components/ui/misc';
import { Tooltip } from '@/components/ui/tooltip';
import { generateDraft, saveSignalNotes } from '@/lib/actions/signals';
import { TONES, TONE_LABELS, type Tone } from '@/lib/ai/types';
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
}: {
  signal: InboxSignal;
  defaultTone: Tone;
  onStatus: (id: string, status: SignalStatus) => void;
  onBack: () => void;
  /** Incremented by the "d" shortcut to trigger a draft. */
  draftRequest: number;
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
    s.engagement.likes !== undefined && { icon: ThumbsUp, value: s.engagement.likes, label: 'likes' },
    s.engagement.replies !== undefined && { icon: MessageCircle, value: s.engagement.replies, label: 'replies' },
    s.engagement.reposts !== undefined && { icon: Repeat2, value: s.engagement.reposts, label: 'reposts' },
  ].filter(Boolean) as { icon: typeof ThumbsUp; value: number; label: string }[];

  return (
    <div className="flex h-full flex-col" data-testid="signal-detail">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 sm:px-5">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onBack} aria-label="Back to list">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <Tooltip content={<span>Save <Kbd>S</Kbd></span>}>
          <Button variant={s.status === 'saved' ? 'secondary' : 'ghost'} size="sm" onClick={() => onStatus(s.id, s.status === 'saved' ? 'new' : 'saved')}>
            {s.status === 'saved' ? <BookmarkCheck className="h-4 w-4 text-accent" /> : <Bookmark className="h-4 w-4" />}
            <span className="hidden sm:inline">{s.status === 'saved' ? 'Saved' : 'Save'}</span>
          </Button>
        </Tooltip>
        <Tooltip content={<span>Archive <Kbd>E</Kbd></span>}>
          <Button variant="ghost" size="sm" onClick={() => onStatus(s.id, s.status === 'archived' ? 'new' : 'archived')}>
            {s.status === 'archived' ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
            <span className="hidden sm:inline">{s.status === 'archived' ? 'Restore' : 'Archive'}</span>
          </Button>
        </Tooltip>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="sm" data-testid="status-menu">
              <span className="h-2 w-2 rounded-full bg-accent" />
              {STATUS_LABEL[s.status]}
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>Move to</MenuLabel>
            {(['new', 'saved', 'replied', 'conversation', 'won', 'lost', 'archived'] as SignalStatus[]).map((st) => (
              <MenuItem key={st} onSelect={() => onStatus(s.id, st)}>
                {STATUS_LABEL[st]}
                {st === s.status && <Check className="ml-auto h-3.5 w-3.5" />}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        <div className="flex-1" />
        {s.url && (
          <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-muted hover:bg-subtle hover:text-ink">
            Open <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <article className="px-4 py-5 sm:px-6">
          <div className="flex items-center gap-2.5 text-[13px]">
            <PlatformIcon platform={s.platform} size={20} />
            <span className="font-medium text-ink">{s.community ?? meta.label}</span>
            <span className="text-faint">·</span>
            {s.author_url ? (
              <a href={s.author_url} target="_blank" rel="noopener noreferrer" className="truncate text-muted hover:text-ink hover:underline">
                {s.author_name ?? s.author_handle}
              </a>
            ) : (
              <span className="truncate text-muted">{s.author_name ?? s.author_handle ?? 'unknown'}</span>
            )}
            <span className="text-faint">·</span>
            <time className="shrink-0 text-muted" dateTime={s.posted_at ?? s.created_at} title={new Date(s.posted_at ?? s.created_at).toLocaleString()}>
              {timeAgo(s.posted_at ?? s.created_at)}
            </time>
          </div>
          {s.title && <h2 className="mt-3 text-balance text-lg font-semibold leading-snug tracking-tight">{s.title}</h2>}
          <p className={cn('whitespace-pre-line text-[14px] leading-relaxed text-ink/90', s.title ? 'mt-2' : 'mt-3')}>{s.content}</p>
          {engagement.length > 0 && (
            <div className="mt-3 flex gap-4 text-2xs text-muted">
              {engagement.map((e) => (
                <span key={e.label} className="inline-flex items-center gap-1" title={e.label}>
                  <e.icon className="h-3 w-3" /> {e.value}
                </span>
              ))}
            </div>
          )}

          <div className="mt-5 flex gap-4 rounded-xl border border-line bg-subtle/50 p-4">
            <ScoreRing score={s.score} size={48} />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold">{s.intent ? INTENT_LABEL[s.intent] : 'Not scored'}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{s.score_reason ?? 'No reasoning available.'}</p>
              {s.matched_keywords.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {s.matched_keywords.map((k) => (
                    <span key={k} className="rounded-md bg-panel px-1.5 py-0.5 text-2xs font-medium text-muted ring-1 ring-line">
                      {k}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </article>

        <section className="border-t border-line px-4 py-5 sm:px-6" aria-label="Reply composer">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[13px] font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-accent" /> Reply
            </h3>
            <Segmented size="xs" value={tone} onChange={setTone} options={TONES.map((t) => ({ value: t, label: TONE_LABELS[t].label }))} />
          </div>
          <Input
            className="mt-3 h-8 text-[13px]"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            maxLength={300}
            placeholder="Optional: steer it, e.g. “mention my free 15-min audit”"
            aria-label="Instructions for the AI"
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), generate())}
          />
          {history === null ? (
            <Skeleton className="mt-3 h-28 w-full" />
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
              <span className={cn('absolute bottom-2 right-3 text-2xs tabular-nums', over ? 'font-semibold text-danger' : 'text-faint')}>
                {draft.length}/{meta.replyLimit}
              </span>
            </div>
          ) : (
            <button
              onClick={generate}
              className="mt-3 flex w-full flex-col items-center gap-1 rounded-xl border border-dashed border-line-strong px-4 py-7 text-center hover:border-accent hover:bg-accent-soft/40"
            >
              <Sparkles className="h-5 w-5 text-accent" />
              <span className="text-[13px] font-medium">Draft a reply</span>
              <span className="text-2xs text-muted">
                Written for {meta.label}, in your offer&apos;s voice. Press <Kbd>D</Kbd>
              </span>
            </button>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button onClick={generate} loading={generating} variant={draft ? 'secondary' : 'accent'} size="sm" data-testid="generate-draft">
              <Sparkles className="h-3.5 w-3.5" /> {draft ? 'Rewrite' : 'Generate'}
            </Button>
            {draft && (
              <>
                <Button size="sm" onClick={() => copy(true)} disabled={!s.url}>
                  <Copy className="h-3.5 w-3.5" /> Copy &amp; open thread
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
                    <History className="h-3.5 w-3.5" /> {history.length}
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
            <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-hot/25 bg-hot-soft/60 px-3 py-2.5 animate-slide-up">
              <span className="text-[13px] text-ink">Posted it? Track it in your pipeline.</span>
              <Button size="xs" onClick={() => onStatus(s.id, 'replied')}>
                <Check className="h-3.5 w-3.5" /> Mark replied
              </Button>
            </div>
          )}
          <p className="mt-3 text-2xs text-faint">{meta.replyGuidance.split('.')[0]}. Always review before posting.</p>
        </section>

        <section className="border-t border-line px-4 py-5 sm:px-6">
          <label htmlFor="notes" className="text-[13px] font-semibold">
            Notes
          </label>
          <Textarea id="notes" rows={3} className="mt-2 text-[13px]" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={persistNotes} placeholder="Private to your workspace. Saved when you click away." maxLength={5000} />
        </section>
      </div>
    </div>
  );
}
