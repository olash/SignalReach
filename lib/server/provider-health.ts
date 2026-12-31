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
export type PaidProvider = 'scrapecreators' | 'socialdata';

const PROVIDERS: Record<PaidProvider, { name: string; platforms: string; topUp: string; floor: number; perScan: number; unit: 'credits' | 'usd' }> = {
  // A scan used about 13 ScrapeCreators credits and $0.03 of SocialData in production.
  scrapecreators: { name: 'ScrapeCreators', platforms: 'Reddit and LinkedIn', topUp: 'https://scrapecreators.com', floor: 200, perScan: 13, unit: 'credits' },
  socialdata: { name: 'SocialData', platforms: 'X', topUp: 'https://socialdata.tools', floor: 2, perScan: 0.03, unit: 'usd' },
};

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

const wrap = (body: string) => `<div style="font:14px/1.6 system-ui;color:#111827;max-width:560px">${body}<p style="color:#6b7280;font-size:12px;margin-top:24px">Sent by SignalReach to its operator. Thresholds: ScrapeCreators under ${PROVIDERS.scrapecreators.floor} credits, SocialData under $${PROVIDERS.socialdata.floor}.</p></div>`;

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

/** A scan found `provider` out of balance (402) or refusing the key (401/403): email at once, at most daily. */
export async function notifyProviderProblem(db: Db, provider: string, status: number): Promise<boolean> {
  if (!(provider in PROVIDERS) || !env.resendApiKey()) return false;
  const to = env.opsAlertEmail();
  if (!to) return false;
  const p = PROVIDERS[provider as PaidProvider];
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
    `SignalReach: ${p.name} ${what} — ${p.platforms} searches are paused`,
    wrap(`<p><b>${p.name} ${what}</b>, so scans are skipping ${p.platforms} searches. Users' searches on it aren't counted against their allowance, and no other provider is charged instead.</p><p>${fix}</p>`),
  );
}
