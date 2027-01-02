import { describe, expect, it, vi, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { isCommunityExcluded, isExcluded, keywordMatches, matchedKeywords } from '@/lib/pipeline/matching';
import { scanWindowStart } from '@/lib/pipeline/scan';
import { automaticScans, describeInterval, effectivePlan, PLANS, planLimits, scansAutomatically } from '@/lib/plans';
import { cancelAtPeriodEnd, changePlan, creemSubscription, planForProduct, resumeSubscription, planStatus, profileUpdateFromSubscription, shouldApply, verifyWebhook, type CreemSubscription } from '@/lib/billing/creem';
import { assertPublicHost, extractText, fetchSiteText, isPrivateIp, normalizeUrl, type Resolver } from '@/lib/web/fetch-site';
import { safeNext } from '@/lib/safe-next';
import { canonicalRedirect } from '@/lib/site';
import { buildChatAlert, buildDigestEmail } from '@/lib/notify';
import { chunk, mapWithConcurrency, timeAgo, truncate } from '@/lib/utils';

afterEach(() => vi.unstubAllEnvs());

describe('keyword matching', () => {
  it('matches exact phrases and the subject words close together', () => {
    expect(keywordMatches('Can anyone recommend a CRM for agencies?', 'recommend a CRM')).toBe(true);
    expect(keywordMatches('Which CRM would you recommend for us?', 'recommend a CRM')).toBe(true);
    // Asking words are optional here; whether a post asks is the quality filter's job.
    expect(keywordMatches('We need a WordPress developer for our website', 'need a website developer')).toBe(true);
    expect(keywordMatches('Website development help wanted', 'need a website developer')).toBe(true);
    expect(keywordMatches('I love my crm', 'hubspot crm')).toBe(false);
    // The same words scattered through a long post are not a match.
    const scattered = `Our website is old. ${'We spent the year on other things. '.repeat(8)} A developer friend helped.`;
    expect(keywordMatches(scattered, 'need a website developer')).toBe(false);
  });
  it('respects word boundaries', () => {
    expect(keywordMatches('Our scrm tool', 'crm')).toBe(false);
    expect(keywordMatches('CRM.', 'crm')).toBe(true);
  });
  it('handles smart quotes and case', () => {
    expect(keywordMatches('We’re LOOKING FOR a designer', "we're looking for")).toBe(true);
  });
  it('excludes on phrases, not substrings', () => {
    expect(isExcluded('I am a freelancer looking for clients', ['free'])).toBeNull();
    expect(isExcluded('Open to work — portfolio in bio', ['portfolio in bio'])).toBe('portfolio in bio');
  });
  it('normalises subreddit names', () => {
    expect(isCommunityExcluded('r/Freelance', ['freelance'])).toBe(true);
    expect(isCommunityExcluded('r/SaaS', ['/r/startups'])).toBe(false);
    expect(isCommunityExcluded(null, ['x'])).toBe(false);
  });
  it('returns all matched keywords', () => {
    expect(matchedKeywords('alternative to HubSpot? need a CRM', ['alternative to hubspot', 'need a crm', 'zendesk'])).toEqual([
      'alternative to hubspot',
      'need a crm',
    ]);
  });
});

describe('scan window', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  it('looks back 7 days on the first scan', () => {
    expect(scanWindowStart(null, now).toISOString()).toBe('2026-12-09T12:00:00.000Z');
  });
  it('overlaps the previous scan by 2 hours', () => {
    expect(scanWindowStart('2026-12-16T06:00:00Z', now).toISOString()).toBe('2026-12-16T04:00:00.000Z');
  });
  it('never looks back more than 7 days', () => {
    expect(scanWindowStart('2026-11-01T00:00:00Z', now).toISOString()).toBe('2026-12-09T12:00:00.000Z');
  });
});

