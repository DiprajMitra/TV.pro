import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

/**
 * End-to-end verification of the playlist manager and the XMLTV guide.
 *
 * Covers the two halves of the feature:
 *
 * - the manager: naming a playlist when it is added, renaming it, switching
 *   between playlists, refreshing one, and pinning a proxy;
 * - the guide: fetching it, matching it to a channel, showing "Now Playing"
 *   and "Up Next", and coping with the four ways a provider can serve a
 *   gzipped guide.
 *
 * The server hands out the same guide four ways — plain, gzipped as
 * `application/gzip`, gzipped but labelled `application/xml`, and plain but
 * announced as `Content-Encoding: gzip` — because the gzip detection has to
 * be right in every combination, and the wrong combination shows the viewer
 * a corrupt guide rather than an error.
 *
 *   npm run verify:epg
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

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

/**
 * The guide.
 *
 * The programmes are timed relative to now, so the "on now" lookup finds the
 * right programme whenever the script runs.
 */
function buildGuide() {
  const now = Date.now()
  const hour = 3600_000

  const stamp = (instant) => {
    const date = new Date(instant)
    const pad = (value) => String(value).padStart(2, '0')
    return (
      `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
      `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())} +0000`
    )
  }

  const programme = (channel, title, from, to) =>
    `  <programme start="${stamp(from)}" stop="${stamp(to)}" channel="${channel}">
    <title>${title}</title>
    <category>General</category>
  </programme>`

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE tv SYSTEM "xmltv.dtd">
<tv generator-info-name="verify">
  <channel id="sport.1">
    <display-name>Sport One</display-name>
  </channel>
  <channel id="news.1">
    <display-name>News &amp; Talk</display-name>
  </channel>
  <channel id="unknown.1">
    <display-name>Unlisted</display-name>
  </channel>
${programme('sport.1', 'Live Match', now - hour, now + hour)}
${programme('sport.1', 'Post Match Analysis', now + hour, now + 2 * hour)}
${programme('news.1', 'Evening News', now - hour, now + hour)}
${programme('news.1', 'Nightly Wrap', now + hour, now + 2 * hour)}
</tv>
`
}

