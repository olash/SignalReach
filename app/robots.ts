import type { MetadataRoute } from 'next';

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** Search engines may read the marketing pages; the app, its API and sign-in callbacks stay out. "/app/" has its slash so "/apple-icon.png" stays readable. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/app/', '/api/', '/onboarding', '/auth/', '/verify'],
    },
    sitemap: new URL('/sitemap.xml', SITE).toString(),
  };
}