describe('plans', () => {
  const now = new Date('2026-12-16T00:00:00Z');
  it('computes the effective plan from subscription status', () => {
    expect(effectivePlan({ plan: 'pro', plan_status: 'active', plan_ends_at: null }, now)).toBe('pro');
    expect(effectivePlan({ plan: 'pro', plan_status: 'past_due', plan_ends_at: null }, now)).toBe('pro');
    expect(effectivePlan({ plan: 'agency', plan_status: 'cancelled', plan_ends_at: '2026-12-20T00:00:00Z' }, now)).toBe('agency');
    expect(effectivePlan({ plan: 'agency', plan_status: 'cancelled', plan_ends_at: '2026-12-01T00:00:00Z' }, now)).toBe('free');
    expect(effectivePlan({ plan: 'pro', plan_status: 'expired', plan_ends_at: null }, now)).toBe('free');
    expect(effectivePlan({ plan: 'pro', plan_status: 'unpaid', plan_ends_at: null }, now)).toBe('free');
  });
  it('gives every plan every platform, and paid plans more searches and alerts', () => {
    for (const plan of ['free', 'pro', 'agency'] as const) expect(planLimits(plan).platforms).toContain('linkedin');
    expect(planLimits('free').alerts).toBe(false);
    expect(planLimits('free').searchesPerMonth).toBeLessThan(planLimits('pro').searchesPerMonth);
    expect(planLimits('pro').searchesPerMonth).toBeLessThan(planLimits('agency').searchesPerMonth);
    // A free workspace's full scan (5 keywords on Reddit, X and LinkedIn) fits many times over.
    expect(planLimits('free').searchesPerMonth / (planLimits('free').keywordsPerWorkspace * 3)).toBeGreaterThanOrEqual(15);
    expect(planLimits(undefined).name).toBe('Free');
  });
  it('runs automatic scans unless switched off for everyone', () => {
    vi.stubEnv('NEXT_PUBLIC_AUTOMATIC_SCANS', '');
    expect(automaticScans()).toBe(true);
    vi.stubEnv('NEXT_PUBLIC_AUTOMATIC_SCANS', 'on');
    expect(automaticScans()).toBe(true);
    vi.stubEnv('NEXT_PUBLIC_AUTOMATIC_SCANS', 'off');
    expect(automaticScans()).toBe(false);
    vi.unstubAllEnvs();
  });
  it('scans Free every 3 days, and paid plans daily when the workspace switches it on', () => {
    vi.stubEnv('NEXT_PUBLIC_AUTOMATIC_SCANS', '');
    expect(PLANS.free.scanIntervalMinutes).toBe(3 * 24 * 60);
    expect(describeInterval(PLANS.free.scanIntervalMinutes)).toBe('every 3 days');
    expect(scansAutomatically(PLANS.free)).toBe(true);
    expect(scansAutomatically(PLANS.free, false)).toBe(true);
    expect(scansAutomatically(PLANS.pro)).toBe(false);
    expect(scansAutomatically(PLANS.pro, true)).toBe(true);
    expect(scansAutomatically(PLANS.agency, true)).toBe(true);
    expect(PLANS.pro.scanIntervalMinutes).toBe(24 * 60);
    expect(PLANS.agency.scanIntervalMinutes).toBe(24 * 60);
    vi.stubEnv('NEXT_PUBLIC_AUTOMATIC_SCANS', 'off');
    expect(scansAutomatically(PLANS.free)).toBe(false);
    expect(scansAutomatically(PLANS.pro, true)).toBe(false);
    vi.unstubAllEnvs();
  });
  it('describes intervals', () => {
    expect(describeInterval(60)).toBe('hourly');
    expect(describeInterval(360)).toBe('every 6 hours');
    expect(describeInterval(1440)).toBe('daily');
  });
});


const PRO_ID = 'prod_pro';
const AGENCY_ID = 'prod_agency';

function creemSub(over: Record<string, unknown> = {}): CreemSubscription {
  return creemSubscription.parse({
    id: 'sub_1',
    object: 'subscription',
    status: 'active',
    product: { id: PRO_ID, name: 'SignalReach Pro' },
    customer: { id: 'cust_1', email: 'a@b.co' },
    current_period_start_date: '2027-01-02T00:00:00.000Z',
    current_period_end_date: '2027-02-02T00:00:00.000Z',
    canceled_at: null,
    created_at: '2027-01-02T00:00:00.000Z',
    updated_at: '2027-01-02T00:00:05.000Z',
    metadata: { user_id: 'u1' },
    ...over,
  });
}

