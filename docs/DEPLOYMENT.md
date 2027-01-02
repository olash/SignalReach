# Deploying SignalReach

The target is **Vercel** for the app plus a fresh **Supabase** project for data. The setup takes about 30 minutes.

## 0. Security checklist (do this first)

- **Rotate the old Supabase project's keys.** An earlier version of this repo committed a Supabase `service_role` key in `.env.local.example`. The file is gone, but the key remains in git history. Rotate it in that project's API settings, or delete the old project.
- Never commit `.env*` files. Only `.env.example`, which holds placeholders, belongs in git.

## 1. Supabase

1. Create a new project. The schema in `supabase/migrations` replaces the old one, so start fresh.
2. Push the schema:

   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```

3. Under **Authentication → URL configuration**:
   - set **Site URL** to `https://your-domain.com`;
   - add `https://your-domain.com/**` to the redirect URLs (the callback carries a `?next=` path).
4. Under **Authentication → Emails**, set up a custom SMTP provider (Resend works). Until you do, Supabase only sends sign-up and password emails to members of your Supabase organization, and only a few per hour, so nobody else can sign up.
5. Optional: enable **Google** under Auth providers and set `NEXT_PUBLIC_AUTH_GOOGLE=1`.
6. Copy these values from **Project settings → API keys**:
   - the project URL;
   - the **publishable** key;
   - the **secret** key.

## 2. Vercel

1. Import the GitHub repo. The framework preset is Next.js.
2. Add every variable from `.env.example`:
   - Set `SIGNALREACH_DEMO_MODE=0` in production.
   - Generate `CRON_SECRET` with `openssl rand -hex 32`.
   - Set `NEXT_PUBLIC_SITE_URL` to your production URL.
