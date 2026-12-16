'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ArrowLeft, ArrowRight, Briefcase, Building2, Check, Globe, Lock, Rocket, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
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

const PERSONAS: { id: Persona; icon: typeof Briefcase; title: string; body: string; namePlaceholder: string; nameLabel: string }[] = [
  { id: 'freelancer', icon: Briefcase, title: 'Freelancer or consultant', body: 'Find people hiring for your skills.', nameLabel: 'Workspace name', namePlaceholder: 'Ada Design Studio' },
  { id: 'agency', icon: Building2, title: 'Agency', body: 'Find leads for your agency or a client.', nameLabel: 'Agency or client name', namePlaceholder: 'Northwind (client)' },
  { id: 'saas', icon: Rocket, title: 'SaaS or product', body: 'Find people who need your product.', nameLabel: 'Product name', namePlaceholder: 'Acme Analytics' },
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
          <h1 className="text-2xl font-semibold tracking-tight">You&apos;ve reached your workspace limit</h1>
          <p className="mt-2 text-sm text-muted">Your {limits.planName} plan doesn&apos;t include more workspaces. Upgrade to add another.</p>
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
          <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-accent-soft">
            <span className="absolute inset-0 animate-pulse-ring rounded-full bg-accent/30" />
            <Sparkles className="h-5 w-5 text-accent" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Setting up {name}…</h1>
          <p className="text-sm text-muted">Creating your workspace and starting the first scan across {platforms.length} platform{platforms.length === 1 ? '' : 's'}. Results start appearing in your inbox within a minute.</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell step={step} hasWorkspaces={hasWorkspaces} aside={<ProfilePreview {...{ persona, name, productName, offerSummary, idealCustomer, keywords, negatives, platforms }} />}>
      <div className="w-full max-w-xl animate-slide-up" key={step}>
        {step === 0 && (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">{firstName && !hasWorkspaces ? `Welcome, ${firstName}. ` : ''}What are you selling?</h1>
            <p className="mt-1.5 text-sm text-muted">This shapes how SignalReach scores posts and writes replies.</p>
            <div className="mt-7 grid gap-2.5" role="radiogroup" aria-label="What best describes you">
              {PERSONAS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={persona === p.id}
                  onClick={() => setPersona(p.id)}
                  className={cn(
                    'flex items-center gap-4 rounded-xl border bg-panel px-4 py-3.5 text-left transition-all',
                    persona === p.id ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong',
                  )}
                >
                  <span className={cn('flex h-9 w-9 items-center justify-center rounded-lg', persona === p.id ? 'bg-ink text-white' : 'bg-subtle text-muted')}>
                    <p.icon className="h-4 w-4" />
                  </span>
                  <span className="flex-1">
                    <span className="block text-sm font-medium">{p.title}</span>
                    <span className="block text-[13px] text-muted">{p.body}</span>
                  </span>
                  {persona === p.id && <Check className="h-4 w-4 text-ink" />}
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
            <h1 className="text-2xl font-semibold tracking-tight">Describe your offer</h1>
            <p className="mt-1.5 text-sm text-muted">Paste your website and we&apos;ll draft this for you, or write it yourself.</p>
            <div className="mt-7 flex gap-2">
              <div className="relative flex-1">
                <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
                <Input
                  aria-label="Website URL"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), runAnalyze())}
                  placeholder="yourwebsite.com"
                  className="pl-9"
                />
              </div>
              <Button variant="accent" onClick={runAnalyze} loading={analyzing} disabled={!url.trim()}>
                <Wand2 className="h-4 w-4" /> {analyzed ? 'Re-analyse' : 'Analyse'}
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
            <h1 className="text-2xl font-semibold tracking-tight">What should we listen for?</h1>
            <p className="mt-1.5 text-sm text-muted">Phrases people use when they need you. Short phrases work best: &quot;need a designer&quot;, &quot;alternative to Hotjar&quot;.</p>
            <div className="mt-7 space-y-5">
              <Field
                label={
                  <span className="flex items-center justify-between">
                    <span>Keywords <span className="font-normal text-faint">({keywords.length}/{limits.keywords})</span></span>
                    <button type="button" onClick={runSuggest} disabled={suggesting} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-60">
                      {suggesting ? <Spinner className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />} Suggest more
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
            <h1 className="text-2xl font-semibold tracking-tight">Where should we look?</h1>
            <p className="mt-1.5 text-sm text-muted">You can change this any time in Listening settings.</p>
            <div className="mt-7 divide-y divide-line rounded-xl border border-line bg-panel">
              {PLATFORMS.map((p) => {
                const meta = PLATFORM_META[p];
                const locked = !limits.platforms.includes(p);
                const unavailable = !available[p];
                const on = platforms.includes(p);
                return (
                  <label key={p} className={cn('flex cursor-pointer items-center gap-3.5 px-4 py-3', (locked || unavailable) && 'cursor-not-allowed opacity-60')}>
                    <PlatformIcon platform={p} size={22} />
                    <span className="flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {meta.label}
                        {meta.beta && <span className="rounded bg-subtle px-1.5 py-0.5 text-2xs font-medium text-muted">Beta</span>}
                      </span>
                      <span className="block text-xs text-muted">
                        {locked ? 'Available on Pro and Agency' : unavailable ? 'Not connected on this server yet' : p === 'reddit' ? 'Subreddit posts and comments' : p === 'twitter' ? 'Latest posts and replies' : p === 'linkedin' ? 'Public posts' : p === 'hackernews' ? 'Stories, Ask HN and comments' : 'Public posts'}
                      </span>
                    </span>
                    {locked ? (
                      <Lock className="h-4 w-4 text-faint" />
                    ) : (
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[rgb(var(--ink))]"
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
              <ArrowLeft className="h-4 w-4" /> Back
            </Button>
          ) : (
            <span />
          )}
          {step < 3 ? (
            <Button onClick={() => (step === 1 ? goToKeywords() : setStep(step + 1))} disabled={!canNext}>
              Continue <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button onClick={finish} disabled={!canNext} variant="accent">
              <Sparkles className="h-4 w-4" /> Create workspace &amp; scan
            </Button>
          )}
        </div>
        {step === 1 && offerSummary.trim().length < 10 && (
          <p className="mt-3 text-right text-xs text-faint">Add a short description of your offer to continue.</p>
        )}
      </div>
    </Shell>
  );
}

function Shell({ step, children, aside, hasWorkspaces }: { step: number; children: React.ReactNode; aside?: React.ReactNode; hasWorkspaces: boolean }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.2fr_1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-12">
        <div className="flex items-center justify-between">
          <Logo />
          {hasWorkspaces && (
            <Link href="/app" className="text-[13px] text-muted hover:text-ink">
              Cancel
            </Link>
          )}
        </div>
        {step >= 0 && step < 4 && (
          <ol className="mt-10 flex gap-2" aria-label="Progress">
            {STEPS.map((s, i) => (
              <li key={s} className="flex-1">
                <span className={cn('block h-1 rounded-full', i <= step ? 'bg-ink' : 'bg-line')} />
                <span className={cn('mt-2 block text-2xs font-medium', i === step ? 'text-ink' : 'text-faint')} aria-current={i === step ? 'step' : undefined}>
                  {s}
                </span>
              </li>
            ))}
          </ol>
        )}
        <div className="flex flex-1 items-start pb-10 pt-10 sm:pt-14">{children}</div>
      </div>
      <aside className="hidden border-l border-line bg-subtle/60 lg:block">{aside}</aside>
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
  const label = PERSONAS.find((p) => p.id === persona)?.title;
  return (
    <div className="sticky top-0 flex h-screen items-center justify-center p-10">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-panel p-5 shadow-pop">
        <p className="text-2xs font-semibold uppercase tracking-wider text-faint">Offer profile</p>
        <h2 className="mt-2 text-lg font-semibold tracking-tight">{name || productName || 'Your workspace'}</h2>
        {label && <p className="text-xs text-muted">{label}</p>}
        <dl className="mt-4 space-y-3 text-[13px]">
          <div>
            <dt className="text-2xs font-medium text-faint">Offer</dt>
            <dd className={cn('mt-0.5 line-clamp-3', offerSummary ? 'text-ink' : 'text-faint')}>{offerSummary || 'What you sell, in a sentence.'}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium text-faint">Ideal customer</dt>
            <dd className={cn('mt-0.5 line-clamp-2', idealCustomer ? 'text-ink' : 'text-faint')}>{idealCustomer || 'Who you want to hear from.'}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium text-faint">Listening for</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {keywords.length ? keywords.slice(0, 8).map((k) => <span key={k} className="rounded-md bg-accent-soft px-1.5 py-0.5 text-2xs font-medium text-accent">{k}</span>) : <span className="text-faint">Keywords appear here.</span>}
              {keywords.length > 8 && <span className="text-2xs text-faint">+{keywords.length - 8}</span>}
            </dd>
          </div>
          {negatives.length > 0 && (
            <div>
              <dt className="text-2xs font-medium text-faint">Ignoring</dt>
              <dd className="mt-1 flex flex-wrap gap-1">
                {negatives.slice(0, 6).map((k) => <span key={k} className="rounded-md bg-danger-soft px-1.5 py-0.5 text-2xs font-medium text-danger">{k}</span>)}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-2xs font-medium text-faint">On</dt>
            <dd className="mt-1 flex gap-1.5">
              {platforms.map((p) => <PlatformIcon key={p} platform={p} size={20} />)}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
