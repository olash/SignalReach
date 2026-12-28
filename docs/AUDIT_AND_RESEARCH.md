# SignalReach — Audit, Data-Provider Research & Recommendations

_Prepared 16 Dec 2026. Pricing comes from 2026 third-party comparison articles (links at the bottom). The vendors' own pricing pages could not be fetched from the build environment, so check them before you commit money._

---

> **Update, December 2026:** TwitterAPI.io shut down. X and LinkedIn now use ScrapeCreators (1 credit per search each, tested live), with Unipile as an option for LinkedIn. X search there returns ranked results rather than the newest, so X is marked beta. Scans also filter posts before scoring and skip paid searches that keep finding nothing (see `lib/pipeline/quality.ts` and `search_stats`).

## 1. What exists today

| Layer | What's there |
|---|---|
| Frontend | Next.js 16 (App Router) + Tailwind 3. Pages: landing, pricing, welcome (onboarding), dashboard (Kanban), signals, inbox, pipelines, settings. Every page is a client component and talks to Supabase directly with the anon key. |
| Backend | One Express file (`backend/server.js`) on Render (`signalreach.onrender.com`). It calls Apify actors for Reddit, X and LinkedIn, Gemini 2.5 Flash for keywords and drafts, and receives Lemon Squeezy webhooks. In-process `node-cron` runs the schedules. |
| Data | Supabase tables, inferred from the code: `users`, `workspaces`, `social_profiles`, `signals`. There are no migrations in the repo, so the schema and RLS rules can't be checked from here. |
| Tests | None. |
| Leftovers | `index.html` and `Dashboard.html` (static mockups), two near-identical `AuthContext.tsx` files, an empty `tsconfig.tsbuildinfo`. |

The frontend builds without errors (`next build` passes).

## 2. Critical issues (fix before anything else)

1. **A Supabase service-role key is public.** `.env.local.example` contains a real `service_role` JWT for project `gxcvlxvokaazsixdofzu`, and the repo is public. That key bypasses every RLS rule, so anyone who finds it can read, change or delete all your data. **Rotate it now** in the Supabase dashboard (Project Settings → API / JWT keys). Deleting the file isn't enough, because the key stays in git history.
2. **The cron secret is hardcoded in browser code.** `app/welcome/page.tsx` sends `Bearer signalreach_cron_99x!` to `/api/cron/scrape`. Anyone can read it in the JS bundle and trigger scrapes of *every* workspace, which spends your Apify credits.
3. **The AI endpoints have no authentication.** `/api/generate-keywords` and `/api/generate-draft` accept any caller. CORS only restricts browsers; `curl` gets through, so anyone can spend your Gemini quota.
4. **Paid tiers never get downgraded.** The Lemon Squeezy webhook handles `created` and `updated` but not `subscription_cancelled`, `expired` or `payment_failed`, so users keep paid tiers forever. Tiers are also picked by matching product names, which breaks if you rename a product.
5. **Users can probably upgrade themselves.** `subscription_tier` lives on `users`. If RLS lets users update their own row, which is common, anyone can set themselves to `agency` from the browser console. This needs checking.

## 3. Functional bugs and gaps

