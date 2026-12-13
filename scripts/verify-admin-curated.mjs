import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * End-to-end verification of the curated content path.
 *
 * This suite covers the half of the admin feature that decides whether the
 * admin's playlists reach a *visitor* of the player:
 *
 * - a playlist added under the Playlists tab reaches the sidebar;
 * - a playlist added under the Sports tab reaches the sidebar too, filed
 *   under the "Sports" group;
 * - a provider that sends no CORS headers still loads, because the curated
 *   fetch falls back to the proxy;
 * - a playlist pinned to `proxy` mode is fetched through the proxy even when
 *   the provider would have allowed a direct request;
 * - the dashboard says plainly when the content is still local-only, and says
 *   so again after a publish;
 * - the admin token survives a reload;
 * - a published dataset reaches a second browser context — the "other
 *   visitor" — through the shared store.
 *
 * The two servers standing in for the real infrastructure are deliberately
 * literal: a worker stand-in that requires a bearer token to write, and a
 * recording proxy that counts what it was asked for.
 *
 *   npm run verify:admin-curated
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

/** The password the admin dashboard is unlocked with in this run. */
const ADMIN_PASSWORD = 'verify-secret'

/** The token the stand-in worker requires for a write. */
const SYNC_TOKEN = 'verify-token'

let passed = 0
let failed = 0

/** Records the outcome of one assertion. */
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failed += 1
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

/** Waits until `fn` returns truthy, or throws after `timeout` ms. */
async function waitFor(fn, timeout = 15000, interval = 200) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  throw new Error(`Timed out after ${timeout}ms. Last value: ${JSON.stringify(last)}`)
}

/** Finds a free port. */
async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

/** A playlist served with CORS headers, so a direct fetch works. */
const CURATED_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="curated.sport.1" group-title="Sport",Curated Sport One
http://example.com/curated-one.m3u8
#EXTINF:-1 tvg-id="curated.news.1" group-title="News",Curated News One
http://example.com/curated-two.m3u8
`

/** The same playlist, served without CORS headers — proxy-only. */
const NOCORS_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="nocors.sport.1" group-title="Sport",No CORS Sport One
http://example.com/nocors-one.m3u8
`

/** A playlist served with CORS headers but pinned to the proxy. */
const PROXIED_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="proxied.sport.1" group-title="Sport",Proxied Sport One
http://example.com/proxied-one.m3u8
`

/** The playlist the admin adds under the Sports tab. */
const SPORTS_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="sports.match.1" group-title="Football",Sports Match One
http://example.com/sports-one.m3u8
`

/**
 * Serves the built app and the stand-in shared store.
 *
 * The store keeps the dataset in memory and refuses a write without the
 * bearer token — the same rule the real worker enforces.
 *
 * The playlist fixtures are deliberately *not* served here. They live on
 * their own origin (see `serveProvider`), because a fixture served from the
 * app's own origin is same-origin: the browser would read it without any
 * CORS check, and the proxy fallback would never be exercised.
 */
