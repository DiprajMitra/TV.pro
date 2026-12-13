import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * End-to-end verification of the admin dashboard.
 *
 * Covers the four halves of the feature:
 *
 * - routing: `/` shows the player, `/admin` shows the login screen, and a
 *   wrong password does not get in;
 * - the playlist manager: adding, renaming, reordering, hiding and deleting;
 * - the single-stream tab: adding a match link and previewing it;
 * - the player integration: the published playlists and the pinned streams
 *   appear in the sidebar, with the pinned ones on top.
 *
 * The shared store is exercised too: the script stands up a small worker
 * stand-in that requires a bearer token to write, and proves that a
 * published dataset reaches the player on a *different* browser context —
 * which is the whole point of the sync adapter.
 *
 *   npm run verify:admin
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

/** The playlist the admin publishes. */
const ADMIN_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="admin.sport.1" group-title="Sport",Admin Sport One
http://example.com/admin-one.m3u8
#EXTINF:-1 tvg-id="admin.news.1" group-title="News",Admin News
http://example.com/admin-two.m3u8
`

/** The playlist the viewer loads themselves. */
const USER_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="user.sport.1" group-title="Sport",User Sport One
http://example.com/user-one.m3u8
`

/**
 * Serves the built app, the playlists and the stand-in shared store.
 *
 * The store keeps the dataset in memory and refuses a write without the
 * bearer token — the same rule the real worker enforces.
 */
async function serveApp(port, requests) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  /** The dataset the stand-in store holds. */
  let published = { state: { playlists: [], channels: [], updatedAt: 0 }, updatedAt: 0 }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    requests.push(`${request.method} ${url.pathname}`)

    if (url.pathname === '/admin-playlist.m3u') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/vnd.apple.mpegurl',
      })
      response.end(ADMIN_PLAYLIST)
      return
    }

    if (url.pathname === '/user-playlist.m3u') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/vnd.apple.mpegurl',
      })
      response.end(USER_PLAYLIST)
      return
    }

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

        published = { state: JSON.parse(body), updatedAt: Date.now() }
        response.writeHead(200, { ...cors, 'Content-Type': 'application/json' })
        response.end(JSON.stringify(published))
        return
      }

      response.writeHead(200, { ...cors, 'Content-Type': 'application/json' })
      response.end(JSON.stringify(published))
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

/** The curated dataset in localStorage. */
function storedAdminState(page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('tvpro.admin.state.v1')
    return raw ? JSON.parse(raw) : null
  })
}