describe('Creem billing', () => {
  const stubProducts = () => {
    vi.stubEnv('CREEM_PRODUCT_PRO', PRO_ID);
    vi.stubEnv('CREEM_PRODUCT_AGENCY', AGENCY_ID);
  };

  it('maps products to plans', () => {
    stubProducts();
    expect(planForProduct(PRO_ID)).toBe('pro');
    expect(planForProduct(AGENCY_ID)).toBe('agency');
    expect(planForProduct('something-else')).toBeNull();
    expect(planForProduct(null)).toBeNull();
  });

  it('asks Creem to cancel at the period end, resume and switch plans on the same subscription', async () => {
    stubProducts();
    vi.stubEnv('CREEM_API_KEY', 'creem_test_key');
    vi.stubEnv('CREEM_ENVIRONMENT', 'test');
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: 'sub_1', status: 'scheduled_cancel', product: PRO_ID, customer: 'cust_1', updated_at: '2027-01-03T00:00:00Z' }), { status: 200 });
    });
    try {
      expect((await cancelAtPeriodEnd('sub_1')).status).toBe('scheduled_cancel');
      await resumeSubscription('sub_1');
      await changePlan('sub_1', 'agency');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['POST', 'https://test-api.creem.io/v1/subscriptions/sub_1/cancel'],
      ['POST', 'https://test-api.creem.io/v1/subscriptions/sub_1/resume'],
      ['POST', 'https://test-api.creem.io/v1/subscriptions/sub_1/upgrade'],
    ]);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ mode: 'scheduled', onExecute: 'cancel' });
    expect(calls[1].init.body).toBeUndefined();
    expect(JSON.parse(calls[2].init.body as string)).toEqual({ product_id: AGENCY_ID, update_behavior: 'proration-charge-immediately' });
    expect(new Headers(calls[0].init.headers).get('x-api-key')).toBe('creem_test_key');
  });

  it('keeps Creem error details out of what the customer sees', async () => {
    vi.stubEnv('CREEM_API_KEY', 'creem_test_key');
    vi.stubGlobal('fetch', async () => new Response('{"message":"internal detail"}', { status: 400 }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(cancelAtPeriodEnd('sub_1')).rejects.toThrow('The payment provider returned an error (400).');
    } finally {
      vi.unstubAllGlobals();
      log.mockRestore();
    }
  });

  it('maps Creem statuses onto the plan statuses effectivePlan understands', () => {
    expect(planStatus('active')).toBe('active');
    expect(planStatus('trialing')).toBe('on_trial');
    expect(planStatus('scheduled_cancel')).toBe('cancelled');
    expect(planStatus('past_due')).toBe('past_due');
    expect(planStatus('unpaid')).toBe('unpaid');
    expect(planStatus('paused')).toBe('paused');
    expect(planStatus('canceled')).toBe('expired');
    expect(planStatus('something_new')).toBe('expired');
  });

  it('reads subscriptions whether product and customer are objects or ids, and keeps dates as ISO strings', () => {
    const sub = creemSub({ product: PRO_ID, customer: 'cust_9', current_period_end_date: 1801440000000 });
    expect(sub.product).toBe(PRO_ID);
    expect(sub.customer).toBe('cust_9');
    expect(sub.current_period_end_date).toBe('2027-02-01T00:00:00.000Z');
  });

  it('builds profile updates that keep, end or drop the plan', () => {
    stubProducts();
    const now = new Date('2027-01-10T00:00:00Z');

    const active = profileUpdateFromSubscription(creemSub());
    expect(active).toMatchObject({
      plan: 'pro',
      plan_status: 'active',
      plan_renews_at: '2027-02-02T00:00:00.000Z',
      plan_ends_at: null,
      creem_subscription_id: 'sub_1',
      creem_customer_id: 'cust_1',
      creem_product_id: PRO_ID,
      creem_synced_at: '2027-01-02T00:00:05.000Z',
    });
    expect(effectivePlan(active, now)).toBe('pro');

    // Cancelled at period end: keeps the plan until then, with no renewal date.
    const cancelling = profileUpdateFromSubscription(creemSub({ product: { id: AGENCY_ID }, status: 'scheduled_cancel' }));
    expect(cancelling).toMatchObject({ plan: 'agency', plan_status: 'cancelled', plan_renews_at: null, plan_ends_at: '2027-02-02T00:00:00.000Z' });
    expect(effectivePlan(cancelling, now)).toBe('agency');
    expect(effectivePlan(cancelling, new Date('2027-02-03T00:00:00Z'))).toBe('free');

    const ended = profileUpdateFromSubscription(creemSub({ status: 'canceled', canceled_at: '2027-01-09T00:00:00.000Z' }));
    expect(ended).toMatchObject({ plan: 'pro', plan_status: 'expired', plan_ends_at: '2027-01-09T00:00:00.000Z' });
    expect(effectivePlan(ended, now)).toBe('free');

    // subscription.expired arrives without a status change; it ends the plan unless it has renewed since.
    const lapsed = profileUpdateFromSubscription(creemSub({ current_period_end_date: '2027-01-09T00:00:00.000Z' }), 'subscription.expired', now.getTime());
    expect(lapsed.plan_status).toBe('expired');
    const renewed = profileUpdateFromSubscription(creemSub(), 'subscription.expired', now.getTime());
    expect(renewed.plan_status).toBe('active');

    expect(effectivePlan(profileUpdateFromSubscription(creemSub({ product: 'unknown' })), now)).toBe('free');
  });

  it('skips stale and unrelated events', () => {
    const stored = { creem_subscription_id: 'sub_1', creem_synced_at: '2027-01-05T00:00:00Z' };
    expect(shouldApply({ creem_subscription_id: null, creem_synced_at: null }, creemSub(), 'active')).toBe(true);
    // An older copy of the same subscription arriving late; the same copy again is harmless.
    expect(shouldApply(stored, creemSub({ updated_at: '2027-01-04T00:00:00Z' }), 'expired')).toBe(false);
    expect(shouldApply(stored, creemSub({ updated_at: '2027-01-05T00:00:00Z' }), 'active')).toBe(true);
    expect(shouldApply(stored, creemSub({ updated_at: '2027-01-06T00:00:00Z' }), 'expired')).toBe(true);
    // A different subscription: a new paid one takes over, an old one ending doesn't downgrade.
    expect(shouldApply(stored, creemSub({ id: 'sub_2' }), 'active')).toBe(true);
    expect(shouldApply(stored, creemSub({ id: 'sub_0' }), 'expired')).toBe(false);
  });

  describe('webhook signatures', () => {
    const body = JSON.stringify({ id: 'evt_1', eventType: 'subscription.active', object: { id: 'sub_1' } });
    const key = Buffer.from('test-signing-key-of-some-length!');
    const whsec = `whsec_${key.toString('base64')}`;
    const now = Date.parse('2027-01-03T12:00:00Z');
    const ts = Math.floor(now / 1000);
    const standard = (over: { body?: string; ts?: number; sig?: string } = {}) => {
      const t = over.ts ?? ts;
      const sig = createHmac('sha256', key).update(`msg_1.${t}.${over.body ?? body}`).digest('base64');
      return new Headers({ 'webhook-id': 'msg_1', 'webhook-timestamp': String(t), 'webhook-signature': over.sig ?? `v1,${sig}` });
    };

    it('accepts Standard Webhooks signatures and rejects tampering, old timestamps and other secrets', () => {
      expect(verifyWebhook(body, standard(), whsec, now)).toBe(true);
      // Several signatures during a secret rotation: any valid one passes.
      const good = standard().get('webhook-signature')!;
      expect(verifyWebhook(body, standard({ sig: `v1,bm9wZQ== ${good}` }), whsec, now)).toBe(true);
      expect(verifyWebhook(body.replace('active', 'paused'), standard(), whsec, now)).toBe(false);
      expect(verifyWebhook(body, standard({ ts: ts - 301 }), whsec, now)).toBe(false);
      expect(verifyWebhook(body, standard({ ts: ts - 301, body }), whsec, now - 301_000 + 1000)).toBe(true);
      expect(verifyWebhook(body, standard(), `whsec_${Buffer.from('another-key').toString('base64')}`, now)).toBe(false);
    });

    it('accepts the creem-signature header (hex HMAC of the body)', () => {
      const secret = 'legacy_secret';
      const sig = createHmac('sha256', secret).update(body).digest('hex');
      expect(verifyWebhook(body, new Headers({ 'creem-signature': sig }), secret)).toBe(true);
      expect(verifyWebhook(body, new Headers({ 'creem-signature': `sha256=${sig.toUpperCase()}` }), secret)).toBe(true);
      expect(verifyWebhook(`${body} `, new Headers({ 'creem-signature': sig }), secret)).toBe(false);
      expect(verifyWebhook(body, new Headers({ 'creem-signature': 'abc' }), secret)).toBe(false);
      expect(verifyWebhook(body, new Headers(), secret)).toBe(false);
    });
  });
});

