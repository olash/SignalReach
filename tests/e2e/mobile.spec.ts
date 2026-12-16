import { expect, test } from '@playwright/test';
import { onboard, signUp, waitForSignals } from './helpers';

test('inbox works on a phone: list, detail and back', async ({ page }) => {
  await signUp(page);
  await onboard(page);
  await waitForSignals(page);
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible();
  await page.locator('[data-signal-id]').first().click();
  await expect(page.getByTestId('signal-detail')).toBeVisible();
  await expect(page.getByTestId('signal-list')).toBeHidden();
  await page.getByRole('button', { name: 'Back to list' }).click();
  await expect(page.getByTestId('signal-list')).toBeVisible();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('link', { name: 'Pipeline' })).toBeVisible();
});
