import { expect, test } from '@playwright/test';
import { onboard, setPlan, signUp, waitForSignals } from './helpers';

test.describe.configure({ mode: 'serial' });

test('onboarding creates a workspace and the first scan fills the inbox', async ({ page }) => {
  await signUp(page, { name: 'Sam Okafor' });
  await onboard(page, { name: 'Acme Analytics' });
  await waitForSignals(page);
  await expect(page.getByTestId('workspace-switcher')).toContainText('Acme Analytics');
  await expect(page.getByTestId('scan-status')).toContainText('Last scan');
  // Highest-intent first.
  const scores = await page.locator('[data-signal-id] [title="Intent score (0–100)"]').allInnerTexts();
  const nums = scores.map((s) => Number(s.replace(/\D/g, '')));
  expect(nums).toEqual([...nums].sort((a, b) => b - a));
  // Lower-intent posts stay reachable from the board layout too.
  await page.getByRole('tab', { name: /Board/ }).click();
  await expect(page.getByTestId('toggle-low')).toBeVisible();
  await page.getByRole('tab', { name: /List/ }).click();
  // The first scan explains itself, and the summary can be dismissed for good.
  const report = page.getByTestId('scan-report');
  await expect(report).toContainText(/Your first scan read \d+ posts?/);
  await report.getByRole('button', { name: 'Dismiss' }).click();
  await expect(report).toBeHidden();
  await page.reload();
  await expect(page.getByTestId('signal-list')).toBeVisible();
  await expect(report).toBeHidden();
  // Near-misses have their own tab, and every one sits just under the threshold.
  await page.getByRole('tab', { name: /Maybe/ }).click();
  await expect(page).toHaveURL(/view=maybe/);
  const maybes = (await page.locator('[data-signal-id] [title="Intent score (0–100)"]').allInnerTexts()).map((s) => Number(s.replace(/\D/g, '')));
  for (const n of maybes) {
    expect(n).toBeGreaterThanOrEqual(35);
    expect(n).toBeLessThan(50);
  }
});

test('triage with the keyboard, draft a reply and track it through the pipeline', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signUp(page);
  const { workspaceUrl } = await onboard(page);
  await waitForSignals(page);

  const first = page.locator('[data-signal-id]').first();
  const firstId = await first.getAttribute('data-signal-id');
  await first.click();
  await expect(page.getByTestId('signal-detail')).toBeVisible();

  // Generate a draft with the "d" shortcut, then edit it.
  await page.keyboard.press('d');
  const draft = page.getByTestId('draft-text');
  await expect(draft).not.toHaveValue('', { timeout: 20_000 });
  await expect(page.getByTestId('generate-draft')).toHaveText(/Rewrite/);

  // Copy, then mark as replied from the follow-up prompt.
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.getByRole('button', { name: 'Mark replied' }).click();
  await expect(page.locator(`[data-signal-id="${firstId}"]`)).toHaveCount(0);

  // Save the next one with "s"; it leaves the New tab.
  const next = page.locator('[data-signal-id]').first();
  const nextId = await next.getAttribute('data-signal-id');
  await next.click();
  await page.keyboard.press('s');
  await expect(page.locator(`[data-signal-id="${nextId}"]`)).toHaveCount(0);

  // Archive one with "e" and undo it.
  const third = page.locator('[data-signal-id]').first();
  const thirdId = await third.getAttribute('data-signal-id');
  await third.click();
  await page.keyboard.press('e');
  await expect(page.locator(`[data-signal-id="${thirdId}"]`)).toHaveCount(0);
  await page.locator('[data-sonner-toast]').filter({ hasText: 'Archived' }).getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator(`[data-signal-id="${thirdId}"]`)).toHaveCount(1);

  // Saved and Replied tabs.
  await page.getByRole('tab', { name: /Saved/ }).click();
  await expect(page.locator(`[data-signal-id="${nextId}"]`)).toBeVisible();
  await page.getByRole('tab', { name: /Replied/ }).click();
  await expect(page.locator(`[data-signal-id="${firstId}"]`)).toBeVisible();

  // Pipeline: both appear; drag the replied one to "In conversation".
  await page.goto(`${workspaceUrl}/pipeline`);
  await expect(page.locator(`[data-stage="saved"] [data-card-id="${nextId}"]`)).toBeVisible();
  const card = page.locator(`[data-stage="replied"] [data-card-id="${firstId}"]`);
  await expect(card).toBeVisible();
  const from = (await card.boundingBox())!;
  const to = (await page.locator('[data-stage="conversation"]').boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 30, { steps: 5 });
  await page.mouse.move(to.x + 60, to.y + 80, { steps: 15 });
  await page.mouse.up();
  await expect(page.locator(`[data-stage="conversation"] [data-card-id="${firstId}"]`)).toBeVisible();
  await page.reload();
  await expect(page.locator(`[data-stage="conversation"] [data-card-id="${firstId}"]`)).toBeVisible();

  // The usage meter counted the draft.
  await expect(page.getByRole('progressbar', { name: 'AI drafts used' })).toHaveAttribute('aria-valuenow', '1');
});

