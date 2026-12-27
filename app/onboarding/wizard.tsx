'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ArrowLeft, ArrowRight, Briefcase, Buildings, CheckCircle, Globe, Lock, MagicWand, RocketLaunch } from '@phosphor-icons/react/ssr';
import { toast } from 'sonner';
import { Hl, MarkerNote } from '@/components/brand/scribbles';
import { Logo } from '@/components/logo';
import { PlatformIcon } from '@/components/platform-icon';
import { TagInput } from '@/components/tag-input';
import { Button, buttonClass } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Spinner } from '@/components/ui/misc';
import { analyzeWebsite, createWorkspace, suggestKeywordsFor } from '@/lib/actions/workspace';
import { PLATFORMS, PLATFORM_META, type Platform } from '@/lib/platforms';
import { cn } from '@/lib/utils';

type Persona = 'freelancer' | 'agency' | 'saas';

const PERSONAS: { id: Persona; icon: typeof Briefcase; bg: string; title: string; body: string; namePlaceholder: string; nameLabel: string }[] = [
  { id: 'freelancer', icon: Briefcase, bg: 'bg-peach', title: 'Freelancer or consultant', body: 'Find people hiring for your skills.', nameLabel: 'Workspace name', namePlaceholder: 'Ada Design Studio' },
  { id: 'agency', icon: Buildings, bg: 'bg-sky', title: 'Agency', body: 'Find leads for your agency or a client.', nameLabel: 'Agency or client name', namePlaceholder: 'Northwind (client)' },
  { id: 'saas', icon: RocketLaunch, bg: 'bg-mint', title: 'SaaS or product', body: 'Find people who need your product.', nameLabel: 'Product name', namePlaceholder: 'Acme Analytics' },
];

const STEPS = ['About you', 'Your offer', 'Keywords', 'Platforms'] as const;