- **The schedules don't run reliably.** `node-cron` runs inside the web process, and Render's free/starter instances spin down when idle, so the cron jobs never fire.
- **Manual "sync" blocks for minutes.** `/api/scrape` waits for Apify actor runs to finish before responding (container cold-start plus the scrape), so requests time out.
- **Duplicates on every run.** Signals use `insert`, not `upsert` on `(workspace_id, platform, original_post_id)`.
- **No real intent scoring.** `intent_score` is hardcoded to `'Medium'`. Matching is plain substring search, so results are noisy ("hiring a designer" matches posts *from* designers looking for work).
- **The draft prompt is wrong for half your users.** It always says "pitch a freelance design or UX service", even for SaaS-founder workspaces. It also ignores the user's own product and offer.
- **"Where to listen" is mixed up with "my own handles".** The platforms to scrape come from `social_profiles` (the user's own accounts), and those have a unique `(user_id, platform)` constraint, so a second workspace can't have its own settings.
- **Keywords are stored as one comma-separated string.** That leaves no room for negative keywords, per-platform settings, subreddit filters or stats per keyword.
- **The pricing page isn't enforced.** Draft limits (15/250/1000), workspace limits (1/3/unlimited) and "hourly scraping" for Agency don't exist in code; the code actually runs Agency every 6 hours.
- **Apify output changes break parsing.** The fallbacks (`item.body || item.title`, `item.username || item.author`, `i.createdAt || i.created_at || i.parsedCreatedAt`) show the actor output schemas have already drifted.
- **The UI overlaps itself.** Keywords can be edited in both Pipelines and Settings. Dashboard, Signals and Inbox are three views of the same list. Mock drafts advertise "SignalReach" itself.

## 4. Is Apify the right choice? Research summary

**Short answer: no, not as the core data layer.** Apify is a marketplace of third-party scrapers that run as containers. That gives you:
- **Slow runs:** each call starts a container, so you wait tens of seconds to minutes.
- **Unstable output:** actor authors change schemas without notice, as your code already shows.
- **Hard-to-predict costs:** you pay compute per run plus per result, and LinkedIn starts one run per keyword.
- **A dependency on whoever maintains each actor.**

A dedicated API per platform is faster, cheaper and more predictable.

### Platform by platform (2026)

| Platform | Official route | Best practical option | Approx. cost | Risk notes |
|---|---|---|---|---|
| **X / Twitter** | X API pay-per-use (default since Feb 2026): ~**$0.005 per post read**. Recent search covers the last 7 days. | **TwitterAPI.io** (~$0.15 per 1k tweets) or **SocialData** (~$0.20 per 1k) | Example below | Third-party APIs are unofficial. Keep the official API as a fallback adapter. |
| **Reddit** | The Data API needs **explicit written approval for commercial use** (Responsible Builder Policy). There's no public rate card; ~$0.24 per 1k calls is a widely repeated third-party figure. | Apply for official access **now**, since approval takes weeks. Meanwhile use a third-party Reddit search API (e.g. **ScrapeCreators**). | Credit packs: about $1–2 per 1k credits | GummySearch **shut down in Nov 2025** after failing to get a commercial Reddit licence. Reddit is your biggest platform risk, so build it so the provider can be swapped. |
| **LinkedIn** | No public post-search API; the useful endpoints are partner-only. | **Unipile** (uses the customer's own connected LinkedIn account, ~€49/mo for 10 accounts) or **Bright Data** ($1.50 per 1k records, public data). | — | Proxycurl was **sued by LinkedIn and shut down (July 2025)**. Treat LinkedIn as a paid-tier "beta" add-on, or leave it out of v1. |
| **Hacker News** | Algolia HN Search API, **free**, supports date filters. | Same | $0 | Clean. Your target audience (founders, devs, buyers of tools) is there. |
| **Bluesky** | Public `searchPosts` API, **free**. | Same | $0 | Clean, and growing. |

**What the X difference costs.** Take one workspace with 10 keywords, searched 4 times a day, about 20 new posts per search: that's ~24,000 posts a month.
- Official X API: 24,000 × $0.005 = **~$120 per month per workspace**, which wipes out a $29 plan.
- TwitterAPI.io: 24,000 × $0.00015 = **~$3.60 per month**.

**Single-vendor alternative:** ScrapeCreators covers Reddit, X and LinkedIn with one key and one credit system. It's the simplest to integrate, but it costs more per X post than TwitterAPI.io, and it finds LinkedIn posts through Google search, so LinkedIn coverage is limited.

**What competitors charge** (useful for pricing): F5Bot is free to $49.99 (Reddit, HN, Lobsters). Syften is $29.95–$119.95 (15+ sources, alerts only, no lead workflow). Octolens is $159–$599 (includes LinkedIn and AI scoring). RedShip and Subreddit Signals start around $29. Your gap in the market is **AI-scored leads plus a reply workflow at Syften-level prices.**

### Recommendation

Build a **source-adapter layer**: one interface (`search(keywords, since) → NormalizedPost[]`) with one adapter per provider. That way you can switch providers per platform without touching the rest of the app:

- **X** → TwitterAPI.io (official X API as a fallback)
- **Reddit** → a third-party API now, official Reddit API once approved
- **Hacker News and Bluesky** → official free APIs (added to v1 at no cost)
- **LinkedIn** → Unipile or Bright Data behind a feature flag on paid plans
- A **mock adapter** with fixtures, so the whole app can be tested and demoed without spending credits

Run scraping as **background jobs** (Vercel Cron, Supabase `pg_cron` or Inngest), never inside a request, and add an **AI relevance and intent pass** before anything reaches the user's inbox.

## 5. Product improvements

1. **AI intent scoring with a reason.** Every post gets a 0–100 score, a category ("looking for a tool", "asking for recommendations", "complaining about a competitor", "hiring"…) and a one-line "why this matched". Low scores are hidden. This is the biggest quality improvement available.
2. **A workspace "offer profile".** Paste your website and AI extracts what you sell, who it's for and your tone. Drafts and scoring use it. That replaces the hardcoded "freelance UX" prompt.
3. **Negative keywords and community filters** (include or exclude subreddits).
4. **A Linear-style inbox.** List plus detail pane, keyboard triage (`j`/`k`, `e` to archive, `r` to reply), with the Kanban board as a second "Pipeline" view.
5. **Alerts.** A daily email digest plus instant Slack or Discord webhooks for high-intent posts.
6. **An outcome loop.** Mark replies as sent, conversations as positive, and deals as won or lost. Analytics then shows replies → conversations → wins per keyword and per platform, which is your ROI story at renewal time.
7. **Usage metering that matches the pricing page** (drafts, workspaces, scan frequency), plus an upgrade prompt when users hit a limit.
8. **Human-in-the-loop by design.** Never auto-post. Reddit and X ban automated promotional replies, and "we keep you safe" is a selling point.
9. **Agency features:** client workspaces, team seats, and per-client report export.
10. **Engineering hygiene:** SQL migrations in the repo, RLS policies, typed DB client, unit tests for adapters and scoring, Playwright end-to-end tests, CI on every push.

## 6. UI direction (from Mobbin references)

- **Inbox:** [Linear inbox](https://mobbin.com/screens/17c8ce50-57d6-4a36-aeba-700bcb563fc6) — dense list on the left, focused detail and reply composer on the right.
- **Listening feed:** [HubSpot Social → Listen](https://mobbin.com/screens/c396c797-2131-4b55-b314-f48bed28a8bd) and [Buffer Community](https://mobbin.com/screens/dc013ad3-aec6-4958-bfc2-183b67d2e2f2) — keyword and feed sidebar with a post list.
- **Analytics:** [AirOps Insights](https://mobbin.com/screens/b7160214-5dd5-4f6a-9ad6-b145f2009c84) and [Hootsuite Listening](https://mobbin.com/screens/80b51ed7-1273-46ed-b15a-0f6af9fab99a) — KPI cards over trend charts, with date and platform filters.
- **Onboarding:** [Productboard onboarding](https://mobbin.com/flows/54bce0a9-613c-4770-85e0-92c09b001e90) and [Air workspace creation](https://mobbin.com/flows/4a12588a-cbb2-461e-966f-6a0ac1dfb88e) — split screen, one question per step, chip selectors, a visible progress bar.

## Sources

- Reddit: [Responsible Builder Policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy) · [Prowlo – Reddit Data API terms 2026](https://prowlo.com/blog/reddit-data-api) · [Data365 – Reddit API pricing](https://data365.co/blog/reddit-api-pricing)
- X: [Postproxy – X API pricing 2026](https://postproxy.dev/blog/x-api-pricing-2026/) · [Sorsa – X API pricing 2026](https://api.sorsa.io/blog/twitter-api-pricing-2026) · [FetchLayer – Twitter scraper APIs](https://fetchlayer.dev/blog/best-twitter-scraper-apis-compared) · [DEV – cost to scrape 10k tweets](https://dev.to/twexapi/what-it-costs-to-scrape-10000-tweets-in-2026-from-050-to-50-3cpe) · [MesmerTools – API cost comparison](https://mesmer.tools/blog/social-media-api-cost-comparison-2026)
- LinkedIn: [Bright Data – Proxycurl alternatives](https://brightdata.com/blog/web-data/proxycurl-alternatives) · [Reduck – LinkedIn API alternatives](https://reduck.ai/use-cases/linkedin-api-alternatives) · [LinkFinder – Proxycurl shut down](https://linkfinderai.com/proxycurl-alternative)
- Market: [GummySearch closing](https://gummysearch.com/closing-time/) · [Xenti – Reddit monitoring pricing Nov 2026](https://xenti.app/blog/reddit-monitoring-tool-pricing-compared) · [Updately – Octolens alternatives](https://updately.ai/blog/octolens-alternatives-2026) · [Xpoz – unified social APIs](https://www.xpoz.ai/blog/comparisons/best-unified-social-media-apis-2026/)
