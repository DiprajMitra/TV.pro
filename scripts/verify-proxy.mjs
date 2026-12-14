import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * End-to-end verification of the configurable proxy endpoints.
 *
 * Covers the settings modal (adding, editing and removing endpoints), the
 * navbar switcher, the per-playlist assignment, and that the chosen
 * endpoint is the one the stream is actually fetched through.
 *
 * Two proxies are stood up: a "cloud" one and a "local" one, each of which
 * records the targets it was asked for. That makes it possible to assert
 * that switching the endpoint really changes where the traffic goes — the
 * part that is easy to get wrong and impossible to eyeball.
 *
 *   npm run verify:proxy
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

let APP_URL = ''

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
 * A CORS proxy that records what it was asked for.
 *
 * It behaves like the deployed Cloudflare Worker: the URLs inside the
 * playlist it serves are rewritten to point back at the proxy, so the
 * segments are fetched through it too. It keeps every target it saw in
 * `targets`.
 */
function createProxy(name, port, state) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    const target = url.searchParams.get('url')

    if (target) state.targets.push(target)

    // The stream URL is rewritten to point at this proxy, exactly as the
    // worker rewrites the URLs inside an .m3u8 playlist. The stream lives
    // at a distinct address so the test can tell the playlist and the
    // stream apart.
    const stream = 'http://example.com/one.m3u8'
    const rewritten = `http://localhost:${port}/?url=${encodeURIComponent(stream)}`

    const body = `#EXTM3U
#EXTINF:-1 tvg-id="proxied",Proxied
${rewritten}
`
    response.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': '*',
      'Content-Type': 'application/vnd.apple.mpegurl',
    })
    response.end(body)
  })

  return new Promise((resolve) => {
    server.listen(port, () => resolve({ server, name }))
  })
}

/** Serves the built app plus a test playlist. */
async function serveApp(port, requests) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    requests.push(url.pathname)

    if (url.pathname === '/playlist.m3u') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/vnd.apple.mpegurl',
      })
      response.end(`#EXTM3U
#EXTINF:-1 tvg-id="chan1" group-title="News",Channel One
http://example.com/one.m3u8
`)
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

/** The endpoint list stored in localStorage. */
function storedEndpoints(page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('tvpro.proxyEndpoints.v1')
    return raw ? JSON.parse(raw) : null
  })
}

/** The globally selected endpoint id stored in localStorage. */
function storedActiveId(page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('tvpro.activeProxyId.v1')
    if (!raw) return null
    // The value is stored as JSON, so it arrives quoted.
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  })
}