export function OnboardingWizard({
  firstName,
  limits,
  available,
  upgradePlan,
  hasWorkspaces,
  atLimit,
}: {
  firstName: string | null;
  limits: { keywords: number; platforms: Platform[]; planName: string };
  available: Record<Platform, boolean>;
  upgradePlan: 'pro' | 'agency' | null;
  hasWorkspaces: boolean;
  atLimit: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [persona, setPersona] = useState<Persona | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [analyzed, setAnalyzed] = useState(false);
  const [productName, setProductName] = useState('');
  const [offerSummary, setOfferSummary] = useState('');
  const [idealCustomer, setIdealCustomer] = useState('');
  const [painPoints, setPainPoints] = useState<string[]>([]);
  const [competitors, setCompetitors] = useState<string[]>([]);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [negatives, setNegatives] = useState<string[]>([]);
  const [platforms, setPlatforms] = useState<Platform[]>(() => PLATFORMS.filter((p) => available[p] && limits.platforms.includes(p)));
  const [analyzing, startAnalyze] = useTransition();
  const [suggesting, startSuggest] = useTransition();
  const [creating, setCreating] = useState(false);

  const personaMeta = PERSONAS.find((p) => p.id === persona);

  function runAnalyze() {
    if (!persona || !url.trim()) return;
    startAnalyze(async () => {
      const res = await analyzeWebsite({ url: url.trim(), persona });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const d = res.data;
      setUrl(d.url);
      if (d.productName) setProductName(d.productName);
      setOfferSummary(d.offerSummary);
      setIdealCustomer(d.idealCustomer);
      setPainPoints(d.painPoints);
      setCompetitors(d.competitors);
      if (d.suggestedKeywords.length) setKeywords(d.suggestedKeywords.slice(0, limits.keywords));
      if (d.negativeKeywords.length) setNegatives(d.negativeKeywords);
      setAnalyzed(true);
      toast.success('Offer profile drafted. Check it over.');
    });
  }

  function runSuggest() {
    if (!persona) return;
    startSuggest(async () => {
      const res = await suggestKeywordsFor({ persona, productName, offerSummary, idealCustomer, competitors, existing: [...keywords, ...negatives] });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const lower = new Set(keywords.map((k) => k.toLowerCase()));
      const add = res.data.keywords.filter((k) => !lower.has(k.toLowerCase()));
      setKeywords([...keywords, ...add].slice(0, limits.keywords));
      const nLower = new Set(negatives.map((k) => k.toLowerCase()));
      setNegatives([...negatives, ...res.data.negativeKeywords.filter((k) => !nLower.has(k.toLowerCase()))].slice(0, 30));
      if (!add.length) toast('No new suggestions. Try adding more detail to your offer.');
    });
  }

  function goToKeywords() {
    setStep(2);
    if (keywords.length === 0) runSuggest();
  }

  async function finish() {
    if (!persona) return;
    setCreating(true);
    const res = await createWorkspace({
      name: name.trim(),
      persona,
      websiteUrl: url.trim() || null,
      productName: productName.trim() || (persona === 'saas' ? name.trim() : null),
      offerSummary: offerSummary.trim() || null,
      idealCustomer: idealCustomer.trim() || null,
      painPoints,
      competitors,
      keywords,
      negativeKeywords: negatives,
      platforms,
    });
    if (!res.ok) {
      toast.error(res.error);
      setCreating(false);
      return;
    }
    router.replace(upgradePlan ? `/app/billing?plan=${upgradePlan}` : `/app/${res.data.workspaceId}/inbox?welcome=1`);
  }

  const canNext = [
    !!persona && name.trim().length > 0,
    offerSummary.trim().length >= 10,
    keywords.length > 0,
    platforms.length > 0,
  ][step];

  if (atLimit) {
    return (
      <Shell step={-1} hasWorkspaces={hasWorkspaces}>
        <div className="max-w-md">
          <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-extrabold leading-[1.02] tracking-[-0.035em] text-balance">You&apos;ve reached your workspace limit</h1>
          <p className="mt-3 text-[15px] text-muted">Your {limits.planName} plan doesn&apos;t include more workspaces. Upgrade to add another.</p>
          <div className="mt-6 flex gap-2">
            <Link href="/app/billing" className={buttonClass('primary')}>See plans</Link>
            <Link href="/app" className={buttonClass('secondary')}>Back to app</Link>
          </div>
        </div>
      </Shell>
    );
  }

  if (creating) {
    return (
      <Shell step={4} hasWorkspaces={hasWorkspaces}>
        <div className="flex max-w-md flex-col items-start gap-4" data-testid="onboarding-creating">
          <MarkerNote rotate={-3} className="text-[26px]">hang tight…</MarkerNote>
          <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-extrabold leading-[1.02] tracking-[-0.035em] text-balance">
            Setting up <Hl animate>{name}</Hl>…
          </h1>
          <p className="text-[15px] leading-relaxed text-muted">Creating your workspace and starting the first scan across {platforms.length} platform{platforms.length === 1 ? '' : 's'}. Results start appearing in your inbox within a minute.</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell step={step} hasWorkspaces={hasWorkspaces} aside={<ProfilePreview {...{ persona, name, productName, offerSummary, idealCustomer, keywords, negatives, platforms }} />}>
      <div className="w-full max-w-xl animate-slide-up" key={step}>
        {step === 0 && (
          <>
            <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-extrabold leading-[1.02] tracking-[-0.035em] text-balance">{firstName && !hasWorkspaces ? `Welcome, ${firstName}. ` : ''}What are you selling?</h1>
            <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-muted">This shapes how SignalReach scores posts and writes replies.</p>
            <div className="mt-7 grid gap-2.5" role="radiogroup" aria-label="What best describes you">
              {PERSONAS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={persona === p.id}
                  onClick={() => setPersona(p.id)}
                  className={cn(
                    'group flex items-center gap-4 rounded-2xl bg-panel px-4 py-4 text-left shadow-card ring-1 transition-all',
                    persona === p.id ? 'ring-2 ring-ink' : 'ring-ink/[0.08] hover:ring-ink/25',
                  )}
                >
                  <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink', p.bg)}>
                    <p.icon className="h-6 w-6" weight="duotone" />
                  </span>
                  <span className="flex-1">
                    <span className="block text-[15px] font-bold">{p.title}</span>
                    <span className="block text-[13px] text-muted">{p.body}</span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 transition-colors',
                      persona === p.id ? 'bg-ink text-lemon ring-ink' : 'ring-ink/20 group-hover:ring-ink/40',
                    )}
                  >
                    {persona === p.id && <CheckCircle className="h-6 w-6" weight="fill" />}
                  </span>
                </button>
              ))}
            </div>
            {personaMeta && (
              <Field label={personaMeta.nameLabel} htmlFor="ws-name" className="mt-6 animate-fade-in" hint="You can run more workspaces later, for example one per client.">
                <Input id="ws-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={personaMeta.namePlaceholder} maxLength={80} />
              </Field>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-extrabold leading-[1.02] tracking-[-0.035em] text-balance">Describe your offer</h1>
            <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-muted">Paste your website and we&apos;ll draft this for you, or write it yourself.</p>
            <div className="mt-7 flex gap-2">
              <div className="relative flex-1">
                <Globe className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" weight="bold" />
                <Input
                  aria-label="Website URL"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), runAnalyze())}
                  placeholder="yourwebsite.com"
                  className="pl-10"
                />
              </div>
              <Button variant="lemon" size="lg" onClick={runAnalyze} loading={analyzing} disabled={!url.trim()} className="h-11">
                {!analyzing && <MagicWand className="h-4 w-4" weight="bold" />} {analyzed ? 'Re-analyse' : 'Analyse'}
              </Button>
            </div>
            <div className={cn('mt-6 space-y-4 transition-opacity', analyzing && 'pointer-events-none opacity-50')}>
              {persona !== 'freelancer' && persona !== 'agency' ? null : (
                <Field label="Service or brand name (optional)" htmlFor="product">
                  <Input id="product" value={productName} onChange={(e) => setProductName(e.target.value)} maxLength={120} />
                </Field>
              )}
              <Field label="What do you offer?" htmlFor="offer" hint="One or two sentences, in plain words. The AI uses this to judge every post.">
                <Textarea id="offer" rows={3} value={offerSummary} onChange={(e) => setOfferSummary(e.target.value)} maxLength={2000} placeholder="I design onboarding and activation flows for B2B SaaS products." />
              </Field>
              <Field label="Who is your ideal customer?" htmlFor="icp">
                <Textarea id="icp" rows={2} value={idealCustomer} onChange={(e) => setIdealCustomer(e.target.value)} maxLength={1000} placeholder="Seed to Series A SaaS founders with a free trial that isn't converting." />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Problems you solve" htmlFor="pains">
                  <TagInput id="pains" value={painPoints} onChange={setPainPoints} max={8} placeholder="Low trial conversion…" />
                </Field>
                <Field label="Competitors / alternatives" htmlFor="comps">
                  <TagInput id="comps" value={competitors} onChange={setCompetitors} max={8} placeholder="Upwork, Fiverr…" />
                </Field>
              </div>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-extrabold leading-[1.02] tracking-[-0.035em] text-balance">What should we listen for?</h1>
            <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-muted">Phrases people use when they need you. Short phrases work best: &quot;need a designer&quot;, &quot;alternative to Hotjar&quot;.</p>
            <div className="mt-7 space-y-5">
              <Field
                label={
                  <span className="flex items-center justify-between">
                    <span>Keywords <span className="font-medium text-faint">({keywords.length}/{limits.keywords})</span></span>
                    <button type="button" onClick={runSuggest} disabled={suggesting} className="inline-flex items-center gap-1 rounded-full bg-lemon px-2.5 py-1 text-xs font-bold text-ink hover:bg-lemon-deep disabled:opacity-60">
                      {suggesting ? <Spinner className="h-3 w-3 text-ink" /> : <MagicWand className="h-3 w-3" weight="bold" />} Suggest more
                    </button>
                  </span>
                }
                htmlFor="kw"
                hint={keywords.length >= limits.keywords ? `Your ${limits.planName} plan tracks up to ${limits.keywords} keywords per workspace.` : 'Press Enter or comma to add.'}
              >
                <TagInput id="kw" value={keywords} onChange={setKeywords} max={limits.keywords} placeholder={suggesting ? 'Thinking of keywords…' : 'Add a keyword'} />
              </Field>
              <Field label="Ignore posts that mention" htmlFor="neg" hint="Filters out noise like job boards or self-promotion.">
                <TagInput id="neg" value={negatives} onChange={setNegatives} max={30} tone="danger" placeholder="e.g. [for hire], unpaid" />
              </Field>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h1 className="font-display text-[clamp(1.9rem,3.4vw,2.6rem)] font-extrabold leading-[1.02] tracking-[-0.035em] text-balance">Where should we look?</h1>
            <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-muted">You can change this any time in Listening settings.</p>
            <div className="mt-7 grid gap-2">
              {PLATFORMS.map((p) => {
                const meta = PLATFORM_META[p];
                const locked = !limits.platforms.includes(p);
                const unavailable = !available[p];
                const on = platforms.includes(p);
                return (
                  <label
                    key={p}
                    className={cn(
                      'flex cursor-pointer items-center gap-3.5 rounded-2xl bg-panel px-4 py-3.5 shadow-card ring-1 transition-all',
                      on && !locked && !unavailable ? 'ring-2 ring-ink' : 'ring-ink/[0.08] hover:ring-ink/25',
                      (locked || unavailable) && 'cursor-not-allowed opacity-60 hover:ring-ink/[0.08]',
                    )}
                  >
                    <PlatformIcon platform={p} size={30} className="rounded-full" />
                    <span className="flex-1">
                      <span className="flex items-center gap-2 text-[15px] font-bold">
                        {meta.label}
                        {meta.beta && <span className="rounded-full bg-lilac px-1.5 text-2xs font-bold">beta</span>}
                      </span>
                      <span className="block text-xs text-muted">
                        {locked ? 'Available on Pro and Agency' : unavailable ? 'Not connected on this server yet' : p === 'reddit' ? 'Subreddit posts and comments' : p === 'twitter' ? 'Latest posts and replies' : p === 'linkedin' ? 'Public posts' : p === 'hackernews' ? 'Stories, Ask HN and comments' : 'Public posts'}
                      </span>
                    </span>
                    {locked ? (
                      <Lock className="h-4 w-4 text-muted" weight="bold" />
                    ) : (
                      <input
                        type="checkbox"
                        className="h-5 w-5 rounded accent-[rgb(var(--ink))]"
                        disabled={unavailable}
                        checked={on}
                        onChange={(e) => setPlatforms(e.target.checked ? [...platforms, p] : platforms.filter((x) => x !== p))}
                        aria-label={meta.label}
                      />
                    )}
                  </label>
                );
              })}
            </div>
          </>
        )}

        <div className="mt-8 flex items-center justify-between">
          {step > 0 ? (
            <Button variant="ghost" onClick={() => setStep(step - 1)}>
              <ArrowLeft className="h-4 w-4" weight="bold" /> Back
            </Button>
          ) : (
            <span />
          )}
          {step < 3 ? (
            <Button size="lg" onClick={() => (step === 1 ? goToKeywords() : setStep(step + 1))} disabled={!canNext}>
              Continue <ArrowRight className="h-4 w-4" weight="bold" />
            </Button>
          ) : (
            <Button size="lg" onClick={finish} disabled={!canNext} variant="lemon">
              Create workspace &amp; scan <ArrowRight className="h-4 w-4" weight="bold" />
            </Button>
          )}
        </div>
        {step === 1 && offerSummary.trim().length < 10 && (
          <p className="mt-3 text-right text-xs text-muted">Add a short description of your offer to continue.</p>
        )}
      </div>
    </Shell>
  );
}