3. Keep functions next to the database. `vercel.json` pins them to `dub1` (Dublin) because the Supabase project is in `eu-west-1`. If your project is in another region, change this to the [nearest Vercel region](https://vercel.com/docs/regions).
4. Deploy. Scheduling works on every Vercel plan, including Hobby (which only allows daily cron jobs):

   | What | Where | Schedule | Purpose |
   |---|---|---|---|
   | Scan trigger | Supabase `pg_cron` (migration `20261216100000_scan_scheduler.sql`) | every 15 minutes | Calls `/api/cron/scan`, which scans due workspaces: Free every 3 days, and Pro and Agency daily once the workspace switches on Settings → Automatic scans (off by default). |
   | `/api/cron/scan` | `vercel.json` | daily, 06:00 UTC | Safety net if the database trigger isn't configured |
   | `/api/cron/digest` | `vercel.json` | daily, 08:00 UTC | Balance warnings to the operator, then the users' email digest |

   **Who scans on their own** (`automaticScans` and `scanIntervalMinutes` in `lib/plans.ts`; `claim_due_workspaces` applies the same rule): Free workspaces every 3 days, always; Pro and Agency daily, only when an admin turns on Settings → Automatic scans (`workspaces.auto_scan`, off by default). Scan now works on every plan (counted against its monthly scans), and every workspace gets one scan when it's created. Each automatic scan reserves searches from the owner's monthly allowance like any other, so a workspace stops scanning when its allowance runs out.

   **Emergency off switch:** set `NEXT_PUBLIC_AUTOMATIC_SCANS=off` in Vercel and redeploy. Both schedulers keep calling `/api/cron/scan`, which then claims nothing and returns `"paused": true`; Scan now still works, and the app's copy says automatic scans are paused.

   The database trigger stays off until you give it your site URL and `CRON_SECRET`. Run this once in the Supabase SQL editor:

   ```sql
   select vault.create_secret('https://your-domain.com', 'signalreach_site_url');
   select vault.create_secret('<your CRON_SECRET>', 'signalreach_cron_secret');
   ```

   On Vercel Pro you can instead set the scan entry in `vercel.json` to `*/15 * * * *` and skip the Vault secrets.

### Custom domain

1. Add the domain in Vercel → Project → Domains. Then either point the registrar's nameservers at Vercel (`ns1.vercel-dns.com`, `ns2.vercel-dns.com`), or add the A and CNAME records Vercel shows.
2. In Supabase → Authentication → URL Configuration:
   - set **Site URL** to the new address;
   - add `https://<new address>/**` to **Redirect URLs**. Sign-up, magic links and Google sign-in return to the address the visitor is on, and Supabase refuses any address not on this list.
3. Set `NEXT_PUBLIC_SITE_URL` to the new address and redeploy. Page requests to the production `*.vercel.app` address then redirect to it (`lib/site.ts`). `/api/` and `/auth/` requests don't redirect, so schedulers, webhooks and sign-in links already sent keep working.
4. Point the database scheduler at it:

   ```sql
   select vault.update_secret(id, 'https://<new address>') from vault.secrets where name = 'signalreach_site_url';
   ```

## 3. AI

Create a Gemini API key in Google AI Studio and set `GEMINI_API_KEY`.

| Variable | Default |
|---|---|
| `GEMINI_MODEL` (reply drafts) | `gemini-3.5-flash-lite` |
| `GEMINI_SCORING_MODEL` (post scoring) | `gemini-3.1-flash-lite` |

Both defaults are Flash-Lite models, Gemini's cheapest, and both have a free tier. Free-tier quotas are counted per model, so using two models doubles the free daily allowance. On the free tier Google may use prompts to improve its products; turning on billing stops that.

If Gemini errors on a batch, that batch falls back to heuristic scoring, so a scan never loses posts.

## 4. Data sources

Each platform turns on once its keys are present. The Listening page shows platforms with no keys as "not connected".

| Platform | What to do | Rough cost |
|---|---|---|
| Hacker News | Nothing: the Algolia API is free. | Free |
| Bluesky | Create a dedicated account, then **Settings → App passwords**. Set `BLUESKY_IDENTIFIER` and `BLUESKY_APP_PASSWORD`. | Free |
| X / Twitter | Sign up at socialdata.tools, add a balance and set `SOCIALDATA_API_KEY`. Its search returns the newest posts first, about 20 per page. Each keyword runs the exact buyer phrases and, for service businesses, a wide search (its terms with any asking word, minus job ads), each reading pages back to the start of the window, at most 3. Without it, X uses ScrapeCreators, whose search returns about 10 ranked, mostly older posts (about 3 a week old or newer per credit, against about 7 per SocialData page). With both keys, ScrapeCreators steps in only while SocialData is down (5xx, timeouts), and for the rest of that scan. When SocialData is out of balance or refuses the key, X searches are paused instead, cost nothing, and the operator is emailed (section 6). Pages SocialData already returned are kept when a later page fails. | SocialData: about $0.20 per 1,000 posts (~$0.004 a page). ScrapeCreators fallback: 1 credit per search |
| Reddit | Apply for commercial Data API access (Reddit's Responsible Builder Policy). Until you're approved, use ScrapeCreators (`SCRAPECREATORS_API_KEY`). When both are set, the official API wins. Each keyword runs two searches, newest first: its buyer phrases in post titles site-wide, and inside the communities its search plan picked. A full page (25 posts) still inside the window has more behind it, so the search reads on: up to 3 pages on a first scan, 2 later. Service businesses also read the newest "[Hiring]" posts of gig boards (r/forhire, r/freelance_forhire, r/slavelabour and any trade board the plan picked) once a scan. | ScrapeCreators: 1 credit per page, usually 2 per keyword (~$1.90 per 1k credits) |
| LinkedIn (beta) | The same `SCRAPECREATORS_API_KEY` turns it on. ScrapeCreators finds public posts through Google's index, so they arrive late: in December 2026 tests the median post was about two weeks old. Each search is one exact buyer phrase, rotated each scan (2 on the first scan); a search with no results costs nothing and doesn't count against the allowance. For direct, newest-first search, connect a LinkedIn account in Unipile and set `UNIPILE_DSN`, `UNIPILE_API_KEY` and `UNIPILE_ACCOUNT_ID` (Unipile wins when both are set). | ScrapeCreators: 1 credit per search. Unipile: ~€49/mo |

| YouTube, hiring signals and company news (beta) | Sign up at lurkapi.com and set `LURKAPI_API_KEY` (1 credit a request). The same key is the Reddit backup: when ScrapeCreators is down, out of balance or refuses its key, Reddit reads up to 7 subreddit feeds a scan from LurkAPI and you get one email a day saying so; while ScrapeCreators works, LurkAPI is never called for Reddit. **YouTube** (every plan): one video search a scan, keywords in turn, and the newest comments under the 2 fitting videos with 1,000+ views (3 credits). **Hiring signals** (Pro and Agency): one LinkedIn Jobs search a scan for each of up to 3 job titles from the search plan (plans made before plans had job titles take them from the keywords' terms, one per keyword in turn), in turn (contract roles for freelancers), plus details for at most 3 listings that pass the free checks (staffing firms, and for agencies other agencies, are dropped before anything is paid for): about 4–9 credits. **Company news** (Pro and Agency): one Google News search a scan for funding news about the kind of company that buys (1 credit). New Pro and Agency workspaces start with hiring signals on and the other two off; each workspace can switch any of them in Listening. | About 5–13 credits a scan with all three on |

Reddit, X and LinkedIn were tested live in December 2026 with `npm run eval:leads` (see below). The LurkAPI sources were tested on 1 January 2027: hiring signals found contract roles a freelancer could take (after the staffing-firm filter, 2 strong leads from 47 listings); company news found recently funded startups in the ideal customer's sector; YouTube comments found no buyer requests in 24 comments under comparison and "how to hire" videos, so it stays a beta at one search a scan.

**How searching works.** When a workspace's keywords or offer change, one AI call builds a *search plan*: for each keyword, the 2–4 short phrases buyers actually write ("ux designer", "ai notetaker"), plus, for software, the products people switch from, and the subreddits where these buyers ask. Every platform searches with queries written for its own search engine, newest first. The first scan looks back as far as a lead stays worth answering (freelancer 14 days, agency 21, software 30); later scans search from the last one but keep any post not seen before within that age. The Listening page shows each keyword's plan.

**Cost per scan.** With 5 keywords, a first scan uses about 15–25 ScrapeCreators credits on Reddit (more on busy topics) and up to 10 on LinkedIn (searches with no results are free), plus up to 30 SocialData pages (about $0.12); a later daily scan about 11 Reddit credits, up to 5 LinkedIn and 10–20 SocialData pages (about $0.03). Hacker News and Bluesky are free.

Every plan has the five social platforms and YouTube; Pro and Agency add hiring signals and company news. What limits spend is a monthly allowance of paid searches per account (`searchesPerMonth` in `lib/plans.ts`; one search is one paid request, a page of results): Free 300, Pro 3,000, Agency 15,000. A scan reserves the most its searches could use and gives back what they didn't. Once it is used up, Reddit, X and LinkedIn pause until the 1st (UTC) and the scan log says so; Hacker News and Bluesky keep running. Scheduled scans also skip searches that keep finding nothing, so most accounts stay well under it. At the $47 pack price (~$1.88 per 1,000 credits) a Free account costs at most about $0.56 a month, Pro $5.64 and Agency $28.

**Measuring lead quality.** `npm run eval:leads` runs the real scan for a few reference workspace profiles against live sources and a *local* Supabase (it refuses any other), then prints each platform's funnel: fetched, set aside and why, scored, inbox, median age, and credits spent. Provider responses are recorded, so `EVAL_MODE=replay` re-runs a tuning change for free. Keep the profiles and results out of the repo (`EVAL_DIR` points at a folder of your own); the header of `scripts/eval-leads.ts` lists the options.

## 5. Billing (Creem)

Creem is the merchant of record: it charges in USD, collects sales tax and VAT, sends invoices and runs the customer portal. The app calls Creem's REST API directly (`lib/billing/creem.ts`); there is no SDK dependency.

1. Create two monthly subscription products in USD: **SignalReach Pro $29** and **SignalReach Agency $79**. Put their ids in `CREEM_PRODUCT_PRO` and `CREEM_PRODUCT_AGENCY`.
2. Create an API key (Developers → API keys) and put it in `CREEM_API_KEY`.
   - In the store's billing settings, set cancellations to take effect **at the end of the billing period**. The Billing page's own **Cancel plan** button always cancels that way, but the cancel button in Creem's customer portal follows this setting, and the pricing page promises customers keep what they paid for.
3. Add a webhook endpoint (Developers → Webhooks):
   - URL: `https://your-domain.com/api/webhooks/creem`
   - Events: `checkout.completed`, and `subscription.active`, `.paid`, `.update`, `.trialing`, `.scheduled_cancel`, `.canceled`, `.expired`, `.past_due`, `.unpaid` and `.paused`
   - Put the endpoint's signing secret in `CREEM_WEBHOOK_SECRET`. Both of Creem's signature formats are accepted: Standard Webhooks headers and the older `creem-signature` header.
4. How it works:
   - Checkout puts the user's id in `metadata.user_id` and `request_id`, so the webhook finds the user without matching emails. It falls back to the stored subscription id, then the customer id, then the email.
   - Each event carries the whole subscription, and the handler keeps the newest one (by `updated_at`), so late or repeated deliveries are harmless.
   - **Cancel plan** on the Billing page cancels at the end of the period (`scheduled_cancel`): the plan stays until then and nothing more is charged. **Resume** takes it back. `canceled` and `expired` end the plan.
   - Anyone who already pays switches plan on the Billing page, which moves the same subscription to the other product with proration, so no one pays for two subscriptions. The card and invoices are in Creem's portal (**Manage subscription**).
   - Creem signs deliveries with the `creem-signature` header today; the handler also accepts Standard Webhooks headers in case that changes.
5. To test without real money, switch the Creem dashboard to test mode, create the same products and webhook there, set `CREEM_ENVIRONMENT=test` with a test-mode key, and pay with the test card 4111 1111 1111 1111 (any future expiry, any CVC). Test mode has its own billing settings, so set the cancellation timing there too.

## 6. Email digest and alerts

- **Resend:** set `RESEND_API_KEY` and `EMAIL_FROM`.
  - Without a domain of your own, use `EMAIL_FROM=SignalReach <onboarding@resend.dev>`. Resend then delivers only to the address of the Resend account: enough for the balance warnings below, but not the users' daily digest.
  - For the digest, verify a domain you own in Resend and send from it (a `*.vercel.app` address can't be verified).
- **Balance warnings (to you):** sent to `OPS_ALERT_EMAIL`, or `NEXT_PUBLIC_CONTACT_EMAIL` when unset (`lib/server/provider-health.ts`).
  - Daily at 08:00 UTC, when ScrapeCreators is under 200 credits, SocialData under $2 or LurkAPI under 30 credits. The first run after email is set up sends a one-off "warnings are set up" email with both balances.
  - At once, when a scan finds a provider out of balance (402) or refusing its key (401/403). Its searches are paused until it's fixed, and nothing is charged to users' allowances.
  - Each warning goes out at most once a day (`claim_ops_alert`). To get the set-up email now, press Run on the digest job in Vercel → Settings → Cron Jobs.
- **Slack or Discord alerts:** each workspace sets its own webhook in Settings → Notifications (Pro and Agency).

## 7. Smoke test after deploy

1. Sign up, then onboard with your real website. Analysing the site should fill in the offer profile.
2. Check **Listening → Recent scans**. The first scan should show fetched and matched counts with no errors.
3. In the inbox, open a signal, generate a draft, then save it and mark it replied.
4. Call the cron route once by hand. It should return JSON with `claimed` (and `"paused": true` if `NEXT_PUBLIC_AUTOMATIC_SCANS` is `off`):

   ```bash
   curl -H "Authorization: Bearer $CRON_SECRET" https://your-domain.com/api/cron/scan
   ```
