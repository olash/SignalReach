/**
 * Lead evaluation: runs the real scan pipeline for a few reference workspace profiles against
 * the live sources, on the LOCAL Supabase stack (never production), and reports what each
 * platform found: posts fetched, why posts were dropped, how many reached the inbox, how fresh
 * they were and what it cost.
 *
 *   EVAL_DIR=/path/to/dir EVAL_MODE=record npm run eval:leads
 *
 * EVAL_DIR/profiles.json holds the profiles (kept out of the repo: they describe real
 * businesses). Every provider response is saved under EVAL_DIR/cache, so EVAL_MODE=replay
 * re-runs the same posts offline for free while filters and prompts are tuned. Results go to
 * EVAL_DIR/results-<label>.json and a summary is printed.
 *
 * Needs `npx supabase start`. Source keys are read from the environment as usual; set them to
 * any placeholder where a proxy adds the real key. Gemini can be called through its
 * OpenAI-compatible endpoint (EVAL_GEMINI=openai) when the key is sent as a bearer token.
 *
 * Other options: EVAL_LABEL names the results file, EVAL_ONLY runs the profiles whose name
 * contains it, EVAL_NOW pins the clock (a replay finds its recording on the same day), and
 * EVAL_LATER=1 runs the first scan as of a day ago (posts from the last day hidden) and then a
 * second scan now, to measure what a daily scan brings. EVAL_PLATFORMS limits the platforms.
 */
import { config } from 'dotenv';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

config({ path: '.env.test', quiet: true });
process.env.SIGNALREACH_DEMO_MODE = '';

const DIR = process.env.EVAL_DIR;
if (!DIR) throw new Error('Set EVAL_DIR');
const MODE = (process.env.EVAL_MODE ?? 'record') as 'record' | 'replay';
const LABEL = process.env.EVAL_LABEL ?? new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const CACHE = join(DIR, 'cache');
mkdirSync(CACHE, { recursive: true });

if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')) {
  throw new Error('The evaluation only runs against the local Supabase stack.');
}

// ─── Record / replay every provider call ────────────────────────────────────
const RECORDED = /^https:\/\/(api\.scrapecreators\.com|api\.socialdata\.tools|api\.lurkapi\.com|hn\.algolia\.com|bsky\.social|generativelanguage\.googleapis\.com)\//;
/** Model calls are cheap and their batches vary run to run, so replay still makes them. */
const LIVE_IN_REPLAY = /^https:\/\/generativelanguage\.googleapis\.com\//;
/** Time filters change every run; round them to the day so a replay the same day finds its recording. */
function cacheUrl(url: string): string {
  return url
    .replace(/(created_at_i(?:%3E|>))(\d+)/g, (_, k: string, n: string) => `${k}day${Math.floor(Number(n) / 86400)}`)
    .replace(/(since=)(\d{4}-\d{2}-\d{2})T[^&]*/g, '$1$2');
}
const realFetch = globalThis.fetch;
const spend = { scrapecreators: 0, lurkapi: 0, socialdataTweets: 0, requests: {} as Record<string, number>, replayed: 0, missing: 0 };
/** Every paid request the pipeline asked for, recorded or not: what the code would spend. */
const PAID = /^https:\/\/(api\.scrapecreators\.com|api\.socialdata\.tools|api\.lurkapi\.com)\//;
const calls: Record<string, number> = {};
/** The profile and pass being scanned, for EVAL_LOG_URLS. */
let currentPass = '';
/**
 * EVAL_COLD_CACHE=1 empties the shared response cache before each pass, so a pass run seconds
 * after another (EVAL_LATER) doesn't reuse answers a real next-day scan would have to pay for.
 */
function clearSharedCache() {
  if (!process.env.EVAL_COLD_CACHE) return;
  execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qc', 'truncate private.source_cache']);
}

/**
 * EVAL_REDDIT_VIA=lurkapi sends the Reddit searches to LurkAPI instead, with the same query and
 * parameters, to compare the two on identical searches. LurkAPI's key is added by the network
 * proxy. Its search results carry titles but no post text.
 */
