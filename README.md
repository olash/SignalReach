# SignalReach

SignalReach watches Reddit, X (beta), LinkedIn (beta), Hacker News, Bluesky and YouTube (beta) for people asking for what you sell. It scores each post's buying intent with AI and drafts a reply in your voice. You review the reply and post it yourself, then track the conversation through to won.

It is built for three kinds of seller, chosen at onboarding: **freelancers**, **agencies** (one workspace per client) and **SaaS** founders.

## Stack

- **Next.js 16** (App Router, server actions, `proxy.ts`) on **Vercel**
- **Supabase**: Postgres, Auth and Row Level Security. All schema lives in `supabase/migrations`.
- **Gemini** for scoring, drafting, offer extraction and keyword ideas. Without a key, deterministic heuristics take over.
- One **source adapter per platform** in `lib/sources`, each swappable:

  | Platform | Source |
  |---|---|
  | X | SocialData, with ScrapeCreators as the backup during SocialData outages |
  | Reddit | official API, or ScrapeCreators, with LurkAPI subreddit feeds as the backup during outages |
  | LinkedIn | ScrapeCreators, or Unipile |
  | Hacker News | Algolia |
  | Bluesky | AT Protocol |
  | YouTube comments (beta, opt-in) | LurkAPI |
  | Hiring signals (beta, Pro and Agency, on for new workspaces) | LurkAPI LinkedIn Jobs |
  | Company news (beta, Pro and Agency, opt-in) | LurkAPI Google News |

- **Creem** for billing (merchant of record, USD), **Resend** for the daily digest, and Slack or Discord webhooks for instant alerts.

Background on these choices, including why Apify was replaced, is in [`docs/AUDIT_AND_RESEARCH.md`](docs/AUDIT_AND_RESEARCH.md).

## Run it locally (demo mode, no paid keys)

```bash
npm install
npx supabase start            # needs Docker; prints the local URL and keys
cp .env.example .env.local    # paste the keys from `supabase start`; keep SIGNALREACH_DEMO_MODE=1
npm run dev                   # http://localhost:3000
```

Demo mode swaps every data source for a deterministic mock and uses heuristic AI. Sign-up, onboarding, scans, scoring, drafts, the pipeline and analytics all work end to end. To go live, set `SIGNALREACH_DEMO_MODE=0` and add the keys for the platforms you want. A platform turns on once its keys are present.

## How it works

1. **Onboarding:**
   - You choose a persona.
   - SignalReach reads your website. The fetch is guarded against SSRF.
   - It drafts an offer profile and suggests keywords.
   - It runs the first scan in the background.
2. **Scans:**
   - Supabase `pg_cron` calls `/api/cron/scan` every 15 minutes (works on Vercel Hobby). Automatic scans are paused until `NEXT_PUBLIC_AUTOMATIC_SCANS=on`; until then scans run from Scan now.
   - The route claims due workspaces with `FOR UPDATE SKIP LOCKED`.
   - For each workspace it fetches every enabled platform and keyword.
   - It filters by time window, keyword match, negative keywords and excluded communities.
   - It skips posts it already stored, scores the rest in batches, and upserts them.
   - Finally it sends alerts and schedules the next scan from the owner's plan.
3. **Inbox:** a keyboard-first triage view.

   | Key | Action |
   |---|---|
   | `j` / `k` | move |
   | `s` | save |
   | `e` | archive |
   | `r` | mark replied |
   | `d` | draft |
   | `o` | open the original post |
   | `/` | search |

   The AI composer writes replies that fit each platform's length limit and etiquette.
4. **Pipeline and analytics:**
   - The pipeline is a drag-and-drop board: saved → replied → in conversation → won or lost.
   - Analytics shows a daily signal chart, a funnel, a platform breakdown and keyword performance.

## Security model

- RLS is on for every table.
- **The browser can only:**
  - read its workspaces' data;
  - update a short list of columns (signal status and notes, workspace settings, profile name).
- **Server actions only:** anything that costs money or is plan-limited:
  - creating workspaces and keywords;
  - running scans;
  - generating drafts;
  - billing.

  These actions check membership before they use the service role.
- **Quotas:** enforced atomically in SQL (`consume_usage`).
- **Plan columns:** only the signed Creem webhook can change them.

## Testing

```bash
npm run lint && npm run typecheck
npm test                          # unit: adapters (against recorded API fixtures), matching, AI parsing, prompts, notify, billing
npm run test:integration          # against local Supabase: RLS, quotas, scan pipeline, cron, billing webhook, analytics
npm run test:e2e                  # Playwright, desktop + mobile, against `next dev` in demo mode
```

Integration tests read `.env.test`. Create it with the local Supabase URL and keys, plus `SIGNALREACH_DEMO_MODE=1`. GitHub Actions runs all of these on every push (`.github/workflows/ci.yml`).

## Deploying

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
