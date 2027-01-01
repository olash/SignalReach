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
