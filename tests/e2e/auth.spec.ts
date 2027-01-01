import { expect, test } from '@playwright/test';
import { onboard, signUp } from './helpers';

test('private pages redirect to login and come back after sign-in', async ({ page }) => {
  const { email, password } = await signUp(page);
  await onboard(page);
  // Sign out via the user menu.
  await page.getByTestId('user-menu').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL('**/login');

  await page.goto('/app/account');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Faccount/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('form [role="alert"]')).toHaveText('Email or password is incorrect.');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/app/account');
  await expect(page.getByLabel('Email')).toHaveValue(email);
});

test('signed-in users skip the auth pages', async ({ page }) => {
  await signUp(page);
  await page.goto('/login');
  // No workspace yet, so /app forwards to onboarding.
  await expect(page).toHaveURL(/\/onboarding$/);
});

test('signup rejects short passwords', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Your name').fill('Short');
  await page.getByLabel('Work email').fill('short@example.com');
  await page.getByLabel('Password').fill('abc');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.locator('form [role="alert"]')).toContainText('at least 10 characters');
});

test('addresses from the old app still lead somewhere useful', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp$/);
  await page.goto('/welcome');
  await expect(page).toHaveURL(/\/signup$/);
});