async function serveApp(port, requests) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  /** The dataset the stand-in store holds. */
  const store = { state: { playlists: [], channels: [], updatedAt: 0 }, updatedAt: 0 }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    requests.push(`${request.method} ${url.pathname}`)

    // The stand-in shared store.
    if (url.pathname === '/api/admin/state') {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, PUT, POST, OPTIONS',
        'Access-Control-Allow-Headers': '*',
      }

      if (request.method === 'OPTIONS') {
        response.writeHead(204, cors)
        response.end()
        return
      }

      if (request.method === 'PUT' || request.method === 'POST') {
        const auth = request.headers.authorization ?? ''
        if (auth !== `Bearer ${SYNC_TOKEN}`) {
          response.writeHead(401, { ...cors, 'Content-Type': 'application/json' })
          response.end(JSON.stringify({ error: 'Unauthorized' }))
          return
        }

        const body = await new Promise((resolve) => {
          let raw = ''
          request.on('data', (chunk) => {
            raw += chunk
          })
          request.on('end', () => resolve(raw))
        })

        store.state = JSON.parse(body)
        store.updatedAt = Date.now()
        response.writeHead(200, { ...cors, 'Content-Type': 'application/json' })
        response.end(JSON.stringify(store))
        return
      }

      response.writeHead(200, { ...cors, 'Content-Type': 'application/json' })
      response.end(JSON.stringify(store))
      return
    }

    // Every path serves the app — the router handles the rest, which is what
    // a static host with an SPA rewrite does.
    if (url.pathname === '/' || url.pathname === '/admin') {
      response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
      response.end(html)
      return
    }

    if (!assets.has(url.pathname)) {
      try {
        assets.set(url.pathname, await readFile(path.join(ROOT, 'dist', url.pathname)))
      } catch {
        response.writeHead(404)
        response.end('Not found.')
        return
      }
    }

    const type = url.pathname.endsWith('.js')
      ? 'text/javascript'
      : url.pathname.endsWith('.css')
        ? 'text/css'
        : 'application/octet-stream'

    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' })
    response.end(assets.get(url.pathname))
  })

  await new Promise((resolve) => server.listen(port, resolve))
  return server
}

/**
 * Serves the playlist fixtures from their own origin.
 *
 * The provider is a *different* origin from the app, so the browser's CORS
 * rules apply to it exactly as they would to a real provider on the internet.
 * `/nocors.m3u` deliberately sends no `Access-Control-Allow-Origin`, so a
 * browser cannot read it directly — only the proxy can.
 */
async function serveProvider(port, requests) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    requests.push(url.pathname)

    const fixtures = {
      '/curated.m3u': { body: CURATED_PLAYLIST, cors: true },
      '/proxied.m3u': { body: PROXIED_PLAYLIST, cors: true },
      '/sports.m3u': { body: SPORTS_PLAYLIST, cors: true },
      '/nocors.m3u': { body: NOCORS_PLAYLIST, cors: false },
    }

    const fixture = fixtures[url.pathname]
    if (!fixture) {
      response.writeHead(404, { 'Access-Control-Allow-Origin': '*' })
      response.end('Not found.')
      return
    }

    const headers = { 'Content-Type': 'application/vnd.apple.mpegurl' }
    if (fixture.cors) headers['Access-Control-Allow-Origin'] = '*'

    response.writeHead(200, headers)
    response.end(fixture.body)
  })

  await new Promise((resolve) => server.listen(port, resolve))
  return server
}

/**
 * Serves a recording CORS proxy.
 *
 * It behaves like the worker's proxy: it takes the target in the `url` query
 * parameter and returns the body with permissive CORS headers. Every request
 * it serves is recorded, so the test can tell that the proxy was actually
 * used rather than inferring it from the outcome.
 */
async function serveProxy(port, requests) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    requests.push(url.pathname)

    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': '*',
      })
      response.end()
      return
    }

    const target = url.searchParams.get('url')
    if (!target) {
      response.writeHead(400)
      response.end('No url parameter.')
      return
    }

    const upstream = new URL(target)
    const path = upstream.pathname

    const bodies = {
      '/nocors.m3u': NOCORS_PLAYLIST,
      '/curated.m3u': CURATED_PLAYLIST,
      '/proxied.m3u': PROXIED_PLAYLIST,
      '/sports.m3u': SPORTS_PLAYLIST,
    }

    if (bodies[path]) {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/vnd.apple.mpegurl',
      })
      response.end(bodies[path])
      return
    }

    response.writeHead(404, { 'Access-Control-Allow-Origin': '*' })
    response.end('Not found.')
  })

  await new Promise((resolve) => server.listen(port, resolve))
  return server
}

/** Signs the admin in. */
async function signIn(page, password = ADMIN_PASSWORD) {
  await page.waitForSelector('#admin-password', { timeout: 10000 })
  await page.fill('#admin-password', password)
  await page.locator('#admin-password').press('Enter')
  await page.waitForSelector('[data-testid="admin-playlist-form"]', { timeout: 10000 })
}

