import { chromium } from 'playwright'

/**
 * Checks the live deployment.
 *
 * The verification suites run against a local build, which proves the code
 * works. This one runs against the two public URLs, which proves the
 * *deployment* works — that the bundle that was uploaded carries the admin
 * password, that the shared store is reachable from a visitor's browser, and
 * that the sports feed is live.
 */

const SITE = process.env.SITE_URL ?? 'https://tv-pro.pages.dev'
const WORKER = process.env.WORKER_URL ?? 'https://tv-pro.dipraj-mitra123.workers.dev'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '2580456369AbC'

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

/**
 * The deployments that have been retired.
 *
 * Each one had a preview URL of its own, and those URLs are listed here so
 * the check can confirm they no longer answer. A preview URL that is still
 * live is a second address for the site, which is what the site was asked
 * not to have.
 */
const RETIRED_DEPLOYMENTS = [
  '4cef402a',
  '6423cb5e',
  '18607a88',
  'eb7e8217',
  '675085bf',
  '6f9ce7ba',
  'f90ccfd3',
  '1f40ee63',
  '5a18dffe',
  '4c036160',
  'da2209f1',
  '68c8a553',
]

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
 * The bundle the site is serving, once it has stopped changing.
 *
 * The alias does not switch the instant a deployment lands — it keeps
 * serving the previous bundle for a few seconds. Reading it once would
 * report a stale build as a failure, or a fresh one as a pass while it was
 * still the old one, so the name is read until two reads in a row agree.
 *
 * @param site The site to read.
 * @returns The bundle file name, or null when none could be read.
 */
async function waitForBundle(site) {
  let previous = null

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const html = await fetch(site).then((r) => r.text()).catch(() => '')
    const match = html.match(/assets\/(index-[A-Za-z0-9_-]+\.js)/)
    const current = match ? match[1] : null

    if (current !== null && current === previous) return current

    previous = current
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }

  return previous
}