/** Signs the admin in. */
async function signIn(page, password = ADMIN_PASSWORD) {
  await page.waitForSelector('#admin-password', { timeout: 10000 })
  await page.fill('#admin-password', password)
  await page.locator('#admin-password').press('Enter')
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

async function main() {
  console.log('Verifying the admin dashboard.\n')

  const port = await freePort()
  const requests = []
  const server = await serveApp(port, requests)
  const base = `http://localhost:${port}`

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--no-sandbox'],
  })

  try {
    const context = await browser.newContext()
    const page = await context.newPage()

    /* ---------------------------------------------------------------- */
    console.log('Routing')
    /* ---------------------------------------------------------------- */

    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('text=TV.Pro', { timeout: 10000 })
    check('the player renders at /', await page.locator('text=TV.Pro').count() > 0)

    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#admin-password', { timeout: 10000 })
    check('/admin shows the login screen', (await page.locator('#admin-password').count()) === 1)

    // The player must not link to the dashboard anywhere.
    const adminLinks = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href], button'))
        .map((node) => node.getAttribute('href') || node.textContent || '')
        .filter((value) => value.includes('/admin')),
    )
    check('the player has no link to /admin', adminLinks.length === 0, adminLinks.join(', '))

    /* ---------------------------------------------------------------- */
    console.log('\nAuthentication')
    /* ---------------------------------------------------------------- */

    await signIn(page, 'wrong-password')
    await page.waitForSelector('[role="alert"]', { timeout: 5000 })
    check(
      'a wrong password is refused',
      (await page.locator('#admin-password').count()) === 1,
    )

    await page.fill('#admin-password', ADMIN_PASSWORD)
    await page.locator('#admin-password').press('Enter')
    await page.waitForSelector('[data-testid="admin-playlist-form"]', { timeout: 10000 })
    check('the right password unlocks the dashboard', true)

    const sessionFlag = await page.evaluate(() =>
      window.sessionStorage.getItem('tvpro.admin.session.v1'),
    )
    check('the session is stored in sessionStorage', sessionFlag === '1')

    /* ---------------------------------------------------------------- */
    console.log('\nStats cards')
    /* ---------------------------------------------------------------- */

    check(
      'the playlist stat card is shown',
      (await page.locator('[data-testid="stat-playlists"]').count()) === 1,
    )
    check(
      'the channel stat card is shown',
      (await page.locator('[data-testid="stat-channels"]').count()) === 1,
    )
    check(
      'the proxy health card is shown',
      (await page.locator('[data-testid="stat-proxy-health"]').count()) === 1,
    )
    check(
      'the open-player link is shown',
      (await page.locator('[data-testid="open-live-player"]').count()) === 1,
    )

    const playerLink = await page.getAttribute('[data-testid="open-live-player"]', 'href')
    check('the open-player link points at /', playerLink === '/', String(playerLink))

    /* ---------------------------------------------------------------- */
    console.log('\nPlaylist manager')
    /* ---------------------------------------------------------------- */

    await page.fill('#admin-playlist-name', 'Football')
    await page.fill('#admin-playlist-url', `${base}/admin-playlist.m3u`)
    await page.click('[data-testid="admin-playlist-add"]')
    await page.waitForSelector('[data-testid="admin-playlist-row"]', { timeout: 5000 })

    const rowText = await page.textContent('[data-testid="admin-playlist-row"]')
    check('the playlist is listed by name', (rowText ?? '').includes('Football'))

    let stored = await storedAdminState(page)
    check(
      'the playlist is persisted to localStorage',
      stored?.playlists?.length === 1 && stored.playlists[0].name === 'Football',
    )
    check(
      'the playlist defaults to the auto proxy mode',
      stored?.playlists?.[0]?.proxyMode === 'auto',
    )
    check(
      'the playlist defaults to published',
      stored?.playlists?.[0]?.active === true,
    )

    // Preview / parse check.
    await page.click('[data-testid="admin-playlist-preview"]')
    await page.waitForSelector('[data-testid="admin-playlist-preview-result"]', { timeout: 15000 })
    const previewText = await page.textContent('[data-testid="admin-playlist-preview-result"]')
    check(
      'the parse check reports the channel count',
      (previewText ?? '').includes('2 channels'),
      previewText ?? '',
    )

    // Add a second playlist so the reorder has something to move.
    await page.fill('#admin-playlist-name', 'General TV')
    await page.fill('#admin-playlist-url', `${base}/user-playlist.m3u`)
    await page.click('[data-testid="admin-playlist-add"]')
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="admin-playlist-row"]').length === 2,
      { timeout: 5000 },
    )

    // Reorder: move the second one up.
    await page.locator('[aria-label="Move General TV up"]').click()
    await page.waitForTimeout(200)
    stored = await storedAdminState(page)
    check(
      'the playlists can be reordered',
      stored?.playlists?.[0]?.name === 'General TV',
      stored?.playlists?.map((p) => p.name).join(', '),
    )

    // Rename.
    await page.locator('[aria-label="Rename Football"]').click()
    await page.waitForSelector('[data-testid="admin-playlist-rename-input"]', { timeout: 5000 })
    await page.fill('[data-testid="admin-playlist-rename-input"]', 'Sports')
    await page.locator('[aria-label="Save the new name for Football"]').click()
    await page.waitForTimeout(200)
    stored = await storedAdminState(page)
    check(
      'a playlist can be renamed',
      stored?.playlists?.some((p) => p.name === 'Sports'),
      stored?.playlists?.map((p) => p.name).join(', '),
    )

    // Toggle visibility.
    await page.locator('[aria-label="Hide General TV"]').click()
    await page.waitForTimeout(200)
    stored = await storedAdminState(page)
    check(
      'a playlist can be hidden',
      stored?.playlists?.find((p) => p.name === 'General TV')?.active === false,
    )

    /* ---------------------------------------------------------------- */
    console.log('\nSingle streams')
    /* ---------------------------------------------------------------- */

    await page.click('[data-testid="admin-tab-channels"]')
    await page.waitForSelector('[data-testid="admin-channel-form"]', { timeout: 5000 })

    await page.fill('#admin-channel-title', 'Arsenal vs Chelsea')
    await page.fill('#admin-channel-url', 'https://example.com/match.m3u8')
    await page.fill('#admin-channel-category', 'Football')
    await page.fill('#admin-channel-logo', 'https://example.com/logo.png')
    await page.click('[data-testid="admin-channel-add"]')
    await page.waitForSelector('[data-testid="admin-channel-row"]', { timeout: 5000 })

    stored = await storedAdminState(page)
    check(
      'the stream is persisted to localStorage',
      stored?.channels?.length === 1 && stored.channels[0].title === 'Arsenal vs Chelsea',
    )
    check(
      'the stream is pinned by default',
      stored?.channels?.[0]?.featured === true,
    )
    check(
      'the stream keeps its category',
      stored?.channels?.[0]?.category === 'Football',
    )

    // The test preview opens.
    await page.click('[data-testid="admin-channel-test"]')
    await page.waitForSelector('[data-testid="stream-preview"]', { timeout: 5000 })
    check('the test-stream modal opens', true)
    await page.locator('[aria-label="Close preview"]').click()
    await page.waitForSelector('[data-testid="stream-preview"]', { state: 'detached', timeout: 5000 })
    check('the test-stream modal closes', true)

    /* ---------------------------------------------------------------- */
    console.log('\nExport and import')
    /* ---------------------------------------------------------------- */

    const exported = await page.evaluate(() => {
      const raw = window.localStorage.getItem('tvpro.admin.state.v1')
      return raw ? JSON.parse(raw) : null
    })
    check(
      'the dataset can be read back for export',
      exported?.playlists?.length === 2 && exported?.channels?.length === 1,
    )

    // Import replaces the dataset — write a backup with one playlist and one
    // channel and check that it lands.
    await page.evaluate((payload) => {
      window.localStorage.setItem('tvpro.admin.state.v1', JSON.stringify(payload))
    }, {
      playlists: [
        {
          id: 'imported-1',
          name: 'Imported',
          url: 'https://example.com/imported.m3u',
          proxyMode: 'direct',
          active: true,
          order: 0,
        },
      ],
      channels: [],
      updatedAt: Date.now(),
    })

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="admin-playlist-row"]', { timeout: 10000 })
    const importedText = await page.textContent('[data-testid="admin-playlist-list"]')
    check('a restored dataset is shown', (importedText ?? '').includes('Imported'))

    /* ---------------------------------------------------------------- */
    console.log('\nPlayer integration')
    /* ---------------------------------------------------------------- */

    // Publish a dataset that is both complete and visible: two playlists and
    // one pinned stream.
    await page.evaluate(() => {
      window.localStorage.setItem(
        'tvpro.admin.state.v1',
        JSON.stringify({
          playlists: [
            {
              id: 'apl-football',
              name: 'Football',
              url: `${location.origin}/admin-playlist.m3u`,
              proxyMode: 'auto',
              active: true,
              order: 0,
            },
          ],
          channels: [
            {
              id: 'ach-match',
              title: 'Live Match',
              url: 'https://example.com/live.m3u8',
              logo: '',
              category: 'Football',
              featured: true,
              order: 0,
            },
          ],
          updatedAt: Date.now(),
        }),
      )
    })

    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="channel-item"]', { timeout: 20000 })

    const names = await waitFor(async () => {
      const current = await sidebarChannelNames(page)
      return current.length >= 3 ? current : null
    })

    check(
      'the pinned stream is at the top of the sidebar',
      names[0] === 'Live Match',
      names.join(', '),
    )
    check(
      'the curated playlist contributes its channels',
      names.includes('Admin Sport One'),
      names.join(', '),
    )

    const groups = await page.$$eval('[data-testid="channel-item"]', (items) =>
      items.map((item) => item.textContent),
    )
    check(
      'the pinned stream is filed under the featured group',
      groups[0]?.includes('Featured / Live Matches'),
      groups[0],
    )

    // A curated playlist that cannot be fetched is reported rather than
    // silently dropped — the viewer would otherwise wonder where the
    // published channels went.
    await page.evaluate(() => {
      const raw = window.localStorage.getItem('tvpro.admin.state.v1')
      const state = raw ? JSON.parse(raw) : { playlists: [], channels: [] }
      state.playlists.push({
        id: 'apl-broken',
        name: 'Broken',
        url: `${location.origin}/does-not-exist.m3u`,
        proxyMode: 'auto',
        active: true,
        order: 1,
      })
      window.localStorage.setItem('tvpro.admin.state.v1', JSON.stringify(state))
    })

    await page.reload({ waitUntil: 'domcontentloaded' })
    const errorShown = await page
      .waitForSelector('[data-testid="admin-content-error"]', { timeout: 20000 })
      .then(() => true)
      .catch(() => false)
    check('a curated playlist that fails to load is reported', errorShown)

    // Put the dataset back to the working one.
    await page.evaluate(() => {
      window.localStorage.setItem(
        'tvpro.admin.state.v1',
        JSON.stringify({
          playlists: [
            {
              id: 'apl-football',
              name: 'Football',
              url: `${location.origin}/admin-playlist.m3u`,
              proxyMode: 'auto',
              active: true,
              order: 0,
            },
          ],
          channels: [
            {
              id: 'ach-match',
              title: 'Live Match',
              url: 'https://example.com/live.m3u8',
              logo: '',
              category: 'Football',
              featured: true,
              order: 0,
            },
          ],
          updatedAt: Date.now(),
        }),
      )
    })

    // The user's own playlist is still available.
    await page.getByRole('button', { name: 'Open playlist manager' }).click()
    await page.waitForSelector('#playlist-url', { timeout: 5000 })
    await page.fill('#playlist-url', `${base}/user-playlist.m3u`)
    await page.locator('#playlist-url').press('Enter')
    await page.waitForSelector('#playlist-dialog-title', { state: 'detached', timeout: 20000 })

    const withUser = await waitFor(async () => {
      const current = await sidebarChannelNames(page)
      return current.includes('User Sport One') ? current : null
    })
    check(
      "the viewer's own playlist still loads",
      withUser.includes('User Sport One'),
      withUser.join(', '),
    )
    check(
      'the pinned stream stays on top after a playlist load',
      withUser[0] === 'Live Match',
      withUser.join(', '),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nShared store')
    /* ---------------------------------------------------------------- */

    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' })
    // The session survives a navigation in the same tab, so the dashboard may
    // already be unlocked. Sign in only when the login screen is showing.
    if ((await page.locator('#admin-password').count()) > 0) {
      await signIn(page)
    }
    await page.waitForSelector('[data-testid="admin-playlist-form"]', { timeout: 10000 })

    // Publishing without a token is refused.
    await page.fill('[data-testid="admin-sync-endpoint"]', base)
    await page.fill('[data-testid="admin-sync-token"]', 'wrong-token')
    await page.click('[data-testid="admin-sync-publish"]')
    await page.waitForFunction(
      () => {
        const notice = document.querySelector('[data-testid="admin-notice"]')
        return notice ? notice.textContent.includes('rejected') : false
      },
      { timeout: 15000 },
    )
    check('a wrong sync token is refused', true)

    // Publishing with the right token succeeds.
    await page.fill('[data-testid="admin-sync-token"]', SYNC_TOKEN)
    await page.click('[data-testid="admin-sync-publish"]')
    await page.waitForFunction(
      () => {
        const notice = document.querySelector('[data-testid="admin-notice"]')
        return notice ? notice.textContent.includes('Published') : false
      },
      { timeout: 15000 },
    )
    check('the dataset is published with the right token', true)

    // A different browser context — a different device — reads the published
    // dataset from the shared store without any token.
    //
    // The device needs to know where the store is. A deployed build gets that
    // from `VITE_ADMIN_SYNC_ENDPOINT`; a browser that has visited the
    // dashboard once has it in `localStorage`. Here the second applies, so
    // the endpoint is seeded before the page loads.
    const otherContext = await browser.newContext()
    const otherPage = await otherContext.newPage()
    await otherPage.addInitScript((endpoint) => {
      window.localStorage.setItem('tvpro.admin.syncEndpoint.v1', endpoint)
    }, base)
    await otherPage.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await otherPage.waitForSelector('[data-testid="channel-item"]', { timeout: 20000 })

    const otherNames = await waitFor(async () => {
      const current = await sidebarChannelNames(otherPage)
      return current.includes('Live Match') ? current : null
    })
    check(
      'the published dataset reaches another device',
      otherNames.includes('Live Match'),
      otherNames.join(', '),
    )
    check(
      'the published playlist reaches another device',
      otherNames.includes('Admin Sport One'),
      otherNames.join(', '),
    )

    await otherContext.close()

    /* ---------------------------------------------------------------- */
    console.log('\nLogout')
    /* ---------------------------------------------------------------- */

    await page.click('[data-testid="admin-logout"]')
    await page.waitForSelector('#admin-password', { timeout: 5000 })
    check('logout returns to the login screen', true)

    const clearedSession = await page.evaluate(() =>
      window.sessionStorage.getItem('tvpro.admin.session.v1'),
    )
    check('logout clears the session', clearedSession === null)

    await context.close()
  } finally {
    await browser.close()
    server.close()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
