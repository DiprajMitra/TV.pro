/**
 * CORS proxy helpers.
 *
 * Browsers enforce CORS on playlist and segment requests, and most IPTV
 * providers do not send `Access-Control-Allow-Origin`. A proxy sits in front
 * of the provider and re-adds the headers.
 *
 * The app supports several proxy endpoints at once — the deployed Cloudflare
 * Worker, a local Node proxy, and any others the user configures — so the
 * helpers here work against a set of known bases rather than a single
 * hardcoded one.
 */

/**
 * Base URL of the deployed Cloudflare Worker.
 *
 * This is the worker that serves both the CORS proxy and the admin
 * dashboard's shared store, so the two halves of the app always talk to
 * the same deployment.
 */
export const PROXY_BASE = 'https://tv-pro.dipraj-mitra123.workers.dev/'

/**
 * The proxy bases the app knows about.
 *
 * A module-level set rather than a parameter threaded through every call
 * site: the proxy choice is global app state, and the call sites (the player,
 * the stream probe, the playlist loader) all need the same value. The set is
 * refreshed whenever the user's configuration changes.
 */
let knownProxyBases: string[] = [PROXY_BASE]

/**
 * Registers the proxy bases the app should treat as "already proxied".
 *
 * Replacing the set wholesale (rather than appending) means a removed
 * endpoint stops being recognised as a proxy immediately.
 */
export function setKnownProxyBases(bases: string[]): void {
  const normalized = bases
    .map(normalizeBase)
    .filter((base): base is string => base !== null)

  knownProxyBases = normalized.length > 0 ? normalized : [normalizeBase(PROXY_BASE) as string]
}

/**
 * Trims a proxy base URL into the form used for building and comparing URLs.
 *
 * The trailing slash is removed so that a base and a base-with-slash
 * produce the same result — otherwise `https://host/?url=x` and
 * `https://host?url=x` would both be valid but different strings.
 *
 * Returns null when the value is not a usable absolute URL.
 */
export function normalizeBase(base: string): string | null {
  const trimmed = base.trim()
  if (!trimmed) return null

  try {
    const url = new URL(trimmed)
    // Only http(s) proxies can be fetched from the browser.
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    // Keep the path (a local proxy may live under `/proxy`), but drop the
    // trailing slash and any query string.
    const path = url.pathname.replace(/\/+$/, '')
    return `${url.origin}${path}`
  } catch {
    return null
  }
}

/**
 * Wraps a target URL in the CORS proxy.
 *
 * Idempotent: a URL that already points at a known proxy is returned
 * unchanged. This matters because the worker rewrites the URLs inside an
 * `.m3u8` playlist, and because a playlist may already have been proxied
 * upstream — wrapping it twice produces a self-referential URL that 404s.
 *
 * @param streamUrl Absolute URL of the playlist, manifest or segment.
 * @param useProxy  When false the URL is returned unchanged.
 * @param base      The proxy base to route through. Defaults to the first
 *                  known proxy.
 */
export function getProxiedUrl(streamUrl: string, useProxy: boolean, base?: string): string {
  if (!useProxy) return streamUrl
  if (!streamUrl) return streamUrl
  if (isProxiedUrl(streamUrl)) return streamUrl

  const target = base ? normalizeBase(base) : knownProxyBases[0]
  if (!target) return streamUrl

  // The target is appended as a query parameter. The trailing slash is
  // harmless for both a root-mounted proxy (the Cloudflare Worker) and one
  // mounted under a path (e.g. `/proxy`).
  return `${target}/?url=${encodeURIComponent(streamUrl)}`
}

/**
 * Returns true when a URL is already pointing at a known proxy.
 *
 * Used to avoid double-wrapping: the worker rewrites the URLs inside an
 * `.m3u8` playlist so its segments already point at the proxy.
 *
 * The check is against every configured proxy, not just the default one —
 * a stream proxied through the local proxy must not be wrapped again when
 * the user switches to the cloud proxy.
 */
export function isProxiedUrl(url: string): boolean {
  const normalized = normalizeBase(url)
  if (!normalized) return false

  return knownProxyBases.some((base) => {
    // The URL must be the proxy itself, optionally with a query string —
    // not merely a path that starts with the same characters.
    const withoutQuery = normalized.split('?')[0]
    return withoutQuery === base || withoutQuery.startsWith(`${base}/`)
  })
}

/**
 * Unwraps a proxied URL back to its original target.
 *
 * Returns null when the URL was not produced by a known proxy.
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
