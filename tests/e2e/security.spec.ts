import { expect, test, type Page } from '@playwright/test';
import { onboard, signUp } from './helpers';

// Every page must load under the Content-Security-Policy without a single blocked script, style
// or request, and carry the security headers. Run against a production build (`npm start`) to
// check the real policy: development adds what hot reloading needs.

async function watchViolations(page: Page) {
  const violations: string[] = [];
  page.on('console', (msg) => {
    if (/Content Security Policy|Refused to (load|execute|apply|connect|frame)/i.test(msg.text())) violations.push(msg.text());
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`Content Security Policy: blocked ${e.violatedDirective} ${e.blockedURI} on ${location.pathname.replace(/[0-9a-f-]{36}/, ":id")} from ${e.sourceFile}:${e.lineNumber}:${e.columnNumber}`);
    });
  });
  return violations;
}

async function visit(page: Page, path: string) {
  const res = await page.goto(path);
  expect(res, path).not.toBeNull();
  const headers = res!.headers();
  expect(headers['content-security-policy'], path).toMatch(/frame-ancestors 'none'/);
  expect(headers['content-security-policy'], path).toMatch(/object-src 'none'/);
  expect(headers['x-frame-options'], path).toBe('DENY');
  expect(headers['x-content-type-options'], path).toBe('nosniff');
  expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
  expect(headers['x-powered-by'], path).toBeUndefined();
  return headers;
}

test('public pages load under a nonce policy with no violations', async ({ page }) => {
  const violations = await watchViolations(page);
  for (const path of ['/', '/pricing', '/login', '/signup', '/forgot-password']) {
    const headers = await visit(page, path);
    expect(headers['content-security-policy'], path).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(headers['content-security-policy'], path).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    await page.waitForLoadState('networkidle');
  }
  // Client-side navigation works (scripts hydrated).
  await page.goto('/');
  await page.getByRole('link', { name: 'Pricing' }).first().click();
  await page.waitForURL('**/pricing');
  expect(violations).toEqual([]);
});

test('signed-in pages load with no violations', async ({ page }) => {
  const violations = await watchViolations(page);
  await signUp(page);
  const { workspaceUrl } = await onboard(page);
  const ws = new URL(workspaceUrl).pathname;
  for (const path of [`${ws}/inbox`, `${ws}/pipeline`, `${ws}/analytics`, `${ws}/listening`, `${ws}/settings`, '/app/account', '/app/billing']) {
    await visit(page, path);
    await page.waitForLoadState('networkidle');
  }
  expect(violations).toEqual([]);
});

test('API routes never render anything', async ({ request }) => {
  const res = await request.get('/api/cron/scan');
  expect(res.status()).toBe(401);
  expect(res.headers()['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
  expect(res.headers()['cache-control']).toContain('no-store');
});