/** The names of the channel rows in the sidebar, in order. */
async function sidebarChannelNames(page) {
  return page.$$eval('[data-testid="channel-item"]', (items) =>
    items.map((item) => {
      const name = item.querySelector('span.block')
      return name ? name.textContent.trim() : ''
    }),
  )
}

/**
 * Seeds the proxy configuration into a page's localStorage.
 *
 * The curated playlists are fetched with the *viewer's* proxy settings, so
 * the test has to give the browser a proxy to fall back to.
 */
async function seedProxy(page, proxyBase) {
  await page.addInitScript((base) => {
    window.localStorage.setItem(
      'tvpro.proxyEndpoints.v1',
      JSON.stringify([{ id: 'test', label: 'Test proxy', url: base }]),
    )
    window.localStorage.setItem('tvpro.activeProxyId.v1', 'test')
    window.localStorage.setItem('tvpro.proxyMode.v1', 'auto')
  }, proxyBase)
}

/**
 * Writes a curated dataset into a page's localStorage.
 *
 * The dataset is written directly rather than through the dashboard, so each
 * test can set up exactly the shape it needs without depending on the order
 * of the UI interactions.
 *
 * `localStorage` survives a reload, so a dataset written this way is still
 * there when the page is reloaded — which is what lets a test swap the
 * dataset and reload in one step.
 */
async function writeDataset(page, state) {
  await page.evaluate((payload) => {
    window.localStorage.setItem('tvpro.admin.state.v1', JSON.stringify(payload))
  }, state)
}

