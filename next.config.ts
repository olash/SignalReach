import type { NextConfig } from "next";
import { API_CSP, STATIC_SECURITY_HEADERS } from "./lib/security/headers";

// Addresses from the previous version of SignalReach. Browsers and bookmarks still open them, so
// send them somewhere useful instead of a 404. Temporary (307) so browsers don't cache them forever.
const legacyAppPaths = ['/dashboard', '/dashboard/:path*', '/inbox', '/signals', '/pipelines', '/pipeline', '/settings'];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: STATIC_SECURITY_HEADERS },
      // Pages get their Content-Security-Policy from proxy.ts (it carries a nonce per request).
      { source: '/api/:path*', headers: [{ key: 'Content-Security-Policy', value: API_CSP }, { key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
  async redirects() {
    return [
      ...legacyAppPaths.map((source) => ({ source, destination: '/app', permanent: false })),
      { source: '/welcome', destination: '/signup', permanent: false },
    ];
  },
};

export default nextConfig;
