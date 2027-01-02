import { describe, expect, it } from 'vitest';
import { usesNonce } from '@/lib/security/headers';

describe('usesNonce', () => {
  it('gives every page that renders per request a nonce, including the legal pages', () => {
    for (const path of ['/', '/pricing', '/privacy', '/terms', '/refunds', '/login', '/signup', '/app', '/app/123/inbox', '/onboarding']) {
      expect(usesNonce(path), path).toBe(true);
    }
  });

  it('leaves out paths that only share a prefix, and unknown paths', () => {
    for (const path of ['/apple-icon.png', '/pricingx', '/termsofuse', '/nope']) {
      expect(usesNonce(path), path).toBe(false);
    }
  });
});