describe('website fetching safety', () => {
  it('normalises URLs and rejects odd schemes, credentials and ports', () => {
    expect(normalizeUrl('acme.com').toString()).toBe('https://acme.com/');
    expect(() => normalizeUrl('ftp://acme.com')).toThrow();
    expect(() => normalizeUrl('https://user:pw@acme.com')).toThrow();
    expect(() => normalizeUrl('http://acme.com:6379')).toThrow();
    expect(normalizeUrl('http://acme.com:80/x').toString()).toBe('http://acme.com/x');
  });
  it('treats every reserved range as private', () => {
    const blocked = ['127.0.0.1', '10.0.0.5', '192.168.1.1', '169.254.169.254', '172.20.0.1', '100.64.0.1', '0.0.0.0', '192.0.0.8', '192.0.2.1', '198.18.0.1', '198.51.100.7', '203.0.113.9', '224.0.0.1', '255.255.255.255',
      '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', 'fec0::1', '64:ff9b::a9fe:a9fe', '2001:db8::1', '2002:7f00:1::', '::ffff:127.0.0.1', '::ffff:169.254.169.254', 'not-an-ip'];
    for (const ip of blocked) expect(isPrivateIp(ip), ip).toBe(true);
    for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700:4700::1111']) expect(isPrivateIp(ip), ip).toBe(false);
  });
  it('blocks private and internal hosts', async () => {
    for (const host of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '169.254.169.254', '172.20.0.1', '::1', '[::1]', 'localhost', 'db.internal', 'printer.local', 'intranet']) {
      await expect(assertPublicHost(host), host).rejects.toThrow();
    }
    await expect(assertPublicHost('93.184.216.34')).resolves.toBeUndefined();
  });
  it('checks the address at connection time, so DNS rebinding cannot reach a private one', async () => {
    // A public-looking name whose answer, at connection time, is the cloud metadata address.
    const rebinding: Resolver = (_host, cb) => cb(null, [{ address: '169.254.169.254', family: 4 }]);
    await expect(fetchSiteText('https://rebind.example.com/', { resolve: rebinding })).rejects.toThrow(/not publicly reachable/);
    const mixed: Resolver = (_host, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.1', family: 4 }]);
    await expect(fetchSiteText('https://mixed.example.com/', { resolve: mixed })).rejects.toThrow(/not publicly reachable/);
    await expect(fetchSiteText('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(/not publicly reachable/);
    await expect(fetchSiteText('http://[::ffff:127.0.0.1]/')).rejects.toThrow(/not publicly reachable/);
  });
  it('extracts readable text', () => {
    const text = extractText('<html><head><title>Acme</title><meta name="description" content="Invoices for agencies"><script>evil()</script></head><body><h1>Get paid</h1><p>Fast &amp; simple</p></body></html>');
    expect(text).toContain('Acme');
    expect(text).toContain('Invoices for agencies');
    expect(text).toContain('Fast & simple');
    expect(text).not.toContain('evil');
  });
});

describe('sign-in redirects', () => {
  it('keeps paths on this site', () => {
    expect(safeNext('/app/settings?tab=alerts#x')).toBe('/app/settings?tab=alerts#x');
    expect(safeNext('/onboarding')).toBe('/onboarding');
  });
  it('refuses anything that could leave the site', () => {
    for (const bad of ['//evil.com', '/\\evil.com', '/\\/evil.com', '/%2F/evil.com', '/%5Cevil.com', 'https://evil.com', 'evil.com', '/\t/evil.com', '/a\nb', '', null, undefined, `/${'a'.repeat(3000)}`]) {
      expect(safeNext(bad as string | null | undefined), String(bad)).toBe('/app');
    }
    expect(safeNext('//evil.com', '/login')).toBe('/login');
  });
});

describe('canonical address', () => {
  const site = 'https://www.trysignalreach.com';
  const go = (url: string, siteUrl: string | undefined = site, vercelEnv: string | undefined = 'production') =>
    canonicalRedirect(
      { host: new URL(url).host, pathname: new URL(url).pathname, search: new URL(url).search },
      { siteUrl, vercelEnv },
    )?.toString() ?? null;

  it('sends vercel.app page requests in production to the custom domain, keeping path and query', () => {
    expect(go('https://signal-reach.vercel.app/pricing?plan=pro')).toBe('https://www.trysignalreach.com/pricing?plan=pro');
    expect(go('https://signal-reach.vercel.app/')).toBe('https://www.trysignalreach.com/');
    expect(go('https://Signal-Reach.vercel.app:443/login')).toBe('https://www.trysignalreach.com/login');
  });

  it('leaves the custom domain, previews and local runs alone', () => {
    expect(go('https://www.trysignalreach.com/pricing')).toBeNull();
    expect(go('https://signal-reach-git-feature.vercel.app/pricing', site, 'preview')).toBeNull();
    expect(go('http://localhost:3000/pricing', site, undefined)).toBeNull();
  });

  it('does nothing until a custom domain is set', () => {
    expect(go('https://signal-reach.vercel.app/pricing', 'https://signal-reach.vercel.app')).toBeNull();
    expect(go('https://signal-reach.vercel.app/pricing', '')).toBeNull();
    expect(go('https://signal-reach.vercel.app/pricing', 'not a url')).toBeNull();
    expect(canonicalRedirect({ host: null, pathname: '/', search: '' }, { siteUrl: site, vercelEnv: 'production' })).toBeNull();
  });

  it('keeps scheduler, webhook and sign-in callback requests on the old address', () => {
    expect(go('https://signal-reach.vercel.app/api/cron/scan')).toBeNull();
    expect(go('https://signal-reach.vercel.app/auth/callback?code=abc')).toBeNull();
    expect(go('https://signal-reach.vercel.app/authors')).toBe('https://www.trysignalreach.com/authors');
  });
});

describe('notifications', () => {
  const sig = { id: '1', platform: 'reddit' as const, title: 'Need a CRM', content: 'body', url: 'https://r', score: 91, score_reason: 'Asking for a tool', author_handle: 'u1' };
  it('builds Slack and Discord payloads', () => {
    const msg = buildChatAlert('Acme', [sig], 'https://app');
    expect(msg.slack.text).toContain('1 new high-intent signal');
    expect(msg.slack.text).toContain('*91*');
    expect(msg.discord.content).toContain('**91**');
  });
  it('keeps post text from pinging a channel or hiding a link', () => {
    const hostile = { ...sig, title: '<!channel> <https://evil.example|your invoice> [click](https://evil.example) @everyone', url: 'javascript:alert(1)' };
    const msg = buildChatAlert('Acme', [hostile], 'https://app');
    expect(msg.slack.text).not.toContain('<!channel>');
    expect(msg.slack.text).not.toContain('<https://evil');
    expect(msg.slack.text).toContain('&lt;!channel&gt;');
    expect(msg.discord.content).toContain('\\[click\\]\\(https://evil.example\\)');
    expect(msg.discord.allowed_mentions).toEqual({ parse: [] });
    expect(msg.slack.text).not.toContain('javascript:');
  });
  it('escapes HTML in digest emails', () => {
    const { html, subject } = buildDigestEmail('Acme', [{ ...sig, title: '<script>x</script>' }], 'https://app');
    expect(subject).toBe('1 new lead for Acme');
    expect(html).not.toContain('<script>x');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('utils', () => {
  it('maps with bounded concurrency in order', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
  });
  it('chunks, truncates and formats relative time', () => {
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
    expect(truncate('abcdef', 4)).toBe('abc…');
    const now = new Date('2026-12-16T12:00:00Z');
    expect(timeAgo('2026-12-16T11:59:30Z', now)).toBe('just now');
    expect(timeAgo('2026-12-16T09:00:00Z', now)).toBe('3h');
    expect(timeAgo('2026-12-10T12:00:00Z', now)).toBe('6d');
  });
});
