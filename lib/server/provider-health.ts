import { env } from '@/lib/env';
import { sendEmail } from '@/lib/notify';
import { fetchJson } from '@/lib/sources/http';
import type { AdminClient } from '@/lib/supabase/admin';

// Emails the operator (OPS_ALERT_EMAIL, else NEXT_PUBLIC_CONTACT_EMAIL) about the paid data
// providers, through Resend (RESEND_API_KEY):
//   - once a day, when a balance is below its floor (checkProviderBalances, from the daily cron);
//   - as soon as a scan finds a provider out of balance or refusing the key (notifyProviderProblem).
// Each warning goes out at most once a day (public.claim_ops_alert). The first daily check after
// email is set up sends a one-off "warnings are set up" email with the current balances.

type Db = AdminClient;
export type PaidProvider = 'scrapecreators' | 'socialdata' | 'lurkapi';

const PROVIDERS: Record<PaidProvider, { name: string; platforms: string; topUp: string; floor: number; perScan: number; unit: 'credits' | 'usd'; dailyMaxEnv: string }> = {
  // A scan used about 13 ScrapeCreators credits and $0.03 of SocialData in production.
  scrapecreators: { name: 'ScrapeCreators', platforms: 'Reddit and LinkedIn', topUp: 'https://scrapecreators.com', floor: 200, perScan: 13, unit: 'credits', dailyMaxEnv: 'SCRAPECREATORS_DAILY_MAX' },
  socialdata: { name: 'SocialData', platforms: 'X', topUp: 'https://socialdata.tools', floor: 2, perScan: 0.03, unit: 'usd', dailyMaxEnv: 'SOCIALDATA_DAILY_MAX' },
  // YouTube (up to 3 credits a keyword), hiring signals (1–3 a keyword) and company news (1 a scan).
  lurkapi: { name: 'LurkAPI', platforms: 'YouTube, hiring signals and company news', topUp: 'https://lurkapi.com', floor: 30, perScan: 10, unit: 'credits', dailyMaxEnv: 'LURKAPI_DAILY_MAX' },
};

/**
 * The platforms that stop when `provider` refuses the account. Reddit keeps going on its
 * LurkAPI backup while ScrapeCreators is out, so only LinkedIn stops.
 */
function pausedPlatforms(provider: PaidProvider): string {
  if (provider === 'scrapecreators' && env.lurkApiKey()) return 'LinkedIn';
  return PROVIDERS[provider].platforms;
}

export interface ProviderBalance {
  provider: PaidProvider;
  amount: number;
  low: boolean;
  /** Roughly how many scans the balance covers. */
  scansLeft: number;
}

const formatAmount = (provider: PaidProvider, amount: number) =>
  PROVIDERS[provider].unit === 'usd' ? `$${amount.toFixed(2)}` : `${Math.floor(amount).toLocaleString('en-US')} credits`;

/** Reads the balance of each configured paid provider. These calls are free. */
export async function readBalances(): Promise<{ balances: ProviderBalance[]; errors: string[] }> {
  const reads: Promise<ProviderBalance>[] = [];
  const scKey = env.scrapeCreatorsKey();
  if (scKey) {
    reads.push(
      fetchJson<{ creditCount?: number }>('https://api.scrapecreators.com/v1/credit-balance', { provider: 'scrapecreators', headers: { 'x-api-key': scKey }, retries: 1 }).then((d) =>
        balance('scrapecreators', Number(d.creditCount)),
      ),
    );
  }
  const sdKey = env.socialDataKey();
  if (sdKey) {
    reads.push(
      fetchJson<{ balance_usd?: number }>('https://api.socialdata.tools/user/balance', {
        provider: 'socialdata',
        headers: { authorization: `Bearer ${sdKey}`, accept: 'application/json' },
        retries: 1,
      }).then((d) => balance('socialdata', Number(d.balance_usd))),
    );
  }
  const lurkKey = env.lurkApiKey();
  if (lurkKey) {
    reads.push(
      fetchJson<{ credits_remaining?: number }>('https://api.lurkapi.com/v1/account/credit-balance', { provider: 'lurkapi', headers: { 'x-api-key': lurkKey }, retries: 1 }).then((d) =>
        balance('lurkapi', Number(d.credits_remaining)),
      ),
    );
  }
  const settled = await Promise.allSettled(reads);
  return {
    balances: settled.filter((r): r is PromiseFulfilledResult<ProviderBalance> => r.status === 'fulfilled').map((r) => r.value),
    errors: settled.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map((r) => (r.reason as Error).message),
  };
}

