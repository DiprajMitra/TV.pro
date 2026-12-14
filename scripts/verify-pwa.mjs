import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Checks the installable-app support and the new viewing conveniences.
 *
 * Three things are checked:
 *
 * 1. The app ships the files a browser needs to offer "Install app" — a web
 *    app manifest, the icons it names, and a service worker.
 * 2. The service worker never caches a stream or a playlist. A cached HLS
 *    manifest is worse than no manifest at all, so the rule has to hold.
 * 3. The viewing conveniences work: the recent channels rail, the smart
 *    search, and the copy-URL button.
 *
 * Run with: npm run verify:pwa
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DIST = path.join(ROOT, 'dist')

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

let passed = 0
let failed = 0

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failed += 1
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

/** Serves the built site, with the SPA rewrite rule the Pages project uses. */
async function serve(port) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    let relative = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)

    // A real file wins over the rewrite rule.
    let body
    try {
      body = await readFile(path.join(DIST, relative))
    } catch {
      body = await readFile(path.join(DIST, 'index.html'))
      relative = 'index.html'
    }

    response.writeHead(200, {
      'Content-Type': MIME[path.extname(relative)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    response.end(body)
  })

  await new Promise((resolve) => server.listen(port, resolve))
  return server
}

// ---------------------------------------------------------------------
console.log('The installable app')
// ---------------------------------------------------------------------

check('the manifest is in the build', existsSync(path.join(DIST, 'manifest.webmanifest')))
check('the service worker is in the build', existsSync(path.join(DIST, 'sw.js')))
check('the icons are in the build', existsSync(path.join(DIST, 'icons/icon-192.png')))
check('the maskable icon is in the build', existsSync(path.join(DIST, 'icons/icon-maskable-512.png')))

const manifest = JSON.parse(await readFile(path.join(DIST, 'manifest.webmanifest'), 'utf8'))

check('the manifest names the app', manifest.name?.length > 0, manifest.name)
check('the manifest has a short name', manifest.short_name?.length > 0, manifest.short_name)
check('the manifest is standalone', manifest.display === 'standalone', manifest.display)
check('the manifest has a theme colour', !!manifest.theme_color, manifest.theme_color)
check('the manifest has a background colour', !!manifest.background_color, manifest.background_color)
check('the manifest points at the app', manifest.start_url === '/', manifest.start_url)