function Shell({ step, children, aside, hasWorkspaces }: { step: number; children: React.ReactNode; aside?: React.ReactNode; hasWorkspaces: boolean }) {
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.15fr_1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-12">
        <div className="flex items-center justify-between">
          <Logo size={19} />
          {hasWorkspaces && (
            <Link href="/app" className={buttonClass('ghost', 'sm')}>
              Cancel
            </Link>
          )}
        </div>
        {step >= 0 && step < 4 && (
          <ol className="mt-10 flex flex-wrap gap-1.5" aria-label="Progress">
            {STEPS.map((s, i) => (
              <li
                key={s}
                aria-current={i === step ? 'step' : undefined}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-xs font-bold transition-colors',
                  i === step ? 'bg-ink text-white' : i < step ? 'bg-panel text-ink ring-1 ring-ink/10' : 'text-faint',
                )}
              >
                <span
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-full text-[10px]',
                    i === step ? 'bg-lemon text-ink' : i < step ? 'bg-mint text-ink' : 'bg-ink/[0.06]',
                  )}
                >
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
        )}
        <div className="flex flex-1 items-start pb-10 pt-10 sm:pt-12">{children}</div>
      </div>
      <aside className="hidden p-3 lg:block">
        <div className="sticky top-3 h-[calc(100vh-1.5rem)] overflow-hidden rounded-[32px] bg-subtle dot-grid">{aside}</div>
      </aside>
    </div>
  );
}

