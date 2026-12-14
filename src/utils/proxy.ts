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

import type { ProxyEndpoint, ProxyMode } from '../types'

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

  // The idempotence check has to know the base that is about to be used.
  // A base that is not registered is still a base the URL is about to be
  // wrapped with, and recognising it keeps a second wrap from producing a
  // self-referential URL.
  if (isProxiedUrl(streamUrl, base)) return streamUrl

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
 * the user switches to the cloud proxy. The base that is about to be used
 * is checked as well, so a proxy that has not been registered is still
 * recognised.
 *
 * @param url  The URL to inspect.
 * @param base The proxy base that is about to be used, if any.
 */
export function isProxiedUrl(url: string, base?: string): boolean {
  const normalized = normalizeBase(url)
  if (!normalized) return false

  const bases = base ? [...knownProxyBases, normalizeBase(base)] : knownProxyBases

  return bases.some((candidate) => {
    if (!candidate) return false

    // The URL must be the proxy itself, optionally with a query string —
    // not merely a path that starts with the same characters.
    const withoutQuery = normalized.split('?')[0]
    return withoutQuery === candidate || withoutQuery.startsWith(`${candidate}/`)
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

/**
 * Whether a URL must be routed through the proxy because the page is served
 * over `https://` and the URL is plain `http://`.
 *
 * The browser blocks such a subresource outright — it is not a fallback, it
 * is a hard block — so the proxy is the only way to play the stream.
 *
 * Returns false when the page itself is served over `http://` (a local
 * development server), where a plain `http://` stream loads fine.
 */
export function needsProxyForMixedContent(url: string): boolean {
  if (typeof window === 'undefined') return false
  if (window.location.protocol !== 'https:') return false
  return url.startsWith('http://')
}

/**
 * The proxy endpoint to route a playlist's requests through.
 *
 * A playlist's own pin wins over the global selection — the pin is what
 * "Proxy for the current playlist" sets. When nothing is pinned, the globally
 * active endpoint is used.
 *
 * The rule lives here rather than at each call site because two very
 * different paths need it: the viewer's own playlist and the admin's curated
 * playlists. They have to resolve to the same endpoint, or a playlist the
 * admin published would load for the admin and fail for everybody else.
 *
 * @param endpoints The configured proxy endpoints.
 * @param activeId  The globally active endpoint id.
 * @param pinnedId  The endpoint id pinned to this playlist, if any.
 */
export function resolveProxyBase(
  endpoints: ProxyEndpoint[],
  activeId: string,
  pinnedId?: string | null,
): string | undefined {
  const pinned = pinnedId ? endpoints.find((endpoint) => endpoint.id === pinnedId) : undefined
  if (pinned) return pinned.url

  const active = endpoints.find((endpoint) => endpoint.id === activeId)
  return active?.url ?? endpoints[0]?.url
}

/**
 * Fetches a playlist as text, retrying through the proxy when the direct
 * request fails.
 *
 * The URL's extension is never consulted: playlists are routinely served as
 * `.txt` (GitHub Gist raw links) or from an extensionless path, so the body
 * is read as text and judged by its content.
 *
 * The direct attempt is tried first even in `auto` mode, so a provider that
 * does send CORS headers is fetched without the proxy. When it fails — a CORS
 * failure, a network error, or a non-2xx status — the proxy is used instead.
 *
 * @param url   The playlist URL. Any extension is accepted.
 * @param mode  The user's proxy mode.
 * @param base  The proxy base to route through. Defaults to the first known.
 */
export async function fetchPlaylistText(
  url: string,
  mode: ProxyMode,
  base?: string,
): Promise<{ text: string; viaProxy: boolean }> {
  const direct = () => readText(url)
  const proxied = () => readText(getProxiedUrl(url, true, base))

  if (mode === 'direct') {
    return { text: await direct(), viaProxy: false }
  }

  if (mode === 'proxy') {
    return { text: await proxied(), viaProxy: true }
  }

  try {
    return { text: await direct(), viaProxy: false }
  } catch {
    // The direct request failed — most often CORS, since the provider did not
    // send `Access-Control-Allow-Origin`. The proxy is the fallback.
    return { text: await proxied(), viaProxy: true }
  }
}

/**
 * Reads a URL as text, failing on a non-2xx status.
 *
 * The status is checked before the body is read so an HTML error page is
 * reported as an HTTP error rather than as a malformed playlist.
 */
async function readText(url: string): Promise<string> {
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`)
  }

  return response.text()
}
