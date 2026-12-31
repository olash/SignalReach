import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkProviderBalances, notifyProviderProblem } from '@/lib/server/provider-health';

/** Stands in for public.claim_ops_alert / release_ops_alert, with a clock the test can move. */
function fakeDb() {
  let now = 0;
  const sent = new Map<string, number>();
  const ms = (every: string) => (every === '24 hours' ? 86_400_000 : Infinity);
  const db = {
    rpc: vi.fn(async (name: string, args: { p_key: string; p_every?: string }) => {
      if (name === 'release_ops_alert') {
        sent.delete(args.p_key);
        return { data: null, error: null };
      }
      const last = sent.get(args.p_key);
      if (last !== undefined && now - last < ms(args.p_every!)) return { data: false, error: null };
      sent.set(args.p_key, now);
      return { data: true, error: null };
    }),
    advanceHours: (h: number) => {
      now += h * 3_600_000;
    },
  };
  return db;
}

describe('provider balance warnings', () => {
  let balances: { credits: number; usd: number };
  let emails: { to: string; subject: string; html: string }[];
  let emailStatus: number;
  beforeEach(() => {
    balances = { credits: 886, usd: 9.77 };
    emails = [];
    emailStatus = 200;
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('SCRAPECREATORS_API_KEY', 'sc');
    vi.stubEnv('SOCIALDATA_API_KEY', 'sd');
    vi.stubEnv('OPS_ALERT_EMAIL', 'ops@example.com');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
        if (url.includes('scrapecreators.com/v1/credit-balance')) return json({ success: true, creditCount: balances.credits });
        if (url.includes('socialdata.tools/user/balance')) return json({ balance_usd: balances.usd });
        if (url.includes('api.resend.com/emails')) {
          if (emailStatus !== 200) return json({ message: 'nope' }, emailStatus);
          emails.push(JSON.parse(String(init!.body)));
          return json({ id: 'e1' });
        }
        throw new Error(`unexpected request ${url}`);
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const db = () => fakeDb() as unknown as Parameters<typeof checkProviderBalances>[0] & ReturnType<typeof fakeDb>;

  it('does nothing without an email key', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    expect(await checkProviderBalances(db())).toEqual({ skipped: 'RESEND_API_KEY not set' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('confirms the set-up once, then stays quiet while balances are healthy', async () => {
    const d = db();
    expect(await checkProviderBalances(d)).toMatchObject({ emailed: 'set-up', balances: [{ provider: 'scrapecreators', amount: 886, low: false }, { provider: 'socialdata', amount: 9.77, low: false }] });
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'ops@example.com', subject: 'SignalReach: balance warnings are set up' });
    expect(emails[0].html).toContain('886 credits');
    expect(emails[0].html).toContain('$9.77');
    d.advanceHours(25);
    expect(await checkProviderBalances(d)).toMatchObject({ emailed: null });
    expect(emails).toHaveLength(1);
  });

  it('warns about a low balance at most once a day', async () => {
    const d = db();
    await checkProviderBalances(d);
    balances.usd = 1.5;
    d.advanceHours(1);
    expect(await checkProviderBalances(d)).toMatchObject({ emailed: 'low' });
    expect(emails.at(-1)!.subject).toBe('SignalReach: SocialData is running low');
    expect(emails.at(-1)!.html).toContain('about 50 scans');
    d.advanceHours(5);
    expect(await checkProviderBalances(d)).toMatchObject({ emailed: null });
    d.advanceHours(20);
    expect(await checkProviderBalances(d)).toMatchObject({ emailed: 'low' });
    expect(emails).toHaveLength(3);
  });

  it('tries again next time when the email fails to send', async () => {
    const d = db();
    emailStatus = 500;
    expect(await checkProviderBalances(d)).toMatchObject({ emailed: null });
    emailStatus = 200;
    expect(await checkProviderBalances(d)).toMatchObject({ emailed: 'set-up' });
  });

  it('emails at once when a scan finds a provider out of balance, at most once a day', async () => {
    const d = db();
    expect(await notifyProviderProblem(d, 'socialdata', 402)).toBe(true);
    expect(emails[0].subject).toBe('SignalReach: SocialData is out of balance — X searches are paused');
    expect(await notifyProviderProblem(d, 'socialdata', 402)).toBe(false);
    // A refused key is a different problem.
    expect(await notifyProviderProblem(d, 'scrapecreators', 401)).toBe(true);
    expect(emails[1].subject).toBe('SignalReach: ScrapeCreators refused the API key (401) — Reddit and LinkedIn searches are paused');
    // Free sources have nothing to top up.
    expect(await notifyProviderProblem(d, 'bluesky', 401)).toBe(false);
    expect(emails).toHaveLength(2);
  });
});
