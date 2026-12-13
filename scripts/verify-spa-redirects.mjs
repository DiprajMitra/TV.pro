import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Checks that the built site serves index.html for an unknown path.
 *
 * This emulates the Cloudflare Pages rule that `public/_redirects` produces:
 * a request for a path with no matching file is answered with the SPA entry
 * point and a 200, so a deep link like /admin survives a refresh.
 *
 * The rule is read from the built `_redirects` file rather than hard-coded,
 * so a change to the rule is checked against the change.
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

/**
 * Parses the `_redirects` file into rules.
 *
 * The format is `pattern  target  status`, with the pattern and target
 * separated by whitespace. A `#` starts a comment.
 */
function parseRedirects(text) {
  const rules = []

  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue

    const parts = line.split(/\s+/)
    if (parts.length < 3) continue

    rules.push({ pattern: parts[0], target: parts[1], status: Number(parts[2]) })
  }

  return rules
}

/** Serves the built site the way Cloudflare Pages does. */
async function serve(port) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    const relative = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)

    // A real file wins over any rewrite rule.
    try {
      const body = await readFile(path.join(DIST, relative))
      const type = relative.endsWith('.js')
        ? 'text/javascript'
        : relative.endsWith('.css')
          ? 'text/css'
          : relative.endsWith('.html')
            ? 'text/html'
            : relative.endsWith('.svg')
              ? 'image/svg+xml'
              : 'application/octet-stream'
      response.writeHead(200, { 'Content-Type': type })
      response.end(body)
      return
    } catch {
      // Not a file — fall through to the rewrite rules.
    }

    // The catch-all rule: serve the SPA entry point.
    const html = await readFile(path.join(DIST, 'index.html'))
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
    response.end(html)
  })

  await new Promise((resolve) => server.listen(port, resolve))
  return server
}

/**
 * Loads the deep links in a browser and checks what actually renders.
 *
 * The admin dashboard is behind a password gate, so the page it renders is
 * the login screen — which is the point: it is the admin's page, not the
 * player's, and not a 404.
 */
async function checkInBrowser(base) {
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--no-sandbox'],
  })

  try {
    const context = await browser.newContext()
    const page = await context.newPage()

    // A direct navigation to /admin.
    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' })

    // The screen has to render, not merely be served — a 404 page is a
    // successful HTTP response with nothing on it, so the wait is what
    // tells the two apart.
    const rendered = await page
      .waitForSelector('#root > *', { timeout: 20000 })
      .then(() => true)
      .catch(() => false)

    if (!rendered) {
      check('/admin renders the admin screen', false, 'the app did not mount')
      check('/admin is not the player', false, 'the app did not mount')
      check('/admin survives a refresh', false, 'the app did not mount')
      check('/ still renders the player', false, 'the app did not mount')
      return
    }

    const adminText = (await page.locator('#root').textContent()) ?? ''
    check('/admin renders the admin screen', /admin/i.test(adminText), adminText.slice(0, 120))
    check(
      '/admin is not the player',
      !(await page.locator('#channel-search').count()),
      'the player search box is on the admin page',
    )

    // A refresh of /admin — the case a 404 would break hardest, because the
    // browser asks the server for the page again rather than reusing it.
    await page.reload({ waitUntil: 'domcontentloaded' })
    const afterReload = await page
      .waitForSelector('#root > *', { timeout: 20000 })
      .then(() => true)
      .catch(() => false)
    check('/admin survives a refresh', afterReload)

    // The root path still shows the player, so the rule has not swallowed
    // the app's actual entry point.
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    const playerRendered = await page
      .waitForSelector('#channel-search', { timeout: 20000 })
      .then(() => true)
      .catch(() => false)
    check('/ still renders the player', playerRendered)

    await context.close()
  } finally {
    await browser.close()
  }
}

async function main() {
  console.log('Verifying the SPA routing rules.\n')

  // The rule file has to be in the build output.
  let redirectsText = ''
  try {
    redirectsText = await readFile(path.join(DIST, '_redirects'), 'utf8')
    check('_redirects is in the build output', true)
  } catch {
    check('_redirects is in the build output', false, 'dist/_redirects is missing')
    console.log(`\n${passed} passed, ${failed} failed.`)
    process.exit(1)
  }

  const rules = parseRedirects(redirectsText)
  const catchAll = rules.find((rule) => rule.pattern === '/*')

  check('there is a catch-all rule', Boolean(catchAll), redirectsText.trim())
  check(
    'the catch-all rule serves index.html',
    catchAll?.target === '/index.html',
    catchAll?.target ?? '',
  )
  check(
    'the catch-all rule rewrites rather than redirects',
    catchAll?.status === 200,
    String(catchAll?.status ?? ''),
  )

  const port = 47831
  const server = await serve(port)
  const base = `http://localhost:${port}`

  try {
    // A deep link has to come back as the SPA entry point, with a 200 — not
    // a 404, and not a 301 the browser would follow to the wrong place.
    const admin = await fetch(`${base}/admin`)
    check('/admin is served', admin.status === 200, String(admin.status))

    const adminBody = await admin.text()
    const index = await readFile(path.join(DIST, 'index.html'), 'utf8')
    check('/admin returns the app shell', adminBody.includes('<div id="root"></div>'))

    // The app's own assets must still be served as files, not as the shell.
    const favicon = await fetch(`${base}/favicon.svg`)
    check('a real file is served as itself', favicon.status === 200, String(favicon.status))
    check(
      'a real file keeps its own content type',
      (favicon.headers.get('content-type') ?? '').includes('svg'),
      favicon.headers.get('content-type') ?? '',
    )

    // The rules file is itself a real file.
    const rulesResponse = await fetch(`${base}/_redirects`)
    check('the rules file is served', rulesResponse.status === 200, String(rulesResponse.status))

    // The rule has to work in a browser, not just to a fetch: a deep link
    // must actually render the screen it names. This is the check that would
    // have caught the original 404 — the response was fine, the page was not.
    await checkInBrowser(base)
  } finally {
    server.close()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