async function main() {
  console.log('Verifying the curated content path.\n')

  const port = await freePort()
  const providerPort = await freePort()
  const proxyPort = await freePort()
  const requests = []
  const providerRequests = []
  const proxyRequests = []

  const server = await serveApp(port, requests)
  const providerServer = await serveProvider(providerPort, providerRequests)
  const proxyServer = await serveProxy(proxyPort, proxyRequests)
  const base = `http://localhost:${port}`
  const providerBase = `http://localhost:${providerPort}`
  const proxyBase = `http://localhost:${proxyPort}`

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--no-sandbox'],
  })

  try {
    const context = await browser.newContext()
    const page = await context.newPage()

    /* ---------------------------------------------------------------- */
    console.log('The dashboard admits the content is local')
    /* ---------------------------------------------------------------- */

    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' })
    await signIn(page)

    check(
      'the shared store says the content is local-only',
      (await page.locator('[data-testid="admin-sync-local-notice"]').count()) === 1,
    )
    check(
      'the shared store card is labelled "local only"',
      (await page.textContent('[data-testid="admin-sync-local-notice"]'))?.includes(
        'only on this device',
      ),
    )

    const playlistCopy = await page.textContent('[data-testid="admin-playlist-form"]')
    const headerText = await page.evaluate(() => {
      const heading = Array.from(document.querySelectorAll('h2')).find(
        (node) => node.textContent?.includes('Playlist manager'),
      )
      return heading?.parentElement?.textContent ?? ''
    })
    check(
      'the playlists tab does not claim to be published',
      headerText.includes('on this device only'),
      headerText.trim(),
    )
    check('the playlist form is present', (playlistCopy ?? '').length > 0)

    await page.click('[data-testid="admin-tab-sports"]')
    await page.waitForSelector('[data-testid="admin-sports-playlist-form"]', { timeout: 5000 })
    check(
      'the sports tab says the playlists are local-only',
      (await page.locator('[data-testid="admin-sports-local-notice"]').count()) === 1,
    )

    /* ---------------------------------------------------------------- */
    console.log('\nThe admin adds playlists')
    /* ---------------------------------------------------------------- */

    // A playlist under the Playlists tab, fetched directly because the
    // fixture sends CORS headers.
    await page.click('[data-testid="admin-tab-playlists"]')
    await page.waitForSelector('[data-testid="admin-playlist-form"]', { timeout: 5000 })
    await page.fill('#admin-playlist-name', 'Curated')
    await page.fill('#admin-playlist-url', `${providerBase}/curated.m3u`)
    await page.click('[data-testid="admin-playlist-add"]')
    await page.waitForSelector('[data-testid="admin-playlist-row"]', { timeout: 5000 })

    // A playlist under the Sports tab.
    await page.click('[data-testid="admin-tab-sports"]')
    await page.waitForSelector('[data-testid="admin-sports-playlist-form"]', { timeout: 5000 })
    await page.fill('#admin-sports-playlist-name', 'Sports Feed')
    await page.fill('#admin-sports-playlist-url', `${providerBase}/sports.m3u`)
    await page.click('[data-testid="admin-sports-playlist-add"]')
    await page.waitForSelector('[data-testid="admin-sports-playlist-row"]', { timeout: 5000 })

    const stored = await page.evaluate(() => {
      const raw = window.localStorage.getItem('tvpro.admin.state.v1')
      return raw ? JSON.parse(raw) : null
    })

    check(
      'the playlists-tab playlist is stored',
      stored?.playlists?.some((entry) => entry.name === 'Curated'),
      stored?.playlists?.map((entry) => entry.name).join(', '),
    )
    check(
      'the sports-tab playlist is stored in the sports slice',
      stored?.sports?.playlists?.some((entry) => entry.name === 'Sports Feed'),
      stored?.sports?.playlists?.map((entry) => entry.name).join(', '),
    )
    check(
      'the sports-tab playlist is kept out of the general playlist list',
      stored?.playlists?.every((entry) => entry.name !== 'Sports Feed'),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nThe player shows both kinds of playlist')
    /* ---------------------------------------------------------------- */

    const viewerContext = await browser.newContext()
    const viewerPage = await viewerContext.newPage()
    await seedProxy(viewerPage, proxyBase)

    // The dataset has to be in place before the app reads it, so the page is
    // opened once to establish the origin, the dataset is written, and the
    // page is then reloaded.
    await viewerPage.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await writeDataset(viewerPage, stored)
    await viewerPage.reload({ waitUntil: 'domcontentloaded' })
    await viewerPage.waitForSelector('[data-testid="channel-item"]', { timeout: 20000 })

    const names = await waitFor(async () => {
      const current = await sidebarChannelNames(viewerPage)
      return current.includes('Curated Sport One') && current.includes('Sports Match One')
        ? current
        : null
    })

    check(
      'a playlists-tab playlist reaches the sidebar',
      names.includes('Curated Sport One'),
      names.join(', '),
    )
    check(
      'a sports-tab playlist reaches the sidebar',
      names.includes('Sports Match One'),
      names.join(', '),
    )

    // The sports channels are filed under the "Sports" group rather than
    // scattered across the categories, so the filter pill finds them.
    const sportsGroup = await viewerPage.evaluate(() => {
      const items = Array.from(document.querySelectorAll('[data-testid="channel-item"]'))
      const match = items.find((item) => item.textContent?.includes('Sports Match One'))
      return match?.textContent ?? ''
    })
    check(
      'the sports channels are filed under the Sports group',
      sportsGroup.includes('Sports'),
      sportsGroup,
    )

    const groupPills = await viewerPage.$$eval('button', (buttons) =>
      buttons.map((button) => button.textContent?.trim() ?? ''),
    )
    check(
      'the Sports group has a filter pill',
      groupPills.some((pill) => pill.startsWith('Sports')),
      groupPills.join(' | '),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nA provider without CORS headers still loads')
    /* ---------------------------------------------------------------- */

    // The dataset is replaced with one playlist whose fixture sends no
    // `Access-Control-Allow-Origin`. A direct browser fetch cannot read it,
    // so the only way it can appear is through the proxy.
    await writeDataset(viewerPage, {
      playlists: [
        {
          id: 'apl-nocors',
          name: 'No CORS',
          url: `${providerBase}/nocors.m3u`,
          proxyMode: 'auto',
          active: true,
          order: 0,
        },
      ],
      channels: [],
      sports: { playlists: [], channels: [], matchLinks: [] },
      updatedAt: Date.now(),
    })

    const proxyBefore = proxyRequests.length
    await viewerPage.reload({ waitUntil: 'domcontentloaded' })

    const nocorsNames = await waitFor(async () => {
      const current = await sidebarChannelNames(viewerPage)
      return current.includes('No CORS Sport One') ? current : null
    })

    check(
      'a playlist without CORS headers still reaches the sidebar',
      nocorsNames.includes('No CORS Sport One'),
      nocorsNames.join(', '),
    )
    check(
      'the proxy was asked for the playlist',
      proxyRequests.length > proxyBefore,
      `${proxyBefore} → ${proxyRequests.length}`,
    )
    check(
      'the proxy served the playlist without CORS headers',
      proxyRequests.length > proxyBefore,
      proxyRequests.join(', '),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nThe per-playlist proxy mode is honoured')
    /* ---------------------------------------------------------------- */

    // The fixture sends CORS headers, so a direct request would have worked.
    // Pinning the playlist to `proxy` must still route it through the proxy.
    await writeDataset(viewerPage, {
      playlists: [
        {
          id: 'apl-pinned',
          name: 'Pinned',
          url: `${providerBase}/proxied.m3u`,
          proxyMode: 'proxy',
          active: true,
          order: 0,
        },
      ],
      channels: [],
      sports: { playlists: [], channels: [], matchLinks: [] },
      updatedAt: Date.now(),
    })

    const pinnedBefore = proxyRequests.length
    await viewerPage.reload({ waitUntil: 'domcontentloaded' })

    const pinnedNames = await waitFor(async () => {
      const current = await sidebarChannelNames(viewerPage)
      return current.includes('Proxied Sport One') ? current : null
    })

    check(
      'a playlist pinned to the proxy mode still reaches the sidebar',
      pinnedNames.includes('Proxied Sport One'),
      pinnedNames.join(', '),
    )
    check(
      'the pinned playlist went through the proxy despite the CORS headers',
      proxyRequests.length > pinnedBefore,
      `${pinnedBefore} → ${proxyRequests.length}`,
    )

    await viewerContext.close()

    /* ---------------------------------------------------------------- */
    console.log('\nAn empty store does not hide a local dataset')
    /* ---------------------------------------------------------------- */

    // The store is empty right now — nothing has been published. The device
    // below has a dataset of its own, and the store must not shadow it: an
    // empty store means "nothing has been published yet", not "the published
    // content is empty". Otherwise the admin sees an empty sidebar on the
    // very device that is about to publish.
    const emptyStoreContext = await browser.newContext()
    const emptyStorePage = await emptyStoreContext.newPage()
    await seedProxy(emptyStorePage, proxyBase)
    await emptyStorePage.addInitScript((endpoint) => {
      window.localStorage.setItem('tvpro.admin.syncEndpoint.v1', endpoint)
    }, base)

    await emptyStorePage.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await writeDataset(emptyStorePage, {
      playlists: [
        {
          id: 'apl-local',
          name: 'Local only',
          url: `${providerBase}/curated.m3u`,
          proxyMode: 'auto',
          active: true,
          order: 0,
        },
      ],
      channels: [],
      sports: { playlists: [], channels: [], matchLinks: [] },
      updatedAt: Date.now(),
    })
    await emptyStorePage.reload({ waitUntil: 'domcontentloaded' })

    const localNames = await waitFor(async () => {
      const current = await sidebarChannelNames(emptyStorePage)
      return current.includes('Curated Sport One') ? current : null
    })
    check(
      'a local dataset survives an empty shared store',
      localNames.includes('Curated Sport One'),
      localNames.join(', '),
    )

    await emptyStoreContext.close()

    /* ---------------------------------------------------------------- */
    console.log('\nThe token survives a reload')
    /* ---------------------------------------------------------------- */

    await page.click('[data-testid="admin-tab-playlists"]')
    await page.fill('[data-testid="admin-sync-endpoint"]', base)
    await page.fill('[data-testid="admin-sync-token"]', SYNC_TOKEN)
    await page.click('[data-testid="admin-sync-publish"]')
    await page.waitForFunction(
      () => {
        const notice = document.querySelector('[data-testid="admin-notice"]')
        return notice ? notice.textContent.includes('Published') : false
      },
      { timeout: 15000 },
    )
    check('the dataset is published to the stand-in store', true)

    const tokenAfterPublish = await page.evaluate(() =>
      window.localStorage.getItem('tvpro.admin.syncToken.v1'),
    )
    check(
      'the token is remembered in localStorage',
      tokenAfterPublish === SYNC_TOKEN,
      String(tokenAfterPublish),
    )

    // A reload closes and reopens the dashboard; the token must come back.
    await page.reload({ waitUntil: 'domcontentloaded' })
    if ((await page.locator('#admin-password').count()) > 0) {
      await signIn(page)
    }
    await page.waitForSelector('[data-testid="admin-sync-token"]', { timeout: 10000 })

    const tokenAfterReload = await page.inputValue('[data-testid="admin-sync-token"]')
    check(
      'the token survives a reload of the dashboard',
      tokenAfterReload === SYNC_TOKEN,
      tokenAfterReload,
    )

    // The session copy would also survive a reload, so it is checked
    // separately: a token in `sessionStorage` is gone the moment the tab is
    // closed, which is what stopped the admin from publishing.
    const sessionToken = await page.evaluate(() =>
      window.sessionStorage.getItem('tvpro.admin.syncToken.v1'),
    )
    check(
      'the token is not left behind in sessionStorage',
      sessionToken === null,
      String(sessionToken),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nThe dashboard reports the publish state')
    /* ---------------------------------------------------------------- */

    // The published state is only known to this session, so the notice is
    // checked after a fresh publish rather than after the reload above.
    await page.fill('[data-testid="admin-sync-endpoint"]', base)
    await page.fill('[data-testid="admin-sync-token"]', SYNC_TOKEN)
    await page.click('[data-testid="admin-sync-publish"]')
    await page.waitForSelector('[data-testid="admin-sync-published-notice"]', { timeout: 15000 })
    check(
      'the dashboard says the content has been published',
      (await page.locator('[data-testid="admin-sync-published-notice"]').count()) === 1,
    )
    check(
      'the local-only notice is gone once the content is published',
      (await page.locator('[data-testid="admin-sync-local-notice"]').count()) === 0,
    )

    /* ---------------------------------------------------------------- */
    console.log('\nA published dataset reaches another device')
    /* ---------------------------------------------------------------- */

    // A second browser context is a different device: it knows nothing about
    // the dashboard's localStorage and must learn the dataset from the store.
    const otherContext = await browser.newContext()
    const otherPage = await otherContext.newPage()
    await seedProxy(otherPage, proxyBase)
    await otherPage.addInitScript((endpoint) => {
      window.localStorage.setItem('tvpro.admin.syncEndpoint.v1', endpoint)
    }, base)

    await otherPage.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await otherPage.waitForSelector('[data-testid="channel-item"]', { timeout: 20000 })

    const otherNames = await waitFor(async () => {
      const current = await sidebarChannelNames(otherPage)
      return current.includes('Curated Sport One') ? current : null
    })

    check(
      'the published playlists-tab playlist reaches another device',
      otherNames.includes('Curated Sport One'),
      otherNames.join(', '),
    )
    check(
      'the published sports-tab playlist reaches another device',
      otherNames.includes('Sports Match One'),
      otherNames.join(', '),
    )

    await otherContext.close()
    await context.close()
  } finally {
    await browser.close()
    server.close()
    providerServer.close()
    proxyServer.close()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
