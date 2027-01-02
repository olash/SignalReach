/**
 * Production deployments also answer on `*.vercel.app`. Once the site has its own domain, page
 * requests on the vercel.app address are sent to it, so sign-in cookies, shared links and search
 * results all use one address. Returns null when the request should be served where it is.
 *
 * `host` is the request's Host header: the address the visitor typed. (The proxy's
 * `request.nextUrl` can carry the server's own address instead.)
 */
export function canonicalRedirect(
  req: { host: string | null; pathname: string; search: string },
  opts: { siteUrl?: string; vercelEnv?: string },
): URL | null {
  if (opts.vercelEnv !== 'production' || !opts.siteUrl || !req.host) return null;
  let site: URL;
  try {
    site = new URL(opts.siteUrl);
  } catch {
    return null;
  }
  const hostname = req.host.toLowerCase().replace(/:\d+$/, '');
  // No custom domain yet, or the request is already on it (or on some other custom domain).
  if (site.hostname.endsWith('.vercel.app') || !hostname.endsWith('.vercel.app')) return null;
  // Schedulers and webhooks call the old address and don't follow redirects. Sign-in links sent
  // before the move need the old address's cookies to finish.
  const path = req.pathname;
  if (path === '/api' || path.startsWith('/api/') || path === '/auth' || path.startsWith('/auth/')) return null;
  return new URL(path + req.search, site.origin);
}
