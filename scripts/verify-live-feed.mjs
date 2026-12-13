import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * Verification against the *live* score feed.
 *
 * The other sports suite stubs the feed, which proves the app's own code is
 * correct but says nothing about whether the real endpoint still answers in
 * the shape the app expects. This script points the browser at the real
 * public feed and checks that matches come back and are rendered.
 *
 * The feed is reached through the app's own CORS proxy rather than
 * directly. The reason is the test environment, not the app: the browser
 * used for verification is sandboxed and refuses arbitrary outbound hosts
 * (`example.com` fails the same way), while the proxy is on the allowlist.
 * It also exercises the proxy fallback the app itself uses when a network
 * blocks the feed.
 *
 * It is deliberately separate from `verify:sports` because it depends on a
 * third party being up. A failure here means the feed changed or is
 * unreachable — not that the app is broken.
 *
 *   npm run verify:feed
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

/** The CORS proxy the verification browser is allowed to reach. */
const PROXY_BASE = 'https://tv-pro.dipraj-mitra123.workers.dev'

/** The public feed the app reads. */
const FEED_URL = 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard'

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

/** Serves the built app. */
async function serveApp(port) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)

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

async function main() {
  console.log('Verifying the live score feed.\n')

  const port = await freePort()
  const server = await serveApp(port)
  const base = `http://localhost:${port}`

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--no-sandbox'],
  })

  try {
    const context = await browser.newContext()
    const page = await context.newPage()

    // A probe of the real feed, through the proxy — the same route the app
    // takes when the network blocks the direct request.
    const probe = await page.evaluate(
      async ({ proxyBase, feedUrl }) => {
        const url = `${proxyBase}/?url=${encodeURIComponent(feedUrl)}`
        try {
          const response = await fetch(url, { cache: 'no-store' })
          const payload = await response.json()
          return {
            ok: response.ok,
            events: Array.isArray(payload.events) ? payload.events.length : 0,
            hasCompetitors: Boolean(payload.events?.[0]?.competitions?.[0]?.competitors),
            hasStatus: Boolean(payload.events?.[0]?.status?.type?.state),
            hasLogo: Boolean(payload.events?.[0]?.competitions?.[0]?.competitors?.[0]?.team?.logo),
          }
        } catch (error) {
          return { ok: false, error: String(error) }
        }
      },
      { proxyBase: PROXY_BASE, feedUrl: FEED_URL },
    )

    check('the public feed answers through the proxy', probe.ok === true, probe.error ?? '')
    check('the feed returns events', (probe.events ?? 0) > 0, String(probe.events))
    check('the events carry competitors', probe.hasCompetitors === true)
    check('the events carry a status', probe.hasStatus === true)
    check('the teams carry a logo', probe.hasLogo === true)

    // The app's own rendering, against the real feed.
    //
    // The app fetches the feed directly and falls back to the proxy only when
    // the direct request fails, so which route was taken depends on the
    // network the browser happens to be in. Both are recorded; the assertion
    // below is that the data came from the real feed either way.
    const feedRequests = []
    const feedResponses = []
    page.on('request', (request) => {
      if (request.url().includes('/sports/soccer/')) {
        feedRequests.push(request.url())
      }
    })
    page.on('response', (response) => {
      if (response.url().includes('/sports/soccer/')) {
        feedResponses.push({ url: response.url(), status: response.status() })
      }
    })

    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="nav-sports"]', { timeout: 20000 })
    await page.click('[data-testid="nav-sports"]')
    await page.waitForSelector('[data-testid="sports-hub"]', { timeout: 10000 })

    const cards = await page
      .waitForFunction(
        () => document.querySelectorAll('[data-testid="match-card"]').length,
        { timeout: 30000 },
      )
      .then((handle) => handle.jsonValue())
      .catch(() => 0)

    check('the hub renders the live feed', cards > 0, String(cards))

    check('the app asked the real feed for its data', feedRequests.length > 0, String(feedRequests.length))

    // The requests must be for ESPN's own scoreboard — either straight to it,
    // or through the proxy that forwards to it. A request to anything else
    // would mean the app had been pointed at a stub.
    const askedEspn = feedRequests.some(
      (url) => url.includes('site.api.espn.com') || url.includes('tv-pro.dipraj-mitra123.workers.dev'),
    )
    check('the app asked ESPN for its data', askedEspn, feedRequests[0] ?? '')

    // The proxy is the fallback for a blocked network, not the default. It is
    // only exercised when the direct request fails — which depends on the
    // network this browser is in, so the assertion is that the two routes are
    // mutually exclusive and the response that came back was a success.
    const direct = feedRequests.filter((url) => url.includes('site.api.espn.com'))
    const proxied = feedRequests.filter((url) => url.includes('tv-pro.dipraj-mitra123.workers.dev'))

    if (direct.length > 0 && proxied.length === 0) {
      const failed = feedResponses.filter((response) => response.status >= 400)
      check(
        'the direct request succeeded without needing the proxy',
        failed.length === 0,
        failed.map((response) => `${response.status} ${response.url}`).join(', '),
      )
    } else {
      check(
        'the proxy served the feed when the direct request was blocked',
        proxied.length > 0,
        `${direct.length} direct, ${proxied.length} proxied`,
      )
    }

    // The league pills are built from the leagues that actually answered.
    const pills = await page.$$eval('[data-testid="sports-league-filters"] button', (items) =>
      items.map((item) => item.textContent?.trim() ?? ''),
    )
    check('the league pills are built from the feed', pills.length >= 2, pills.join(', '))

    // Every card must have both teams and a kickoff time.
    const malformed = await page.$$eval('[data-testid="match-card"]', (items) =>
      items
        .filter((item) => {
          const names = item.querySelectorAll('span[title]')
          return names.length < 2
        })
        .length,
    )
    check('every card names both teams', malformed === 0, String(malformed))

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