function balance(provider: PaidProvider, amount: number): ProviderBalance {
  if (!Number.isFinite(amount)) throw new Error(`${PROVIDERS[provider].name} returned no balance`);
  const p = PROVIDERS[provider];
  return { provider, amount, low: amount < p.floor, scansLeft: Math.floor(amount / p.perScan) };
}

/** True when alert `key` wasn't sent within `every`; marks it sent. */
async function claim(db: Db, key: string, every: string): Promise<boolean> {
  const { data, error } = await db.rpc('claim_ops_alert', { p_key: key, p_every: every });
  if (error) {
    console.error('[ops] could not record alert', key, error.message);
    return false;
  }
  return data === true;
}

/** Sends, and forgets the claim when sending fails so the next run tries again. */
async function send(db: Db, keys: string[], to: string, subject: string, html: string): Promise<boolean> {
  try {
    if (await sendEmail(to, subject, html)) return true;
  } catch (err) {
    console.error('[ops] email failed', subject, (err as Error).message);
  }
  await Promise.all(keys.map((key) => db.rpc('release_ops_alert', { p_key: key })));
  return false;
}

const wrap = (body: string) => `<div style="font:14px/1.6 system-ui;color:#111827;max-width:560px">${body}<p style="color:#6b7280;font-size:12px;margin-top:24px">Sent by SignalReach to its operator. Thresholds: ScrapeCreators under ${PROVIDERS.scrapecreators.floor} credits, SocialData under $${PROVIDERS.socialdata.floor}, LurkAPI under ${PROVIDERS.lurkapi.floor} credits.</p></div>`;

const balanceList = (balances: ProviderBalance[]) =>
  `<ul>${balances
    .map((b) => {
      const p = PROVIDERS[b.provider];
      return `<li><b>${p.name}</b> (${p.platforms}): ${formatAmount(b.provider, b.amount)}, about ${b.scansLeft.toLocaleString('en-US')} scans${b.low ? ` — <b style="color:#b91c1c">low</b>, <a href="${p.topUp}">top up</a>` : ''}</li>`;
    })
    .join('')}</ul>`;

export type BalanceCheck =
  | { skipped: string }
  | { balances: { provider: PaidProvider; amount: number; low: boolean }[]; emailed: 'set-up' | 'low' | null; errors: string[] };

