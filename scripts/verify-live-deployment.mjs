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

async function main() {
  console.log(`\nThe live site — ${SITE}\n`)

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

  await browser.close()

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