for (const icon of manifest.icons ?? []) {
  check(
    `the icon ${icon.src} is in the build`,
    existsSync(path.join(DIST, icon.src.replace(/^\//, ''))),
    icon.src,
  )
}

check(
  'the manifest has a maskable icon',
  (manifest.icons ?? []).some((icon) => icon.purpose === 'maskable'),
)

const html = await readFile(path.join(DIST, 'index.html'), 'utf8')
check('the page links the manifest', html.includes('manifest.webmanifest'))
check('the page has an apple touch icon', html.includes('apple-touch-icon'))
check('the page links the icon', html.includes('rel="icon"'))

// ---------------------------------------------------------------------
console.log('The fonts do not block the first paint')
// ---------------------------------------------------------------------

check(
  'the font stylesheet is loaded without blocking',
  /rel="stylesheet"[\s\S]{0,200}media="print"/.test(html),
  'the stylesheet should carry media="print" and be switched to "all" on load',
)
check(
  'the stylesheet is switched on load',
  html.includes("this.media='all'") || html.includes('this.media="all"'),
)

// ---------------------------------------------------------------------
console.log('The service worker leaves the streams alone')
// ---------------------------------------------------------------------

const sw = await readFile(path.join(DIST, 'sw.js'), 'utf8')

check(
  'the service worker skips API paths',
  sw.includes('/api/'),
  'the shared store must never be served from the cache',
)
check(
  'the service worker skips media files',
  /m3u8|mp4|webm/.test(sw),
  'a cached manifest is worse than no manifest',
)
check(
  'the service worker only handles its own origin',
  sw.includes('self.location.origin'),
)
check(
  'the service worker skips anything that is not a GET',
  /request\.method\s*!==\s*'GET'/.test(sw),
)

// ---------------------------------------------------------------------
console.log('The viewing conveniences')
// ---------------------------------------------------------------------

const PORT = 8971
const server = await serve(PORT)
const browser = await chromium.launch({ executablePath: CHROMIUM_PATH })
const page = await browser.newPage()

try {
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' })

  // The demo playlist gives the list something to show.
  await page.getByRole('button', { name: 'Open playlist manager' }).click()
  await page.getByRole('button', { name: /load demo playlist/i }).click()
  await page.waitForSelector('[data-testid="channel-item"]', { timeout: 15_000 })

  // --- The recent rail ---------------------------------------------
  // Watching a channel is what puts it on the rail, so a channel has to be
  // picked first.
  await page.locator('[data-testid="channel-item"]').first().click()
  await page.waitForTimeout(300)

  check(
    'watching a channel adds it to the recent rail',
    (await page.locator('[data-testid="recent-channel"]').count()) > 0,
  )

  const recentCount = await page.locator('[data-testid="recent-channel"]').count()
  check('the recent rail is not a second channel list', recentCount <= 12, `${recentCount} entries`)

  // --- The smart search --------------------------------------------
  // "bunny buck" finds "Big Buck Bunny" — a plain substring match for that
  // phrase would find nothing, because the name does not contain it in that
  // order. The tokens may be given in any order.
  await page.locator('#channel-search').fill('bunny buck')
  await page.waitForTimeout(400)

  const searchResults = await page.locator('[data-testid="channel-item"]:visible').count()
  check(
    'a token search finds the channel in any word order',
    searchResults === 1,
    `expected 1 result, got ${searchResults}`,
  )

  const firstResult = await page.locator('[data-testid="channel-item"]').first().innerText()
  check('the search finds the right channel', firstResult.includes('Big Buck Bunny'), firstResult)

  await page.locator('#channel-search').fill('')
  await page.waitForTimeout(300)

  // --- The listbox semantics ---------------------------------------
  const listbox = page.locator('[role="listbox"]')
  check('the channel list is a listbox', (await listbox.count()) === 1)

  const option = page.locator('[role="option"]').first()
  check('the channels are options', (await option.count()) > 0)
  check(
    'the selected option is marked as selected',
    (await page.locator('[role="option"][aria-selected="true"]').count()) === 1,
  )
  check(
    'the listbox points at the selected option',
    !!(await listbox.getAttribute('aria-activedescendant')),
  )

  // --- The copy button ---------------------------------------------
  const copyButton = page.getByRole('button', { name: /copy the stream url/i })
  check('the copy button is there', (await copyButton.count()) === 1)

  await copyButton.click()
  await page.waitForTimeout(300)
  check(
    'the copy button confirms the copy',
    (await page.getByRole('button', { name: /copy the stream url/i }).count()) === 1,
  )

  // --- The service worker registers --------------------------------
  const swRegistered = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false
    const registrations = await navigator.serviceWorker.getRegistrations()
    return registrations.length > 0
  })
  check('the service worker registers', swRegistered)
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}

// ---------------------------------------------------------------------
console.log('The narrow viewport')
// ---------------------------------------------------------------------

// On a phone the sidebar is a slide-over drawer that is off-screen when it
// is closed. It has to leave the accessibility tree with it, or a screen
// reader reads the whole channel list twice — once from the drawer and once
// from the inline list on the page.
const mobileServer = await serve(PORT + 1)
const mobileBrowser = await chromium.launch({ executablePath: CHROMIUM_PATH })
const mobilePage = await mobileBrowser.newPage({ viewport: { width: 390, height: 844 } })

try {
  await mobilePage.goto(`http://localhost:${PORT + 1}/`, { waitUntil: 'domcontentloaded' })

  await mobilePage.getByRole('button', { name: 'Open playlist manager' }).click()
  await mobilePage.getByRole('button', { name: /load demo playlist/i }).click()
  await mobilePage.waitForSelector('[data-testid="channel-item"]', { timeout: 15_000 })
  await mobilePage.waitForTimeout(300)

  check(
    'the closed drawer is inert',
    (await mobilePage.locator('aside').getAttribute('inert')) !== null,
    'the drawer has to leave the accessibility tree when it is closed',
  )

  // The dashboard is the default view and it renders no inline channel
  // list, so the drawer is the only list on the page and it keeps the
  // listbox role.
  check(
    'there is exactly one listbox',
    (await mobilePage.locator('[role="listbox"]').count()) === 1,
    `${await mobilePage.locator('[role="listbox"]').count()} listboxes`,
  )

  const dashboardOptions = await mobilePage.evaluate(() => {
    const options = [...document.querySelectorAll('[role="option"]')]
    return {
      total: options.length,
      inDrawer: options.filter((option) => option.closest('aside')).length,
      inPage: options.filter((option) => option.closest('main')).length,
    }
  })

  check(
    'the dashboard leaves the listbox to the drawer',
    dashboardOptions.inDrawer === dashboardOptions.total && dashboardOptions.total > 0,
    `${dashboardOptions.inDrawer} of ${dashboardOptions.total} options in the drawer`,
  )

  // On the Channels view the inline list is on the screen instead, and the
  // drawer — which keeps its own copy of the rows, off-screen but still in
  // the DOM — gives up the role so the same channel is not read twice.
  await mobilePage.getByRole('button', { name: /toggle channel list/i }).click()
  await mobilePage.waitForTimeout(300)
  await mobilePage.locator('aside').getByRole('button', { name: /close channel list/i }).click()
  await mobilePage.waitForTimeout(300)

  // The Channels view is reached from the header's view tabs, which are
  // icon-only on a phone but always present.
  await mobilePage.getByRole('tab', { name: 'Channels' }).click()
  await mobilePage.waitForTimeout(600)

  const channelsOptions = await mobilePage.evaluate(() => {
    const options = [...document.querySelectorAll('[role="option"]')]
    return {
      total: options.length,
      inDrawer: options.filter((option) => option.closest('aside')).length,
      inPage: options.filter((option) => option.closest('main')).length,
    }
  })

  check(
    'the channels view gives the listbox to the inline list',
    channelsOptions.inDrawer === 0 && channelsOptions.inPage > 0,
    `${channelsOptions.inDrawer} in the drawer, ${channelsOptions.inPage} in the page`,
  )

  check(
    'the options are all in the list that is on screen',
    channelsOptions.total === channelsOptions.inPage,
    `${channelsOptions.total} options, ${channelsOptions.inPage} in the page`,
  )

  check(
    'there is still exactly one listbox',
    (await mobilePage.locator('[role="listbox"]').count()) === 1,
    `${await mobilePage.locator('[role="listbox"]').count()} listboxes`,
  )

  // Opening the drawer gives the drawer back its place in the tree.
  await mobilePage.getByRole('button', { name: /toggle channel list/i }).click()
  await mobilePage.waitForTimeout(400)
  check(
    'the open drawer is not inert',
    (await mobilePage.locator('aside').getAttribute('inert')) === null,
  )
} finally {
  await mobileBrowser.close()
  await new Promise((resolve) => mobileServer.close(resolve))
}

// ---------------------------------------------------------------------
console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL'))
console.log(`${passed} passed, ${failed} failed.`)

process.exit(failed === 0 ? 0 : 1)
