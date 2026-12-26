import type { NextConfig } from "next";

// Addresses from the previous version of SignalReach. Browsers and bookmarks still open them, so
// send them somewhere useful instead of a 404. Temporary (307) so browsers don't cache them forever.
const legacyAppPaths = ['/dashboard', '/dashboard/:path*', '/inbox', '/signals', '/pipelines', '/pipeline', '/settings'];

const nextConfig: NextConfig = {
  async redirects() {
    return [
      ...legacyAppPaths.map((source) => ({ source, destination: '/app', permanent: false })),
      { source: '/welcome', destination: '/signup', permanent: false },
    ];
  },
};

export default nextConfig;