test('listening: keywords, plan limits, platform gating and manual scans', async ({ page }) => {
  await signUp(page);
  const { workspaceUrl } = await onboard(page);
  await page.goto(`${workspaceUrl}/listening`);

  // Add a keyword, see it, remove it.
  await page.getByTestId('add-keyword').fill('posthog alternative');
  await page.getByTestId('add-keyword').press('Enter');
  const chip = page.getByRole('listitem').filter({ hasText: 'posthog alternative' });
  await expect(chip).toBeVisible();
  await chip.getByRole('button', { name: 'Remove posthog alternative' }).click();
  await expect(chip).toHaveCount(0);

  // Free plan: the social platforms and YouTube are available, with a monthly search allowance;
  // hiring signals and company news are Pro.
  await expect(page.getByRole('switch', { name: 'LinkedIn' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'YouTube' })).toBeVisible();
  await expect(page.getByLabel('Upgrade to unlock')).toHaveCount(2);
  await expect(page.getByText('Searches this month')).toBeVisible();
  // Free scans on its own every 3 days.
  await expect(page.getByText('Automatic scans run every 3 days on your Free plan.')).toBeVisible();
  await expect(page.getByText('Next automatic scan')).toBeVisible();
  await expect(page.getByTestId('search-allowance')).toContainText('Hacker News and Bluesky are free');

  // Fill to the 5-keyword limit, then the input disables.
  for (let i = 0; i < 6; i++) {
    const input = page.getByTestId('add-keyword');
    if (await input.isDisabled()) break;
    await input.fill(`limit test ${i}`);
    await input.press('Enter');
    // Wait for the saved keyword to come back from the server before checking the limit again.
    await expect(page.getByRole('listitem').filter({ hasText: `limit test ${i}` })).toBeVisible();
  }
  await expect(page.getByText(/at your plan.s keyword limit/)).toBeVisible();

  // Toggle a platform off and back on.
  const bluesky = page.getByRole('switch', { name: 'Bluesky' });
  await bluesky.click();
  await expect(bluesky).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Bluesky off' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Bluesky' })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('switch', { name: 'Bluesky' }).click();

  // Manual scan shows up in the run log.
  await page.getByTestId('scan-now').click();
  await expect(page.getByTestId('scan-runs').getByText('manual', { exact: false })).toBeVisible({ timeout: 20_000 });
});

