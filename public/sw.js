/**
 * The service worker.
 *
 * It exists for one reason: to make the app open instantly and work when the
 * network is slow. The app shell — the HTML, the CSS, the JavaScript — is
 * cached on install and served from the cache when it is available.
 *
 * What it deliberately does NOT do:
 *
 * - **It never touches a stream request.** Playlists, manifests and media
 *   segments are live data; caching them would serve a stale stream, and a
 *   stale HLS manifest is worse than no stream at all. Only same-origin
 *   requests for the app's own assets are handled here.
 * - **It never caches a cross-origin request.** The playlist and stream
 *   origins are third-party and are the proxy's business, not the service
 *   worker's.
 * - **It never caches an API response.** The shared store's dataset is live
 *   content the admin publishes; serving a cached copy would hide the most
 *   recent publish.
 *
 * The strategy is therefore deliberately boring: cache-first for the app
 * shell, network-only for everything else.
 */

const CACHE_NAME = 'tvpro-shell-v1'

/**
 * The app shell — the files that make up the app itself.
 *
 * These are the same paths Vite emits, and they are listed explicitly rather
 * than globbed because the shell is small and a stale entry in it is what
 * makes a deploy look like it did not ship.
 */
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      // Each asset is added on its own: one missing file must not fail the
      // whole install and leave the app with no cache at all.
      await Promise.all(
        SHELL_ASSETS.map((url) =>
          cache.add(url).catch(() => {
            // The asset is optional. Its absence is not a reason to refuse
            // to install.
          }),
        ),
      )
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Drop the caches of older versions, so a deploy does not leave the
      // previous bundle behind.
      const names = await caches.keys()
      await Promise.all(
        names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)),
      )
      await self.clients.claim()
    })(),
  )
})

/**
 * Whether a request is for the app's own shell.
 *
 * Same origin, and a navigation or a static asset — never an API call and
 * never a media file.
 */
function isShellRequest(request) {
  if (request.method !== 'GET') return false

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return false

  // The shared store and any other API path is always live.
  if (url.pathname.startsWith('/api/')) return false

  // Media and manifest files are live data, even when they are served from
  // the app's own origin.
  if (/\.(m3u8?|ts|m4s|mp4|webm|xml|xml\.gz)$/i.test(url.pathname)) return false

  return true
}

self.addEventListener('fetch', (event) => {
  const { request } = event

  if (!isShellRequest(request)) return

  event.respondWith(
    (async () => {
      const cached = await caches.match(request)
      if (cached) return cached

      try {
        const response = await fetch(request)
        // Only a successful, non-partial response is worth keeping.
        if (response.ok && response.type === 'basic') {
          const cache = await caches.open(CACHE_NAME)
          cache.put(request, response.clone())
        }
        return response
      } catch (error) {
        // Offline and not in the cache: a navigation falls back to the cached
        // shell so the app still opens. Everything else just fails.
        if (request.mode === 'navigate') {
          const shell = await caches.match('/index.html')
          if (shell) return shell
        }
        throw error
      }
    })(),
  )
})