/** The daily check: warns about low balances, at most once a day per provider. */
export async function checkProviderBalances(db: Db): Promise<BalanceCheck> {
  if (!env.resendApiKey()) return { skipped: 'RESEND_API_KEY not set' };
  const to = env.opsAlertEmail();
  if (!to) return { skipped: 'No OPS_ALERT_EMAIL or NEXT_PUBLIC_CONTACT_EMAIL' };
  const { balances, errors } = await readBalances();
  const summary = balances.map(({ provider, amount, low }) => ({ provider, amount, low }));
  if (!balances.length) return { balances: summary, emailed: null, errors };

  const low = balances.filter((b) => b.low);
  const lowKeys: string[] = [];
  for (const b of low) if (await claim(db, `balance-low:${b.provider}`, '24 hours')) lowKeys.push(`balance-low:${b.provider}`);

  if (await claim(db, 'balance-setup', '100 years')) {
    const ok = await send(
      db,
      ['balance-setup', ...lowKeys],
      to,
      low.length ? `SignalReach: balance warnings are set up (${low.map((b) => PROVIDERS[b.provider].name).join(' and ')} low)` : 'SignalReach: balance warnings are set up',
      wrap(`<p>SignalReach will email you here when a data provider runs low or out. Current balances:</p>${balanceList(balances)}`),
    );
    return { balances: summary, emailed: ok ? 'set-up' : null, errors };
  }
  if (!lowKeys.length) return { balances: summary, emailed: null, errors };
  const names = low.map((b) => PROVIDERS[b.provider].name).join(' and ');
  const ok = await send(
    db,
    lowKeys,
    to,
    `SignalReach: ${names} ${low.length > 1 ? 'are' : 'is'} running low`,
    wrap(`<p>Top up before it runs out: searches on a provider with no balance stop until it's topped up.</p>${balanceList(balances)}`),
  );
  return { balances: summary, emailed: ok ? 'low' : null, errors };
}

/** Daily ceilings on paid requests per provider (SCRAPECREATORS_DAILY_MAX, SOCIALDATA_DAILY_MAX, LURKAPI_DAILY_MAX). */
export function dailyCap(provider: string): number | null {
  if (provider === 'scrapecreators') return env.scrapeCreatorsDailyMax();
  if (provider === 'socialdata') return env.socialDataDailyMax();
  if (provider === 'lurkapi') return env.lurkApiDailyMax();
  return null;
}

/** `provider` reached its daily spend cap: searches on it stop until midnight UTC. Emails at most daily. */
export async function notifyProviderCap(db: Db, provider: string): Promise<boolean> {
  if (!(provider in PROVIDERS) || !env.resendApiKey()) return false;
  const to = env.opsAlertEmail();
  if (!to) return false;
  const key = `spend-cap:${provider}`;
  if (!(await claim(db, key, '20 hours'))) return false;
  const p = PROVIDERS[provider as PaidProvider];
  const cap = dailyCap(provider) ?? 0;
  const envName = p.dailyMaxEnv;
  return send(
    db,
    [key],
    to,
    `SignalReach: ${p.name} reached its daily limit — ${p.platforms} searches paused until midnight UTC`,
    wrap(
      `<p>SignalReach made ${cap.toLocaleString('en-US')} paid requests to <b>${p.name}</b> today, its daily ceiling, so scans skip ${p.platforms} until midnight UTC. The ceiling stops a bug or abuse from draining the balance overnight.</p><p>If this is normal growth, raise <code>${envName}</code> in Vercel and redeploy. If it isn't, look at which workspaces scanned most today.</p>`,
    ),
  );
}

/** A scan found `provider` out of balance (402) or refusing the key (401/403): email at once, at most daily. */
export async function notifyProviderProblem(db: Db, provider: string, status: number): Promise<boolean> {
  if (!(provider in PROVIDERS) || !env.resendApiKey()) return false;
  const to = env.opsAlertEmail();
  if (!to) return false;
  const p = PROVIDERS[provider as PaidProvider];
  const paused = pausedPlatforms(provider as PaidProvider);
  const backupNote = paused !== p.platforms ? ' Reddit searches use the LurkAPI backup meanwhile: it reads the newest posts of the buyers’ communities.' : '';
  const reason = status === 402 ? 'balance' : 'key';
  const key = `problem:${provider}:${reason}`;
  if (!(await claim(db, key, '24 hours'))) return false;
  const what = reason === 'balance' ? `is out of balance` : `refused the API key (${status})`;
  const fix =
    reason === 'balance'
      ? `<a href="${p.topUp}">Top up ${p.name}</a>. Searches resume on the next scan.`
      : `Check the key in Vercel (Settings → Environment Variables), then redeploy.`;
  return send(
    db,
    [key],
    to,
    `SignalReach: ${p.name} ${what} — ${paused} searches are paused`,
    wrap(
      `<p><b>${p.name} ${what}</b>, so scans are skipping ${paused} searches. Users' searches on it aren't counted against their allowance${backupNote ? '.' : ', and no other provider is charged instead.'}${backupNote}</p><p>${fix}</p>`,
    ),
  );
}