/** The playlist the test loads. Its `tvg-id`s are the ones the guide knows. */
const PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="sport.1" group-title="Sport",Sport One
http://example.com/one.m3u8
#EXTINF:-1 tvg-id="news.1" group-title="News",News Channel
http://example.com/two.m3u8
#EXTINF:-1 tvg-id="unknown.1" group-title="Other",Unlisted Channel
http://example.com/three.m3u8
`

/**
 * Serves the built app, the playlist and the guide.
 *
 * The guide is served four ways so that every branch of the gzip detection
 * is exercised. `requests` records the paths that were asked for, which is
 * how the test proves that a refresh re-fetched the guide.
 */
async function serveApp(port, requests) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  const guide = buildGuide()
  const guideGzipped = gzipSync(Buffer.from(guide))

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    requests.push(url.pathname)

    if (url.pathname === '/playlist.m3u') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/vnd.apple.mpegurl',
      })
      response.end(PLAYLIST)
      return
    }

    // Plain XML.
    if (url.pathname === '/guide.xml') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/xml',
      })
      response.end(guide)
      return
    }

    // Gzipped, announced as gzip.
    if (url.pathname === '/guide.xml.gz') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/gzip',
      })
      response.end(guideGzipped)
      return
    }

    // Gzipped, but announced as XML — the magic bytes have to catch it.
    if (url.pathname === '/guide-mislabelled.xml.gz') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/xml',
      })
      response.end(guideGzipped)
      return
    }

    // Plain, but announced as gzip-encoded — the browser inflates it, so
    // the magic bytes are gone and it must not be inflated a second time.
    if (url.pathname === '/guide-decoded.xml') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/xml',
        'Content-Encoding': 'gzip',
      })
      response.end(gzipSync(Buffer.from(guide)))
      return
    }

    if (url.pathname === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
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

/** The saved playlists in localStorage. */
function storedPlaylists(page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('tvpro.playlists.v1')
    return raw ? JSON.parse(raw) : []
  })
}

/** The id of the active playlist in localStorage. */
function storedActiveId(page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('tvpro.activePlaylistId.v1')
    if (!raw) return null
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  })
}

/** Opens the playlist manager and switches to the Manage tab. */
async function openManageTab(page) {
  // A dialog left open from an earlier step would cover the button.
  if ((await page.locator('#playlist-url').count()) > 0) {
    await closeManager(page)
  }

  await page.getByRole('button', { name: 'Open playlist manager' }).click()
  await page.waitForSelector('#playlist-url', { timeout: 5000 })
  await page.getByRole('tab', { name: 'Manage' }).click()
  await page.waitForSelector('[data-testid="playlist-row"]', { timeout: 5000 })
}

/**
 * Closes the playlist manager.
 *
 * Loading a playlist closes the dialog by itself, so a dialog that is
 * already gone is not an error.
 */
async function closeManager(page) {
  if ((await page.locator('#playlist-dialog-title').count()) === 0) return

  await page.getByRole('button', { name: 'Close' }).first().click()
  await page.waitForSelector('#playlist-dialog-title', { state: 'detached', timeout: 5000 })
}

/**
 * Loads a playlist from the manager's Load tab.
 *
 * @param label The name to save the playlist under.
 */
async function loadPlaylist(page, url, label) {
  await page.getByRole('button', { name: 'Open playlist manager' }).click()
  await page.waitForSelector('#playlist-url', { timeout: 5000 })
  await page.fill('#playlist-url', url)
  if (label) await page.fill('#playlist-name', label)
  await page.locator('#playlist-url').press('Enter')
  await page.waitForSelector('#playlist-dialog-title', { state: 'detached', timeout: 20000 })
}

async function main() {
  console.log('Verifying the playlist manager and the XMLTV guide.\n')

  const appPort = await freePort()
  const APP_URL = `http://localhost:${appPort}`

  const requests = []
  const appServer = await serveApp(appPort, requests)

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'],
  })

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()

    page.on('pageerror', (error) => console.log(`  [page error] ${error.message}`))

    await page.goto(APP_URL)
    await page.waitForSelector('#channel-search', { timeout: 20000 })

    // ---------------------------------------------------------------------
    console.log('The manager')
    // ---------------------------------------------------------------------

    await page.getByRole('button', { name: 'Open playlist manager' }).click()
    await page.waitForSelector('#playlist-url', { timeout: 5000 })
    check('the manager opens on the Load tab', (await page.locator('#playlist-url').count()) === 1)
    check('the name field is offered', (await page.locator('#playlist-name').count()) === 1)

    // Load a playlist with a name.
    await page.fill('#playlist-url', `${APP_URL}/playlist.m3u`)
    await page.fill('#playlist-name', 'Football')
    await page.locator('#playlist-url').press('Enter')
    await page.waitForSelector('#playlist-dialog-title', { state: 'detached', timeout: 20000 })

    await waitFor(async () => (await storedPlaylists(page))?.length === 1)
    const afterLoad = await storedPlaylists(page)
    check(
      'a named playlist is saved under that name',
      afterLoad?.[0]?.label === 'Football',
      JSON.stringify(afterLoad),
    )
    check(
      'the active playlist id is persisted',
      (await storedActiveId(page)) === afterLoad?.[0]?.id,
      await storedActiveId(page),
    )

    // The playlist's channels are on screen.
    await waitFor(async () => (await page.getByRole('heading', { name: 'Sport One' }).count()) > 0, 20000)
    check(
      'the playlist loads',
      (await page.getByRole('heading', { name: 'Sport One' }).count()) > 0,
    )

    // --- The Manage tab ------------------------------------------------

    await openManageTab(page)
    check('the Manage tab lists the saved playlist', (await page.locator('[data-testid="playlist-row"]').count()) === 1)

    const rowText = await page.locator('[data-testid="playlist-row"]').first().textContent()
    check('the row shows the name', rowText?.includes('Football'), rowText ?? '')
    check('the row shows the Active badge', rowText?.includes('Active'), rowText ?? '')

    // --- Renaming ------------------------------------------------------

    await page.getByRole('button', { name: 'Rename Football' }).click()
    await page.waitForSelector('[data-testid="playlist-rename-input"]', { timeout: 5000 })
    await page.fill('[data-testid="playlist-rename-input"]', 'General TV')
    await page.locator('[data-testid="playlist-rename-input"]').press('Enter')

    await waitFor(async () => (await storedPlaylists(page))?.[0]?.label === 'General TV')
    const afterRename = await storedPlaylists(page)
    check('a playlist can be renamed', afterRename?.[0]?.label === 'General TV', JSON.stringify(afterRename))
    check(
      'renaming keeps the id',
      afterRename?.[0]?.id === afterLoad?.[0]?.id,
      JSON.stringify(afterRename),
    )
    check(
      'renaming keeps the active association',
      (await storedActiveId(page)) === afterLoad?.[0]?.id,
      await storedActiveId(page),
    )

    // --- The guide -----------------------------------------------------

    const epgInput = page.locator('[data-testid="playlist-epg-input"]').first()
    await epgInput.fill(`${APP_URL}/guide.xml`)
    await epgInput.blur()

    await waitFor(async () => (await storedPlaylists(page))?.[0]?.epgUrl === `${APP_URL}/guide.xml`)
    check(
      'a guide URL is saved with the playlist',
      (await storedPlaylists(page))?.[0]?.epgUrl === `${APP_URL}/guide.xml`,
      JSON.stringify(await storedPlaylists(page)),
    )

    // The manager has to be closed before the page behind it can be used.
    await closeManager(page)

    // The panel appears with the right programme.
    await waitFor(async () => (await page.locator('[data-testid="epg-panel"]').count()) > 0, 20000)
    check('the guide panel appears', (await page.locator('[data-testid="epg-panel"]').count()) > 0)

    await waitFor(async () => {
      const title = await page.locator('[data-testid="epg-now-title"]').textContent()
      return title === 'Live Match'
    }, 20000)
    check(
      'the programme on now is matched by tvg-id',
      (await page.locator('[data-testid="epg-now-title"]').textContent()) === 'Live Match',
      (await page.locator('[data-testid="epg-now-title"]').textContent()) ?? '',
    )
    check(
      'the following programme is shown',
      (await page.locator('[data-testid="epg-next-title"]').textContent()) === 'Post Match Analysis',
      (await page.locator('[data-testid="epg-next-title"]').textContent()) ?? '',
    )

    const nowTime = await page.locator('[data-testid="epg-now-time"]').textContent()
    check('the programme time is shown', /\d\d:\d\d/.test(nowTime ?? ''), nowTime ?? '')

    // The guide itself is never persisted — it is far too big for
    // localStorage, and it goes stale within hours.
    const storageDump = await page.evaluate(() => {
      const values = []
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index)
        if (key) values.push(window.localStorage.getItem(key) ?? '')
      }
      return values.join(' ')
    })
    check(
      'the guide itself is not persisted',
      !storageDump.includes('<programme') && !storageDump.includes('Live Match'),
    )

    // --- A channel the guide does not know -----------------------------

    await page.locator('[data-testid="channel-item"]', { hasText: 'Unlisted Channel' }).first().click()
    await waitFor(async () => {
      const text = await page.locator('[data-testid="epg-empty"]').textContent()
      return text?.includes('No programme information')
    }, 20000)
    check(
      'a channel the guide does not list reads "No programme information"',
      (await page.locator('[data-testid="epg-empty"]').count()) > 0,
    )

    // Back to a channel the guide knows.
    await page.locator('[data-testid="channel-item"]', { hasText: 'Sport One' }).first().click()
    await waitFor(async () => {
      const title = await page.locator('[data-testid="epg-now-title"]').textContent()
      return title === 'Live Match'
    }, 20000)

    // --- Removing the guide --------------------------------------------

    await openManageTab(page)
    const clearedInput = page.locator('[data-testid="playlist-epg-input"]').first()
    await clearedInput.fill('')
    await clearedInput.blur()
    await waitFor(async () => (await storedPlaylists(page))?.[0]?.epgUrl === undefined)
    await closeManager(page)
    check(
      'clearing the guide URL removes it from the playlist',
      (await storedPlaylists(page))?.[0]?.epgUrl === undefined,
      JSON.stringify(await storedPlaylists(page)),
    )
    await waitFor(async () => (await page.locator('[data-testid="epg-panel"]').count()) === 0, 10000)
    check('the panel disappears when the guide is removed', (await page.locator('[data-testid="epg-panel"]').count()) === 0)

    // --- Removing the active playlist ------------------------------------

    // The guide URL lives on the playlist, so deleting the playlist takes its
    // guide with it and the panel goes away rather than pointing at a guide
    // for a playlist that is no longer there.
    await openManageTab(page)
    await page.getByRole('button', { name: /^Remove / }).first().click()
    await waitFor(async () => (await storedPlaylists(page))?.length === 0)
    await closeManager(page)
    check(
      'removing the playlist removes its guide too',
      (await storedPlaylists(page))?.length === 0,
      JSON.stringify(await storedPlaylists(page)),
    )

    // Put the playlist back for the rest of the run.
    await loadPlaylist(page, `${APP_URL}/playlist.m3u`, 'Football')
    await waitFor(async () => (await storedPlaylists(page))?.length === 1)

    // ---------------------------------------------------------------------
    console.log('\nThe gzipped guide')
    // ---------------------------------------------------------------------

    // The gzipped guide, announced as gzip.
    await openManageTab(page)
    const gzInput = page.locator('[data-testid="playlist-epg-input"]').first()
    await gzInput.fill(`${APP_URL}/guide.xml.gz`)
    await gzInput.blur()
    await closeManager(page)
    await waitFor(async () => {
      const title = await page.locator('[data-testid="epg-now-title"]').textContent()
      return title === 'Live Match'
    }, 20000)
    check(
      'a gzipped guide is inflated',
      (await page.locator('[data-testid="epg-now-title"]').textContent()) === 'Live Match',
      (await page.locator('[data-testid="epg-now-title"]').textContent()) ?? '',
    )

    // The gzipped guide, mislabelled as XML — the magic bytes have to catch it.
    await openManageTab(page)
    const mislabelledInput = page.locator('[data-testid="playlist-epg-input"]').first()
    await mislabelledInput.fill(`${APP_URL}/guide-mislabelled.xml.gz`)
    await mislabelledInput.blur()
    await closeManager(page)
    await waitFor(async () => {
      const title = await page.locator('[data-testid="epg-now-title"]').textContent()
      return title === 'Live Match'
    }, 20000)
    check(
      'a mislabelled gzipped guide is still inflated',
      (await page.locator('[data-testid="epg-now-title"]').textContent()) === 'Live Match',
      (await page.locator('[data-testid="epg-now-title"]').textContent()) ?? '',
    )

    // The plain guide, announced as gzip-encoded — the browser has already
    // inflated it, so it must not be inflated a second time.
    await openManageTab(page)
    const decodedInput = page.locator('[data-testid="playlist-epg-input"]').first()
    await decodedInput.fill(`${APP_URL}/guide-decoded.xml`)
    await decodedInput.blur()
    await closeManager(page)
    await waitFor(async () => {
      const title = await page.locator('[data-testid="epg-now-title"]').textContent()
      return title === 'Live Match'
    }, 20000)
    check(
      'a content-encoded guide is not inflated twice',
      (await page.locator('[data-testid="epg-now-title"]').textContent()) === 'Live Match',
      (await page.locator('[data-testid="epg-now-title"]').textContent()) ?? '',
    )

    // ---------------------------------------------------------------------
    console.log('\nRefreshing and switching')
    // ---------------------------------------------------------------------

    await openManageTab(page)
    const guideRequestsBefore = requests.filter((pathname) => pathname.includes('guide')).length
    await page.locator('[data-testid="playlist-refresh"]').first().click()
    await waitFor(
      async () => requests.filter((pathname) => pathname.includes('guide')).length > guideRequestsBefore,
      20000,
    )
    check(
      'refreshing re-fetches the guide',
      requests.filter((pathname) => pathname.includes('guide')).length > guideRequestsBefore,
      `${guideRequestsBefore} before`,
    )
    check(
      'refreshing re-fetches the playlist',
      requests.filter((pathname) => pathname.endsWith('/playlist.m3u')).length >= 2,
      JSON.stringify(requests.filter((pathname) => pathname.endsWith('/playlist.m3u')).length),
    )

    await closeManager(page)

    // A second playlist, so switching can be tested.
    await loadPlaylist(page, `${APP_URL}/playlist.m3u?second=1`, 'Second')
    await waitFor(async () => (await storedPlaylists(page))?.length === 2)
    check(
      'a second playlist can be saved',
      (await storedPlaylists(page))?.length === 2,
      JSON.stringify(await storedPlaylists(page)),
    )

    const guideRequestsBeforeSwitch = requests.filter((pathname) => pathname.includes('guide')).length
    await openManageTab(page)
    await page.locator('[data-testid="playlist-load"]').nth(1).click()
    await page.waitForSelector('#playlist-dialog-title', { state: 'detached', timeout: 20000 })
    await waitFor(
      async () => requests.filter((pathname) => pathname.includes('guide')).length > guideRequestsBeforeSwitch,
      20000,
    )
    check(
      'switching playlists re-fetches the guide',
      requests.filter((pathname) => pathname.includes('guide')).length > guideRequestsBeforeSwitch,
      `${guideRequestsBeforeSwitch} before`,
    )

    // ---------------------------------------------------------------------
    console.log('\nThe mini player')
    // ---------------------------------------------------------------------

    await page.locator('[data-testid="channel-item"]', { hasText: 'Sport One' }).first().click()
    await waitFor(async () => (await page.locator('[data-testid="epg-panel"]').count()) > 0, 20000)

    await page.getByRole('button', { name: 'Mini player' }).click()
    await waitFor(async () => (await page.locator('[data-testid="epg-panel"]').count()) === 0, 10000)
    check(
      'the panel is hidden while the player is docked',
      (await page.locator('[data-testid="epg-panel"]').count()) === 0,
    )

    await context.close()
  } finally {
    await browser.close()
    appServer.close()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  process.exit(failed === 0 ? 0 : 1)
}

await main()
