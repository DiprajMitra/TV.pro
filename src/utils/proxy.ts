/**
 * CORS proxy helpers.
 *
 * Browsers enforce CORS on playlist and segment requests, and most IPTV
 * providers do not send `Access-Control-Allow-Origin`. The Cloudflare Worker
 * in `worker.js` (see `wrangler.toml`) sits in front of the provider and
 * re-adds the headers.
 */

/** Base URL of the deployed Cloudflare Worker. */
export const PROXY_BASE = 'https://play.dipraj-mitra123.workers.dev/'

/**
 * Wraps a target URL in the CORS proxy.
 *
 * Idempotent: a URL that already points at the proxy is returned unchanged.
 * This matters because the worker rewrites the URLs inside an `.m3u8`
 * playlist, and because a playlist may already have been proxied upstream —
 * wrapping it twice produces a self-referential URL that 404s.
 *
 * @param streamUrl Absolute URL of the playlist, manifest or segment.
 * @param useProxy  When false the URL is returned unchanged.
 */
export function getProxiedUrl(streamUrl: string, useProxy: boolean): string {
  if (!useProxy) return streamUrl
  if (!streamUrl) return streamUrl
  if (isProxiedUrl(streamUrl)) return streamUrl
  return `${PROXY_BASE}?url=${encodeURIComponent(streamUrl)}`
}

/**
 * Returns true when a URL is already pointing at the proxy.
 *
 * Used to avoid double-wrapping: the worker rewrites the URLs inside an
 * `.m3u8` playlist so its segments already point at the proxy.
 */
export function isProxiedUrl(url: string): boolean {
  return url.startsWith(PROXY_BASE)
}

/**
 * Unwraps a proxied URL back to its original target.
 *
 * Returns null when the URL was not produced by this proxy.
 */
export function unwrapProxiedUrl(url: string): string | null {
  if (!isProxiedUrl(url)) return null

  try {
    const target = new URL(url).searchParams.get('url')
    return target ?? null
  } catch {
    return null
  }
}