test('hiring signals start on for a new Pro workspace; YouTube and company news start off', async ({ page }) => {
  const { email } = await signUp(page);
  await setPlan(email, 'pro');
  await page.reload();
  const { workspaceUrl } = await onboard(page, {
    persona: /Freelancer/,
    onSources: async (p) => {
      await expect(p.getByRole('checkbox', { name: 'Hiring signals' })).toBeChecked();
      await expect(p.getByRole('checkbox', { name: 'YouTube' })).not.toBeChecked();
      await expect(p.getByRole('checkbox', { name: 'Company news' })).not.toBeChecked();
    },
  });
  await page.goto(`${workspaceUrl}/listening`);
  await expect(page.getByRole('switch', { name: 'Hiring signals' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Company news' })).toHaveAttribute('aria-checked', 'false');
});

test('new sources: YouTube is opt-in on Free; hiring signals and company news come with Pro', async ({ page }) => {
  const { email } = await signUp(page);
  const { workspaceUrl } = await onboard(page);
  await page.goto(`${workspaceUrl}/listening`);
  // New workspaces start without the sources that cost more credits a search.
  await expect(page.getByRole('switch', { name: 'YouTube' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Questions and requests in the comments of popular videos in your niche.')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Hiring signals' })).toHaveCount(0);

  await setPlan(email, 'pro');
  await page.reload();
  await expect(page.getByLabel('Upgrade to unlock')).toHaveCount(0);
  const jobs = page.getByRole('switch', { name: 'Hiring signals' });
  await expect(jobs).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Companies on LinkedIn Jobs hiring for the work you do: contract roles first.')).toBeVisible();
  await jobs.click();
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Hiring signals on' })).toBeVisible();
  await page.getByTestId('scan-now').click();
  await expect(page.getByTestId('scan-runs').getByText('manual', { exact: false })).toBeVisible({ timeout: 20_000 });

  // A hiring signal in the inbox: the draft is a note to the company, not a public reply.
  await page.goto(`${workspaceUrl}/inbox?platform=jobs`);
  await waitForSignals(page);
  await page.locator('[data-signal-id]').first().click();
  await expect(page.getByRole('heading', { name: 'Your message' })).toBeVisible();
  await expect(page.getByText('is hiring:').first()).toBeVisible();
  await page.getByTestId('generate-draft').click();
  await expect(page.getByTestId('draft-text')).toHaveValue(/team/, { timeout: 20_000 });
  await expect(page.getByRole('button', { name: /Copy & open listing/ })).toBeVisible();
});

test('settings, analytics, billing and account pages', async ({ page }) => {
  await signUp(page, { name: 'Lena Fischer' });
  const { workspaceUrl } = await onboard(page);

  await page.goto(`${workspaceUrl}/settings`);
  await page.getByLabel('Ideal customer').fill('Seed-stage SaaS founders.');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Ideal customer')).toHaveValue('Seed-stage SaaS founders.');
  // Free plan: scans every 3 days with no switch; alerts and seats are locked.
  await expect(page.getByText('Scans every 3 days on the Free plan')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Scan automatically' })).toHaveCount(0);
  await expect(page.getByLabel('Slack or Discord webhook URL')).toBeDisabled();
  await expect(page.getByLabel('Invite by email')).toBeDisabled();

  await page.goto(`${workspaceUrl}/analytics`);
  await expect(page.getByTestId('kpis')).toContainText('Signals found');
  await page.getByRole('button', { name: 'Table' }).first().click();
  await expect(page.getByRole('columnheader', { name: 'High intent' }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Last 7 days' }).click();
  await expect(page).toHaveURL(/days=7/);

  await page.goto('/app/billing');
  await expect(page.locator('[data-plan="free"]')).toContainText('Current plan');
  await expect(page.getByRole('progressbar', { name: 'Workspaces' })).toHaveAttribute('aria-valuenow', '1');

  await page.goto('/app/account');
  await page.getByLabel('Name').fill('Lena F.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Name updated')).toBeVisible();
  await expect(page.getByTestId('user-menu')).toContainText('Lena F.');
});

test('workspace deletion requires typing the name', async ({ page }) => {
  await signUp(page);
  const { workspaceUrl } = await onboard(page, { name: 'Throwaway' });
  await page.goto(`${workspaceUrl}/settings`);
  await page.getByRole('button', { name: 'Delete workspace' }).click();
  const confirm = page.getByRole('button', { name: 'Delete forever' });
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Workspace name', { exact: true }).last().fill('Throwaway');
  await confirm.click();
  await page.waitForURL('**/onboarding');
});