function ProfilePreview({
  persona,
  name,
  productName,
  offerSummary,
  idealCustomer,
  keywords,
  negatives,
  platforms,
}: {
  persona: Persona | null;
  name: string;
  productName: string;
  offerSummary: string;
  idealCustomer: string;
  keywords: string[];
  negatives: string[];
  platforms: Platform[];
}) {
  const meta = PERSONAS.find((p) => p.id === persona);
  const sample = keywords[0];
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 p-10">
      <div className="relative w-full max-w-sm">
        <MarkerNote rotate={-4} className="absolute -top-9 left-2 text-[22px]">
          your offer profile
        </MarkerNote>
        <div className="-rotate-1 rounded-[22px] bg-panel p-5 shadow-lift">
          <div className="flex items-center gap-3">
            <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', meta?.bg ?? 'bg-ink/[0.06]')}>
              {meta ? <meta.icon className="h-5 w-5" weight="duotone" /> : null}
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-extrabold tracking-[-0.02em]">{name || productName || 'Your workspace'}</h2>
              <p className="text-xs text-muted">{meta?.title ?? 'Pick what describes you'}</p>
            </div>
          </div>
          <dl className="mt-4 space-y-3 text-[13px]">
            <div>
              <dt className="text-2xs font-bold uppercase tracking-[0.08em] text-faint">Offer</dt>
              <dd className={cn('mt-0.5 line-clamp-3', offerSummary ? 'text-ink' : 'text-faint')}>{offerSummary || 'What you sell, in a sentence.'}</dd>
            </div>
            <div>
              <dt className="text-2xs font-bold uppercase tracking-[0.08em] text-faint">Ideal customer</dt>
              <dd className={cn('mt-0.5 line-clamp-2', idealCustomer ? 'text-ink' : 'text-faint')}>{idealCustomer || 'Who you want to hear from.'}</dd>
            </div>
            <div>
              <dt className="text-2xs font-bold uppercase tracking-[0.08em] text-faint">Listening for</dt>
              <dd className="mt-1.5 flex flex-wrap gap-1">
                {keywords.length ? (
                  keywords.slice(0, 8).map((k) => (
                    <span key={k} className="rounded-full bg-lemon px-2 py-0.5 text-2xs font-bold">
                      {k}
                    </span>
                  ))
                ) : (
                  <span className="text-faint">Keywords appear here.</span>
                )}
                {keywords.length > 8 && <span className="text-2xs font-semibold text-muted">+{keywords.length - 8}</span>}
              </dd>
            </div>
            {negatives.length > 0 && (
              <div>
                <dt className="text-2xs font-bold uppercase tracking-[0.08em] text-faint">Ignoring</dt>
                <dd className="mt-1.5 flex flex-wrap gap-1">
                  {negatives.slice(0, 6).map((k) => (
                    <span key={k} className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-2xs font-semibold text-muted line-through decoration-ink/40">
                      {k}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-2xs font-bold uppercase tracking-[0.08em] text-faint">On</dt>
              <dd className="mt-1.5 flex gap-1.5">
                {platforms.map((p) => (
                  <PlatformIcon key={p} platform={p} size={22} className="rounded-full" />
                ))}
              </dd>
            </div>
          </dl>
        </div>
      </div>
      {sample && (
        <div className="w-full max-w-sm rotate-[1.5deg] animate-fade-in rounded-[22px] bg-ink p-5 text-white shadow-lift">
          <p className="text-2xs font-bold uppercase tracking-[0.1em] text-white/55">A post you&rsquo;d catch</p>
          <p className="mt-2 text-[15px] leading-relaxed">
            &ldquo;…<mark className="hl bg-transparent text-ink">{sample}</mark>…&rdquo;
          </p>
          <p className="mt-3 text-xs text-white/60">Scored 0–100 for intent, with a reason you can check.</p>
        </div>
      )}
    </div>
  );
}