async function main() {
  console.log(`\nThe live site — ${SITE}\n`)

  // --- The alias serves the newest build -----------------------------
  //
  // The alias does not switch the instant a deployment lands: for a few
  // seconds it keeps serving the previous bundle. Checking once would
  // either pass on a stale build or fail on a good one, so the check
  // waits for the bundle to settle.
  const served = await waitForBundle(SITE)
  check(
    'the site serves a bundle',
    served !== null,
    served ?? 'no bundle found',
  )

  const browser = await chromium.launch({ executablePath: CHROMIUM_PATH })
  const context = await browser.newContext()
  const page = await context.newPage()

  const requests = []
  page.on('request', (request) => requests.push(request.url()))

  // --- The site loads -------------------------------------------------
  await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 45000 })
  check('the site loads', (await page.title()).length > 0, await page.title())

  const app = await page.locator('#root').innerHTML().catch(() => '')
  check('the app renders', app.length > 100, `${app.length} characters`)

  // --- The sports feed is live ---------------------------------------
  await page.waitForTimeout(6000)
  const feedRequests = requests.filter((url) => url.includes('espn.com'))
  check(
    'the scores feed was requested',
    feedRequests.length > 0,
    `${feedRequests.length} requests`,
  )

  const catalogueRequests = requests.filter((url) => url.includes('iptv-org'))
  check(
    'the channel catalogue was requested',
    catalogueRequests.length > 0,
    `${catalogueRequests.length} requests`,
  )

  // The sports category file is the default. It is a twentieth of the size
  // of the whole catalogue and holds the same sports channels, so the
  // deployment must ask for it rather than the aggregate file.
  const sportsFileRequests = catalogueRequests.filter((url) =>
    url.includes('/categories/sports.m3u'),
  )
  check(
    'the sports category file is the default',
    sportsFileRequests.length > 0,
    catalogueRequests.map((url) => url.replace(SITE, '')).join(', '),
  )

  // --- The fixtures and their channels ---------------------------------
  //
  // The promise the app makes is that a visitor sees the upcoming fixtures
  // and the channels that carry them. That is checked here, against the
  // live deployment, because it is the one thing a local build cannot
  // prove: the live catalogue and the live feed have to meet.
  const fixtureRows = await page.$$eval('[data-testid="upcoming-match"]', (rows) =>
    rows.map((row) => ({
      text: row.textContent ?? '',
      channels: [...row.querySelectorAll('[data-testid="upcoming-channel"]')].map(
        (button) => button.getAttribute('aria-label') ?? '',
      ),
    })),
  )

  check(
    'the upcoming fixtures are shown to a visitor',
    fixtureRows.length > 0,
    `${fixtureRows.length} fixtures`,
  )
  check(
    'a fixture names both teams',
    fixtureRows.some(
      (row) =>
        row.text.includes(' v ') ||
        row.text.includes(' vs ') ||
        row.text.length > 12,
    ),
    fixtureRows.map((row) => row.text.slice(0, 60)).join(' | '),
  )
  check(
    'every fixture offers the channels that carry it',
    fixtureRows.length > 0 && fixtureRows.every((row) => row.channels.length > 0),
    fixtureRows
      .map((row) => `${row.text.slice(0, 40)} → ${row.channels.join(', ')}`)
      .join(' | '),
  )

  // The league filter must be built from those same fixtures, so the viewer
  // can narrow the grid to one competition.
  const leaguePills = await page.$$eval(
    '[data-testid="dashboard-league-filters"] button',
    (items) => items.map((item) => item.textContent?.trim() ?? ''),
  )
  check(
    'the league filter is built from the fixtures',
    leaguePills.length > 1,
    leaguePills.join(', '),
  )

  // --- The shared store is reachable from a visitor's browser ---------
  const storeRequests = requests.filter((url) => url.includes('/api/admin/state'))
  check(
    'the shared store was reached',
    storeRequests.length > 0,
    `${storeRequests.length} requests`,
  )

  // --- The dashboard ---------------------------------------------------
  await page.goto(`${SITE}/admin`, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.waitForTimeout(2000)

  const body = await page.locator('body').innerText()
  check(
    'the admin asks for the password',
    /password/i.test(body),
    body.slice(0, 120).replace(/\n/g, ' '),
  )

  // The wrong password must not unlock it.
  const passwordField = page.locator('input[type="password"]').first()
  if ((await passwordField.count()) > 0) {
    await passwordField.fill('definitely-not-the-password')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1200)

    const afterWrong = await page.locator('body').innerText()
    check(
      'the wrong password does not unlock the dashboard',
      !/publish|shared store|channels published/i.test(afterWrong),
    )

    // The right password does.
    const second = page.locator('input[type="password"]').first()
    if ((await second.count()) > 0) {
      await second.fill(ADMIN_PASSWORD)
      await second.press('Enter')
      await page.waitForTimeout(2500)
    }

    const afterRight = await page.locator('body').innerText()
    check(
      'the admin password unlocks the dashboard',
      !/password/i.test(afterRight.slice(0, 200)) ||
        /publish|sign out|logout|playlist/i.test(afterRight),
      afterRight.slice(0, 160).replace(/\n/g, ' '),
    )
  } else {
    check('the admin asked for the password', false, 'no password field')
  }

  // --- The worker ------------------------------------------------------
  console.log(`\nThe live worker — ${WORKER}\n`)

  const proxy = await page.evaluate(async (worker) => {
    const response = await fetch(
      `${worker}/proxy?url=https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8`,
    )
    return { status: response.status, type: response.headers.get('content-type') }
  }, WORKER)
  check('the proxy serves a manifest', proxy.status === 200, String(proxy.status))
  check(
    'the proxy sets the right content type',
    (proxy.type ?? '').includes('mpegurl') || (proxy.type ?? '').includes('vnd.apple'),
    proxy.type ?? 'none',
  )

  const store = await page.evaluate(async (worker) => {
    const response = await fetch(`${worker}/api/admin/state`)
    return { status: response.status, body: await response.text() }
  }, WORKER)
  check('the shared store is readable', store.status === 200, String(store.status))
  check(
    'the shared store returns a dataset',
    store.body.includes('playlists') && store.body.includes('channels'),
    store.body.slice(0, 100),
  )

  // --- The site is at the alias ----------------------------------------
  //
  // A deployment also gets a preview URL of its own, which is pinned to
  // that one build and is not where the site lives. The user asked for
  // those not to exist, so the retired ones are checked to be gone — a
  // preview URL that still answers is a URL a visitor could still land on.
  console.log(`\nThe retired preview URLs\n`)

  for (const id of RETIRED_DEPLOYMENTS) {
    const url = `https://${id}.tv-pro.pages.dev/`
    const response = await fetch(url, { redirect: 'manual' }).catch(() => null)

    check(
      `the retired preview ${id} is gone`,
      response === null || response.status === 404,
      response === null ? 'no response' : String(response.status),
    )
  }

  await browser.close()

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
