import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

export function uniqueEmail(tag: string) {
  return `e2e-${tag}-${randomUUID().slice(0, 8)}@example.com`;
}

export async function signUp(page: Page, opts: { name?: string; email?: string; password?: string } = {}) {
  const email = opts.email ?? uniqueEmail('user');
  const password = opts.password ?? 'password123';
  await page.goto('/signup');
  await page.getByLabel('Your name').fill(opts.name ?? 'E2E Tester');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/onboarding**');
  return { email, password };
}

/** Runs the onboarding wizard with manual offer details and lands in the inbox. */
export async function onboard(page: Page, opts: { persona?: RegExp; name?: string; keyword?: string; onSources?: (page: Page) => Promise<void> } = {}) {
  await page.getByRole('radio', { name: opts.persona ?? /SaaS/ }).click();
  await page.locator('#ws-name').fill(opts.name ?? 'Acme Analytics');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('What do you offer?').fill('Privacy-friendly product analytics for small SaaS teams.');
  await page.getByRole('button', { name: 'Continue' }).click();
  // Keyword step: AI suggestions arrive, then we add our own.
  await expect(page.getByText('What should we listen for?')).toBeVisible();
  await page.locator('#kw').fill(opts.keyword ?? 'alternative to mixpanel');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Where should we look?')).toBeVisible();
  await opts.onSources?.(page);
  await page.getByRole('button', { name: /Create workspace/ }).click();
  await page.waitForURL(/\/app\/[0-9a-f-]+\/inbox/);
  const workspaceUrl = page.url().split('/inbox')[0];
  return { workspaceUrl };
}

/** Puts an account on a paid plan, as a billing webhook would, straight in the local test database. */
export async function setPlan(email: string, plan: 'free' | 'pro' | 'agency') {
  if (!process.env.SUPABASE_SECRET_KEY) process.loadEnvFile('.env.test');
  const { adminClient } = await import('../helpers/db');
  const admin = adminClient();
  const { data, error } = await admin.from('profiles').update({ plan, plan_status: 'active' }).eq('email', email).select('id');
  if (error || !data?.length) throw error ?? new Error(`no profile for ${email}`);
}

export async function waitForSignals(page: Page) {
  await expect(page.locator('[data-signal-id]').first()).toBeVisible({ timeout: 30_000 });
}