/** A scan found `primary` down and used `backup` for the rest of it. Emails at most daily. */
export async function notifyBackupUsed(db: Db, primary: string, backup: string): Promise<boolean> {
  if (!(primary in PROVIDERS) || !env.resendApiKey()) return false;
  const to = env.opsAlertEmail();
  if (!to) return false;
  const key = `backup:${primary}`;
  if (!(await claim(db, key, '24 hours'))) return false;
  const p = PROVIDERS[primary as PaidProvider];
  const b = PROVIDERS[backup as PaidProvider]?.name ?? backup;
  return send(
    db,
    [key],
    to,
    `SignalReach: ${p.name} was down — scans used ${b} instead`,
    wrap(
      `<p>A scan couldn't reach <b>${p.name}</b> after retrying (server errors or timeouts), so it used <b>${b}</b>, the backup, for the rest of that scan. Each new scan tries ${p.name} first again, so nothing needs doing unless this keeps happening.</p><p>The backup is charged only while ${p.name} is down.</p>`,
    ),
  );
}

/**
 * Once a week: paid requests and cache savings per provider, and new leads per platform, so the
 * operator can see where credits turn into leads. Totals only; no customer keywords or posts.
 */
export async function sendUsageSummary(db: Db): Promise<boolean> {
  if (!env.resendApiKey()) return false;
  const to = env.opsAlertEmail();
  if (!to) return false;
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [{ data: spend }, { data: runs }] = await Promise.all([
    db.rpc('provider_spend_since', { p_from: since.toISOString().slice(0, 10) }),
    db.from('scan_runs').select('by_platform').gte('created_at', since.toISOString()).limit(5000),
  ]);
  if (!spend?.length && !runs?.length) return false;
  if (!(await claim(db, 'usage-summary', '6 days 20 hours'))) return false;

  const leads = new Map<string, { fetched: number; inserted: number }>();
  for (const r of runs ?? []) {
    for (const [platform, f] of Object.entries((r.by_platform ?? {}) as Record<string, { fetched?: number; inserted?: number }>)) {
      const t = leads.get(platform) ?? { fetched: 0, inserted: 0 };
      t.fetched += f.fetched ?? 0;
      t.inserted += f.inserted ?? 0;
      leads.set(platform, t);
    }
  }
  const spendRows = (spend ?? [])
    .map((s) => {
      const name = PROVIDERS[s.provider as PaidProvider]?.name ?? s.provider;
      const total = Number(s.spent) + Number(s.cached);
      const saved = total ? Math.round((Number(s.cached) / total) * 100) : 0;
      return `<li><b>${name}</b>: ${Number(s.spent).toLocaleString('en-US')} paid requests, ${Number(s.cached).toLocaleString('en-US')} answered from the cache (${saved}% saved)</li>`;
    })
    .join('');
  const leadRows = [...leads]
    .sort((a, b) => b[1].inserted - a[1].inserted)
    .map(([platform, t]) => `<li><b>${platform}</b>: ${t.inserted.toLocaleString('en-US')} new leads from ${t.fetched.toLocaleString('en-US')} posts read</li>`)
    .join('');
  return send(
    db,
    ['usage-summary'],
    to,
    'SignalReach: this week’s searches and leads',
    wrap(
      `<p>The last 7 days, across all workspaces (${(runs ?? []).length.toLocaleString('en-US')} scans).</p><p><b>Data providers</b></p><ul>${spendRows || '<li>No paid requests.</li>'}</ul><p><b>Leads by platform</b></p><ul>${leadRows || '<li>No scans.</li>'}</ul>`,
    ),
  );
}