async function main() {
  console.log('Verifying the configurable proxy endpoints.\n')

  const appPort = await freePort()
  const cloudPort = await freePort()
  const localPort = await freePort()
  APP_URL = `http://localhost:${appPort}`

  const cloudState = { targets: [] }
  const localState = { targets: [] }
  const appRequests = []

  const cloud = await createProxy('cloud', cloudPort, cloudState)
  const local = await createProxy('local', localPort, localState)
  const appServer = await serveApp(appPort, appRequests)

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
    console.log('The defaults')
    // ---------------------------------------------------------------------

    const defaults = await storedEndpoints(page)
    check(
      'two proxy endpoints are configured by default',
      Array.isArray(defaults) && defaults.length === 2,
      JSON.stringify(defaults),
    )
    check(
      'the cloud endpoint points at the deployed Worker',
      defaults?.some((endpoint) => endpoint.url.includes('workers.dev')),
      JSON.stringify(defaults),
    )
    check(
      'the local endpoint points at localhost:8080/proxy',
      defaults?.some((endpoint) => endpoint.url.includes('localhost:8080/proxy')),
      JSON.stringify(defaults),
    )
    check(
      'the cloud endpoint is active by default',
      (await storedActiveId(page)) === defaults?.[0]?.id,
      await storedActiveId(page),
    )

    // The two recording proxies replace the defaults, so that the traffic
    // they see is the traffic the app really sends.
    await page.evaluate(
      ([cloudUrl, localUrl]) => {
        window.localStorage.setItem(
          'tvpro.proxyEndpoints.v1',
          JSON.stringify([
            { id: 'cloud', label: 'Cloud Proxy', url: cloudUrl, description: 'test cloud proxy' },
            { id: 'local', label: 'Local Proxy', url: localUrl, description: 'test local proxy' },
          ]),
        )
        window.localStorage.setItem('tvpro.activeProxyId.v1', JSON.stringify('cloud'))
      },
      [`http://localhost:${cloudPort}`, `http://localhost:${localPort}`],
    )
    await page.reload()
    await page.waitForSelector('#channel-search', { timeout: 20000 })

    // ---------------------------------------------------------------------
    console.log('\nThe navbar switcher')
    // ---------------------------------------------------------------------

    const switcher = page.getByRole('button', { name: /Proxy endpoint:/ })
    await switcher.click()
    await page.waitForSelector('[role="menu"]', { timeout: 5000 })
    check('the switcher opens a menu', (await page.locator('[role="menu"]').count()) === 1)

    const menuLabels = await page.locator('[role="menu"] [role="menuitemradio"]').allTextContents()
    check(
      'the menu lists every endpoint',
      menuLabels.length === 2 &&
        menuLabels.some((text) => text.includes('Cloud Proxy')) &&
        menuLabels.some((text) => text.includes('Local Proxy')),
      JSON.stringify(menuLabels),
    )

    // Switching to the local proxy must be persisted.
    await page.locator('[role="menu"] [role="menuitemradio"]', { hasText: 'Local Proxy' }).click()
    await waitFor(async () => (await storedActiveId(page)) === 'local')
    check('switching the endpoint persists the selection', (await storedActiveId(page)) === 'local')

    const buttonText = await switcher.textContent()
    check(
      'the switcher shows the endpoint in use',
      buttonText?.includes('Local Proxy'),
      buttonText ?? '',
    )

    // ---------------------------------------------------------------------
    console.log('\nThe settings modal')
    // ---------------------------------------------------------------------

    await page.getByRole('button', { name: 'Open settings' }).click()
    await page.waitForSelector('#settings-dialog-title', { timeout: 5000 })
    check('the settings dialog opens', (await page.locator('#settings-dialog-title').count()) === 1)

    // Adding an endpoint. The button is scoped to the settings dialog,
    // because the page behind it carries its own "Add" buttons — the
    // auto-loaded sports catalogue is a list of channels that can each be
    // added to the admin's curated set.
    const settingsDialog = page.locator('#settings-dialog-title').locator('xpath=ancestor::*[@role="dialog"]')
    const dialogScope = (await settingsDialog.count()) > 0 ? settingsDialog : page
    await dialogScope.getByRole('button', { name: 'Add', exact: true }).click()
    await page.fill('#proxy-label', 'Test Proxy')
    await page.fill('#proxy-url', `http://localhost:${cloudPort}`)
    await page.fill('#proxy-description', 'A proxy for the test run')
    await page.getByRole('button', { name: 'Add endpoint' }).click()

    await waitFor(async () => (await storedEndpoints(page))?.length === 3)
    const afterAdd = await storedEndpoints(page)
    check('adding an endpoint persists it', afterAdd?.length === 3, JSON.stringify(afterAdd))
    check(
      'the new endpoint is selected',
      (await storedActiveId(page)) === afterAdd?.find((e) => e.label === 'Test Proxy')?.id,
      await storedActiveId(page),
    )

    // An invalid URL must be rejected rather than saved.
    await dialogScope.getByRole('button', { name: 'Add', exact: true }).click()
    await page.fill('#proxy-label', 'Broken')
    await page.fill('#proxy-url', 'not a url')
    await page.getByRole('button', { name: 'Add endpoint' }).click()
    await waitFor(async () => (await page.locator('[role="alert"]').count()) > 0)
    check('an invalid URL is rejected', (await page.locator('[role="alert"]').count()) > 0)
    check(
      'the invalid endpoint was not saved',
      (await storedEndpoints(page))?.length === 3,
      JSON.stringify(await storedEndpoints(page)),
    )
    await page.getByRole('button', { name: 'Cancel' }).click()

    // Editing an endpoint.
    await page.getByRole('button', { name: 'Edit Test Proxy' }).click()
    await page.fill('#proxy-label', 'Renamed Proxy')
    await page.getByRole('button', { name: 'Save' }).click()
    await waitFor(async () => {
      const endpoints = await storedEndpoints(page)
      return endpoints?.some((endpoint) => endpoint.label === 'Renamed Proxy')
    })
    const afterEdit = await storedEndpoints(page)
    check(
      'editing an endpoint persists the change',
      afterEdit?.some((endpoint) => endpoint.label === 'Renamed Proxy'),
      JSON.stringify(afterEdit),
    )

    // Removing an endpoint.
    await page.getByRole('button', { name: 'Remove Renamed Proxy' }).click()
    await waitFor(async () => (await storedEndpoints(page))?.length === 2)
    check(
      'removing an endpoint persists the removal',
      (await storedEndpoints(page))?.length === 2,
      JSON.stringify(await storedEndpoints(page)),
    )

    // The per-playlist assignment is offered for the current playlist.
    check(
      'the per-playlist assignment is offered',
      (await page.locator('#playlist-proxy').count()) === 1,
    )

    await page.getByRole('button', { name: 'Close' }).click()
    await waitFor(async () => (await page.locator('#settings-dialog-title').count()) === 0)
    check('the settings dialog closes', true)

    // ---------------------------------------------------------------------
    console.log('\nThe endpoint actually used')
    // ---------------------------------------------------------------------

    // Select the local proxy explicitly — the settings-modal section above
    // left a different endpoint active.
    const switcherButton = page.getByRole('button', { name: /Proxy endpoint:/ })
    await switcherButton.click()
    await page.waitForSelector('[role="menu"]', { timeout: 5000 })
    await page.locator('[role="menu"] [role="menuitemradio"]', { hasText: 'Local Proxy' }).click()
    await waitFor(async () => (await storedActiveId(page)) === 'local')
    check('the local proxy is selected', (await storedActiveId(page)) === 'local')

    // Force the proxy, so the playlist fetch itself is routed through an
    // endpoint. The playlist is the reliable signal here — the channel URLs
    // point at an unreachable host, so the *stream* request may never
    // complete.
    await page.getByRole('button', { name: /CORS proxy mode:/ }).click()
    await waitFor(async () => {
      const label = await page.getByRole('button', { name: /CORS proxy mode:/ }).getAttribute('aria-label')
      return label?.includes('Force Proxy')
    })
    check('the proxy mode can be forced', true)

    await page.getByRole('button', { name: 'Open playlist manager' }).click()
    await page.waitForSelector('#playlist-url', { timeout: 5000 })
    await page.fill('#playlist-url', `${APP_URL}/playlist.m3u`)
    await page.locator('#playlist-url').press('Enter')

    try {
      await waitFor(async () => localState.targets.length > 0, 20000)
    } catch (error) {
      console.log(`  [debug] local targets: ${JSON.stringify(localState.targets)}`)
      console.log(`  [debug] cloud targets: ${JSON.stringify(cloudState.targets)}`)
      console.log(`  [debug] requests: ${JSON.stringify(appRequests.slice(-5))}`)
      console.log(`  [debug] stored active: ${await storedActiveId(page)}`)
      throw error
    }

    check(
      'the local proxy receives the request',
      localState.targets.length > 0,
      JSON.stringify(localState.targets),
    )
    // The assertion is about the *playlist* traffic. The scores feed has a
    // proxy fallback of its own — it is fetched directly first and retried
    // through the proxy when the network blocks the direct request, which is
    // what happens in the sandbox. That fallback is not what this check is
    // about, so only the playlist targets are counted.
    check(
      'the cloud proxy is not used for the playlist while the local one is active',
      !cloudState.targets.some((target) => target.includes('/playlist.m3u')),
      JSON.stringify(cloudState.targets),
    )
    check(
      'the proxy is asked for the original playlist URL',
      localState.targets.some((target) => target.includes('/playlist.m3u')),
      JSON.stringify(localState.targets),
    )

    // The proxy answers with its own playlist, so the channel is the one
    // the proxy served — "Proxied" — not the original.
    await waitFor(async () => (await page.getByRole('heading', { name: 'Proxied' }).count()) > 0, 20000)
    check('the playlist loads', (await page.getByRole('heading', { name: 'Proxied' }).count()) > 0)

    // The proxy rewrites the URLs inside the playlist to point at itself.
    // The app unwraps them, so the channel keeps its original address —
    // which is what lets the endpoint be swapped later without the channel
    // staying pinned to the proxy it happened to arrive through.
    const channelUrl = await page.locator('main h1 + p span').last().textContent()
    check(
      'the channel URL is unwrapped back to the original',
      channelUrl?.includes('example.com/one.m3u8'),
      channelUrl ?? '',
    )
    check(
      'the channel URL does not stay pinned to the proxy',
      !channelUrl?.includes(`localhost:${localPort}`),
      channelUrl ?? '',
    )

    // Switching to the cloud proxy must move the traffic.
    await switcherButton.click()
    await page.waitForSelector('[role="menu"]', { timeout: 5000 })
    await page.locator('[role="menu"] [role="menuitemradio"]', { hasText: 'Cloud Proxy' }).click()
    await waitFor(async () => (await storedActiveId(page)) === 'cloud')

    // Load the playlist again, so the request goes through the new endpoint.
    await page.getByRole('button', { name: 'Open playlist manager' }).click()
    await page.waitForSelector('#playlist-url', { timeout: 5000 })
    await page.fill('#playlist-url', `${APP_URL}/playlist.m3u`)
    await page.locator('#playlist-url').press('Enter')

    await waitFor(
      async () =>
        cloudState.targets.filter((target) => target.includes('/playlist.m3u')).length > 0,
      20000,
    )
    check(
      'switching the endpoint moves the traffic to it',
      cloudState.targets.filter((target) => target.includes('/playlist.m3u')).length > 0,
      JSON.stringify(cloudState.targets),
    )

    // ---------------------------------------------------------------------
    console.log('\nA per-playlist override')
    // ---------------------------------------------------------------------

    // Pin the loaded playlist to the local proxy while the global selection
    // is the cloud one. The playlist's traffic must follow the pin.
    await page.getByRole('button', { name: 'Open settings' }).click()
    await page.waitForSelector('#settings-dialog-title', { timeout: 5000 })

    await page.selectOption('#playlist-proxy', 'local')
    await waitFor(async () => {
      const raw = await page.evaluate(() => window.localStorage.getItem('tvpro.playlists.v1'))
      if (!raw) return false
      const playlists = JSON.parse(raw)
      return playlists.some((playlist) => playlist.proxyId === 'local')
    })
    check(
      'the playlist is pinned to the local proxy',
      (await page.locator('#playlist-proxy').inputValue()) === 'local',
    )

    await page.getByRole('button', { name: 'Close' }).click()
    await waitFor(async () => (await page.locator('#settings-dialog-title').count()) === 0)

    // Load the playlist again — the pin should route it through the local
    // proxy, even though the cloud proxy is the global selection.
    const cloudPlaylistBefore = cloudState.targets.filter((target) =>
      target.includes('/playlist.m3u'),
    ).length
    const localPlaylistBefore = localState.targets.filter((target) =>
      target.includes('/playlist.m3u'),
    ).length

    await page.getByRole('button', { name: 'Open playlist manager' }).click()
    await page.waitForSelector('#playlist-url', { timeout: 5000 })
    await page.fill('#playlist-url', `${APP_URL}/playlist.m3u`)
    await page.locator('#playlist-url').press('Enter')

    await waitFor(async () => localState.targets.length > localPlaylistBefore, 20000)
    check(
      'the pinned playlist goes through its own proxy',
      localState.targets.length > localPlaylistBefore,
      `local=${localState.targets.length - localPlaylistBefore} cloud=${cloudState.targets.length - cloudPlaylistBefore}`,
    )
    check(
      'the pinned playlist does not use the global proxy',
      cloudState.targets.filter((target) => target.includes('/playlist.m3u')).length ===
        cloudPlaylistBefore,
      `cloud playlist hits went from ${cloudPlaylistBefore} to ${
        cloudState.targets.filter((target) => target.includes('/playlist.m3u')).length
      }`,
    )

    // ---------------------------------------------------------------------
    console.log('\nPersistence across a reload')
    // ---------------------------------------------------------------------

    await page.reload()
    await page.waitForSelector('#channel-search', { timeout: 20000 })
    check(
      'the endpoint list survives a reload',
      (await storedEndpoints(page))?.length === 2,
      JSON.stringify(await storedEndpoints(page)),
    )
    check(
      'the active endpoint survives a reload',
      (await storedActiveId(page)) === 'cloud',
      await storedActiveId(page),
    )

    const switcherText = await page.getByRole('button', { name: /Proxy endpoint:/ }).textContent()
    check(
      'the switcher shows the persisted endpoint',
      switcherText?.includes('Cloud Proxy'),
      switcherText ?? '',
    )

    // ---------------------------------------------------------------------
    console.log('\nThe last endpoint')
    // ---------------------------------------------------------------------

    await page.getByRole('button', { name: 'Open settings' }).click()
    await page.waitForSelector('#settings-dialog-title', { timeout: 5000 })

    // Remove one of the two, then check that the survivor cannot go too —
    // the app always needs somewhere to route through.
    await page.getByRole('button', { name: 'Remove Local Proxy' }).click()
    await waitFor(async () => (await storedEndpoints(page))?.length === 1)

    const removeButtons = page.getByRole('button', { name: /^Remove / })
    const removeCount = await removeButtons.count()
    let disabledCount = 0
    for (let index = 0; index < removeCount; index += 1) {
      if (await removeButtons.nth(index).isDisabled()) disabledCount += 1
    }
    check(
      'the last remaining endpoint cannot be removed',
      removeCount === 1 && disabledCount === 1,
      `disabled=${disabledCount} of ${removeCount}`,
    )

    await context.close()
  } finally {
    await browser.close()
    appServer.close()
    cloud.server.close()
    local.server.close()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  process.exit(failed === 0 ? 0 : 1)
}

await main()
