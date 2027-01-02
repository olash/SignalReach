import { describe, expect, it, vi, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { isCommunityExcluded, isExcluded, keywordMatches, matchedKeywords } from '@/lib/pipeline/matching';
import { scanWindowStart } from '@/lib/pipeline/scan';
import { automaticScans, describeInterval, effectivePlan, PLANS, planLimits, scansAutomatically } from '@/lib/plans';
import { planForVariant, profileUpdateFromWebhook, verifySignature } from '@/lib/billing/lemonsqueezy';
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

describe('Lemon Squeezy', () => {
  it('verifies webhook signatures', () => {
    const body = '{"meta":{}}';
    const sig = createHmac('sha256', 'shh').update(body).digest('hex');
    expect(verifySignature(body, sig, 'shh')).toBe(true);
    expect(verifySignature(body, sig, 'wrong')).toBe(false);
    expect(verifySignature(body, null, 'shh')).toBe(false);
    expect(verifySignature(body, 'short', 'shh')).toBe(false);
  });
  it('maps variants to plans and builds profile updates', () => {
    vi.stubEnv('LEMONSQUEEZY_VARIANT_PRO', '111');
    vi.stubEnv('LEMONSQUEEZY_VARIANT_AGENCY', '222');
    expect(planForVariant(111)).toBe('pro');
    expect(planForVariant('222')).toBe('agency');
    expect(planForVariant(999)).toBeNull();
    const update = profileUpdateFromWebhook({
      meta: { event_name: 'subscription_cancelled', custom_data: { user_id: 'u1' } },
      data: {
        id: '555',
        type: 'subscriptions',
        attributes: { status: 'cancelled', variant_id: 222, customer_id: 9, ends_at: '2027-01-15T00:00:00Z', urls: { customer_portal: 'https://portal' } },
      },
    });
    expect(update).toMatchObject({ plan: 'agency', plan_status: 'cancelled', plan_ends_at: '2027-01-15T00:00:00Z', ls_subscription_id: '555', ls_portal_url: 'https://portal' });
  });
  it('downgrades when the variant is unknown', () => {
    vi.stubEnv('LEMONSQUEEZY_VARIANT_PRO', '111');
    const update = profileUpdateFromWebhook({ meta: { event_name: 'subscription_updated' }, data: { id: '1', type: 'subscriptions', attributes: { status: 'active', variant_id: 42 } } });
    expect(update.plan).toBe('free');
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
