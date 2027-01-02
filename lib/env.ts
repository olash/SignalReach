/**
 * Central place for reading configuration. Keeps env names in one file so the README and
 * `.env.example` stay in sync with the code.
 */

function read(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== '' ? v.trim() : undefined;
}

function required(name: string, ...fallbacks: string[]): string {
  for (const n of [name, ...fallbacks]) {
    const v = read(n);
    if (v) return v;
  }
  throw new Error(`Missing required environment variable ${name}. See .env.example.`);
}

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value && Number.isInteger(n) && n > 0 ? n : fallback;
}

export const env = {
  supabaseUrl: () => required('NEXT_PUBLIC_SUPABASE_URL'),
  supabasePublishableKey: () =>
    required('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'),
  supabaseSecretKey: () => required('SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'),
  siteUrl: () => (read('NEXT_PUBLIC_SITE_URL') ?? 'http://localhost:3000').replace(/\/$/, ''),
  cronSecret: () => read('CRON_SECRET'),

  /** Demo mode: mock data sources + mock AI. Lets the whole product run with no paid keys. */
  demoMode: () => read('SIGNALREACH_DEMO_MODE') === '1' || read('SIGNALREACH_DEMO_MODE') === 'true',

  geminiApiKey: () => read('GEMINI_API_KEY'),
  // Flash-Lite models: the cheapest Gemini tier, and both have a free tier. Free-tier quotas are
  // counted per model, so drafting and scoring on different models doubles the free allowance.
  geminiModel: () => read('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite',
  geminiScoringModel: () => read('GEMINI_SCORING_MODEL') ?? 'gemini-3.1-flash-lite',

  scrapeCreatorsKey: () => read('SCRAPECREATORS_API_KEY'),
  socialDataKey: () => read('SOCIALDATA_API_KEY'),
  /** LurkAPI: YouTube, LinkedIn jobs, Google News, and the Reddit backup. */
  lurkApiKey: () => read('LURKAPI_API_KEY'),
  /** Most paid requests a provider may get in one UTC day, across all workspaces. */
  scrapeCreatorsDailyMax: () => positiveInt(read('SCRAPECREATORS_DAILY_MAX'), 300),
  socialDataDailyMax: () => positiveInt(read('SOCIALDATA_DAILY_MAX'), 500),
  lurkApiDailyMax: () => positiveInt(read('LURKAPI_DAILY_MAX'), 200),
  redditClientId: () => read('REDDIT_CLIENT_ID'),
  redditClientSecret: () => read('REDDIT_CLIENT_SECRET'),
  redditUserAgent: () => read('REDDIT_USER_AGENT') ?? 'web:signalreach:1.0 (by /u/signalreach)',
  unipileDsn: () => read('UNIPILE_DSN'),
  unipileApiKey: () => read('UNIPILE_API_KEY'),
  unipileAccountId: () => read('UNIPILE_ACCOUNT_ID'),
  blueskyService: () => read('BLUESKY_SERVICE') ?? 'https://bsky.social',
  blueskyIdentifier: () => read('BLUESKY_IDENTIFIER'),
  blueskyAppPassword: () => read('BLUESKY_APP_PASSWORD'),

  /** Polar organization access token (scopes: checkouts:write, customer_sessions:write). */
  polarAccessToken: () => read('POLAR_ACCESS_TOKEN'),
  polarWebhookSecret: () => read('POLAR_WEBHOOK_SECRET'),
  polarEnvironment: (): 'production' | 'sandbox' => (read('POLAR_ENVIRONMENT') === 'sandbox' ? 'sandbox' : 'production'),
  polarProductPro: () => read('POLAR_PRODUCT_PRO'),
  polarProductAgency: () => read('POLAR_PRODUCT_AGENCY'),

  resendApiKey: () => read('RESEND_API_KEY'),
  emailFrom: () => read('EMAIL_FROM') ?? 'SignalReach <alerts@signalreach.app>',
  /** Where warnings about the data providers go (low or empty balance, refused key). */
  opsAlertEmail: () => read('OPS_ALERT_EMAIL') ?? read('NEXT_PUBLIC_CONTACT_EMAIL'),
};
