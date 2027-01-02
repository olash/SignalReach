import { expect, test } from '@playwright/test';

test('landing page explains the product and links to signup', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find buyers who are already asking for you');
  for (const name of ['Reddit', 'X (Twitter)', 'LinkedIn', 'Hacker News', 'Bluesky', 'YouTube', 'Hiring signals', 'Company news']) {
    await expect(page.locator('#platforms')).toContainText(name);
  }
  await page.getByRole('link', { name: 'Start free' }).first().click();
  await expect(page).toHaveURL(/\/signup$/);
});

test('pricing shows three plans with plan-aware signup links', async ({ page }) => {
  await page.goto('/pricing');
  await expect(page.locator('[data-plan]')).toHaveCount(3);
  await expect(page.locator('[data-plan="pro"]')).toContainText('$29');
  await expect(page.locator('[data-plan="agency"]')).toContainText('$79');
  await page.getByRole('link', { name: 'Start with Pro' }).click();
  await expect(page).toHaveURL(/\/signup\?plan=pro$/);
  await expect(page.getByText(/then upgrade to Pro/)).toBeVisible();
});

test('legal pages open from the footer while signed out, and sign-in links to them', async ({ page }) => {
  for (const [link, heading] of [
    ['Privacy Policy', 'Privacy Policy'],
    ['Terms of Service', 'Terms of Service'],
    ['Refund Policy', 'Refund Policy'],
  ]) {
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText(/^Effective /)).toBeVisible();
  }
  await page.goto('/signup');
  await page.getByRole('link', { name: 'Terms of Service' }).click();
  await expect(page).toHaveURL(/\/terms$/);
});