const REDDIT_VIA_LURK = process.env.EVAL_REDDIT_VIA === 'lurkapi';
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  let url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (REDDIT_VIA_LURK && url.startsWith('https://api.scrapecreators.com/v1/reddit/search?')) {
    url = url.replace('https://api.scrapecreators.com/', 'https://api.lurkapi.com/');
    input = url;
    init = { ...init, headers: {} };
  }
  if (!RECORDED.test(url)) return realFetch(input, init);
  // EVAL_FIRST_PAGES=1: paid searches read their first page only (a fixed budget per provider).
  if (process.env.EVAL_FIRST_PAGES && PAID.test(url) && /[?&](after|cursor|continuationToken)=/.test(url)) {
    // An empty last page, as the provider would send at the end of the results.
    return new Response(JSON.stringify({ posts: [], tweets: [], after: null, next_cursor: null }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const body = typeof init?.body === 'string' ? init.body : '';
  const file = join(CACHE, `${createHash('sha256').update(`${init?.method ?? 'GET'} ${cacheUrl(url)}\n${body}`).digest('hex').slice(0, 40)}.json`);
  const host = new URL(url).host;
  if (PAID.test(url)) calls[host] = (calls[host] ?? 0) + 1;
  // EVAL_LOG_URLS=file: list every paid request asked for, to compare providers on the same queries.
  if (PAID.test(url) && process.env.EVAL_LOG_URLS) appendFileSync(process.env.EVAL_LOG_URLS, `${currentPass}\t${url}\n`);
  if (existsSync(file)) {
    spend.replayed++;
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { status: number; body: string };
    return new Response(saved.body, { status: saved.status, headers: { 'content-type': 'application/json' } });
  }
  if (MODE === 'replay' && !LIVE_IN_REPLAY.test(url)) {
    spend.missing++;
    return new Response(JSON.stringify({ error: 'not recorded' }), { status: 404 });
  }
  spend.requests[host] = (spend.requests[host] ?? 0) + 1;
  const res = await realFetch(input, init);
  const text = await res.text();
  if (res.ok) writeFileSync(file, JSON.stringify({ url, status: res.status, body: text }));
  try {
    const json = JSON.parse(text);
    if (host === 'api.scrapecreators.com') spend.scrapecreators += Number(json.credits_charged ?? 1);
    if (host === 'api.lurkapi.com') spend.lurkapi += Number(json.credits_charged ?? 1);
    if (host === 'api.socialdata.tools') spend.socialdataTweets += Array.isArray(json.tweets) ? json.tweets.length : 0;
  } catch {}
  return new Response(text, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' } });
};

interface Profile {
  name: string;
  persona: 'freelancer' | 'agency' | 'saas';
  product_name: string | null;
  offer_summary: string | null;
  ideal_customer: string | null;
  pain_points: string[];
  competitors: string[];
  service_area?: string | null;
  not_offered?: string | null;
  keywords: { term: string; kind: 'include' | 'exclude' }[];
}

async function main() {
  const { createClient } = await import('@supabase/supabase-js');
  const { setModelTransport } = await import('../lib/ai/gemini');
  const { runScan } = await import('../lib/pipeline/scan');
  const { PLATFORMS } = await import('../lib/platforms');
  // EVAL_LATER: the first scan runs as of a day ago, so posts newer than its clock are hidden
  // from it, as they didn't exist yet. Every adapter is wrapped once; `hideAfter` switches it.
  let hideAfter: number | null = null;
  {
    const sources = await Promise.all([
      import('../lib/sources/reddit'),
      import('../lib/sources/twitter'),
      import('../lib/sources/linkedin'),
      import('../lib/sources/hackernews'),
      import('../lib/sources/bluesky'),
    ]);
    for (const mod of sources) {
      for (const a of Object.values(mod)) {
        if (!a || typeof a !== 'object' || typeof (a as { search?: unknown }).search !== 'function') continue;
        const adapter = a as { search: (p: unknown) => Promise<{ postedAt: string | null }[]> };
        const search = adapter.search.bind(adapter);
        adapter.search = async (p) => {
          const posts = await search(p);
          return hideAfter === null ? posts : posts.filter((x) => !x.postedAt || new Date(x.postedAt).getTime() <= hideAfter!);
        };
      }
    }
  }
  type DB = import('../lib/supabase/database.types').Database;

  if (process.env.EVAL_GEMINI === 'openai') {
    const call = async (model: string, system: string, prompt: string, temperature: number, schema?: object) => {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.GEMINI_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
          ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'result', schema } } } : {}),
        }),
      });
      if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content;
      if (!text) throw new Error('Empty response from Gemini');
      return text;
    };
    setModelTransport({
      json: async (o) => JSON.parse(await call(o.model, o.system, o.prompt, o.temperature, o.schema)),
      text: (o) => call(o.model, o.system, o.prompt, o.temperature),
    });
  }

  const db = createClient<DB>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const profiles = JSON.parse(readFileSync(join(DIR!, 'profiles.json'), 'utf8')) as Profile[];
  const only = process.env.EVAL_ONLY?.toLowerCase();
  // A fixed clock in replay mode, so the same posts fall inside the same windows.
  const now = process.env.EVAL_NOW ? new Date(process.env.EVAL_NOW) : new Date();
  const report: unknown[] = [];

  for (const prof of profiles) {
    if (only && !prof.name.toLowerCase().includes(only)) continue;
    const { data: user, error: userErr } = await db.auth.admin.createUser({
      email: `eval-${randomUUID().slice(0, 8)}@example.com`,
      password: randomUUID(),
      email_confirm: true,
    });
    if (userErr || !user.user) throw userErr ?? new Error('createUser failed');
    // EVAL_PLAN=pro scans as a paid plan (hiring signals and company news are Pro and Agency).
    if (process.env.EVAL_PLAN) {
      const { error } = await db.from('profiles').update({ plan: process.env.EVAL_PLAN as 'pro', plan_status: 'active' }).eq('id', user.user.id);
      if (error) throw error;
    }
    const { data: ws, error: wsErr } = await db
      .from('workspaces')
      .insert({
        owner_id: user.user.id,
        name: `eval ${prof.name}`,
        persona: prof.persona,
        product_name: prof.product_name,
        offer_summary: prof.offer_summary,
        ideal_customer: prof.ideal_customer,
        pain_points: prof.pain_points,
        competitors: prof.competitors,
        service_area: prof.service_area ?? null,
        not_offered: prof.not_offered ?? null,
        // EVAL_PLATFORMS=hackernews,bluesky limits the run to some platforms (e.g. the free ones).
        platforms: process.env.EVAL_PLATFORMS ? (process.env.EVAL_PLATFORMS.split(',') as typeof PLATFORMS[number][]) : [...PLATFORMS],
      })
      .select('*')
      .single();
    if (wsErr || !ws) throw wsErr ?? new Error('workspace insert failed');
    await db.from('keywords').insert(prof.keywords.map((k) => ({ workspace_id: ws.id, term: k.term, kind: k.kind })));

    // One scan, reported per platform. `label` marks the later-scan pass in the output.
    const scanAndReport = async (label: string, now: Date) => {
      const started = Date.now();
      clearSharedCache();
      currentPass = `${prof.name}\t${label || 'first'}`;
      const callsBefore = { ...calls };
      const trace: { platform: string; outcome: string; ageDays: number | null; text: string; url: string | null }[] = [];
      const summary = await runScan(db as never, ws.id, {
        trigger: 'manual',
        now,
        onPost: (p, outcome) =>
          trace.push({
            platform: p.platform,
            outcome,
            ageDays: p.postedAt ? Math.round(((now.getTime() - new Date(p.postedAt).getTime()) / 864e5) * 10) / 10 : null,
            text: `${p.title ? `${p.title} | ` : ''}${p.content}`.replace(/\s+/g, ' ').slice(0, 300),
            url: p.url,
          }),
      });
      const { data: signals } = await db
        .from('signals')
        .select('platform, score, intent, score_reason, title, content, url, community, also_in, posted_at, matched_keywords, details')
        .eq('workspace_id', ws.id)
        .eq('scan_run_id', summary.scanRunId)
        .order('score', { ascending: false, nullsFirst: false });

      const rows = (signals ?? []).map((s) => ({
        ...s,
        ageDays: s.posted_at ? Math.round(((now.getTime() - new Date(s.posted_at).getTime()) / 864e5) * 10) / 10 : null,
        text: `${s.title ? `${s.title} | ` : ''}${s.content}`.replace(/\s+/g, ' ').slice(0, 400),
      }));
      const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
      const minScore = ws.min_score;
      const perPlatform = Object.fromEntries(
        PLATFORMS.map((p) => {
          const f = summary.byPlatform[p];
          const mine = rows.filter((r) => r.platform === p);
          const leads = mine.filter((r) => (r.score ?? 0) >= minScore);
          return [
            p,
            {
              fetched: f?.fetched ?? 0,
              filtered: f?.filtered ?? {},
              scored: f?.scored ?? 0,
              inbox: leads.length,
              maybe: mine.filter((r) => r.score !== null && r.score >= minScore - 15 && r.score < minScore).length,
              unscored: mine.filter((r) => r.score === null).length,
              medianAgeDays: median(leads.map((r) => r.ageDays ?? 0)),
              errors: summary.errors.filter((e) => e.platform === p).map((e) => `${e.provider}: ${e.message.slice(0, 120)}`),
            },
          ];
        }),
      );
      console.log(`\n━━ ${prof.name} (${prof.persona})${label ? ` — ${label}` : ''} — ${summary.status} in ${Math.round((Date.now() - started) / 1000)}s`);
      if (!label) {
        console.log(`plan (${summary.plan.source}): ${summary.plan.topics.map((t) => `${t.keyword} → [${t.terms.join(', ')}]`).join('; ')}`);
        console.log(`  competitors: ${summary.plan.competitors.join(', ') || '—'} · subreddits: ${summary.plan.subreddits.join(', ')}`);
      }
      for (const [p, v] of Object.entries(perPlatform)) {
        const drops = Object.entries(v.filtered)
          .sort((a, b) => b[1] - a[1])
          .map(([k, n]) => `${k} ${n}`)
          .join(', ');
        console.log(
          `  ${p.padEnd(10)} fetched ${String(v.fetched).padStart(4)} → scored ${String(v.scored).padStart(3)} → inbox ${String(v.inbox).padStart(3)} (maybe ${v.maybe}, unscored ${v.unscored}) median age ${v.medianAgeDays ?? '—'}d | ${drops}${v.errors.length ? ` | ERR ${v.errors.join('; ')}` : ''}`,
        );
      }
      const paidCalls = Object.fromEntries(Object.entries(calls).map(([h, n]) => [h, n - (callsBefore[h] ?? 0)]));
      console.log(`  paid requests asked for: ${JSON.stringify(paidCalls)}`);
      report.push({ profile: prof.name, persona: prof.persona, pass: label || 'first', status: summary.status, plan: summary.plan, perPlatform, filtered: summary.filtered, signals: rows, trace, paidCalls });
    };

    if (!process.env.EVAL_LATER) {
      await scanAndReport('', now);
    } else {
      // EVAL_LATER=1: the first scan runs as of a day ago and can't see posts from the last day;
      // the second runs now, as the next day's scan would, and finds what appeared since.
      const yesterday = new Date(now.getTime() - 864e5);
      hideAfter = yesterday.getTime();
      await scanAndReport('first scan, a day ago', yesterday);
      hideAfter = null;
      await scanAndReport('next day', now);
    }

    // Remove the evaluation workspace again.
    await db.auth.admin.deleteUser(user.user.id);
  }

  writeFileSync(join(DIR!, `results-${LABEL}.json`), JSON.stringify({ label: LABEL, mode: MODE, now: now.toISOString(), spend, report }, null, 2));
  console.log(`\nspend: ScrapeCreators ${spend.scrapecreators} credits · LurkAPI ${spend.lurkapi} credits · SocialData ${spend.socialdataTweets} posts (~$${(spend.socialdataTweets * 0.0002).toFixed(3)}) · new requests ${JSON.stringify(spend.requests)} · replayed ${spend.replayed}${spend.missing ? ` · NOT RECORDED ${spend.missing}` : ''}`);
  console.log(`results: ${join(DIR!, `results-${LABEL}.json`)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
