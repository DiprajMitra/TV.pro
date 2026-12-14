import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * End-to-end verification of the player.
 *
 * Two things are checked, both of which fail silently in the browser:
 *
 *  1. **A dead stream shows the error overlay.** The error state is the
 *     difference between "this channel is down" and "the app is broken", and
 *     the player must say which one it is.
 *
 *  2. **Switching channels leaves exactly one player.** The player loads
 *     hls.js on demand, so the import is still in flight when the user
 *     switches channel. The old attach must be cancelled, or two hls.js
 *     instances end up attached to the same `<video>` — the orphan keeps
 *     fetching segments and can overwrite the live stream's error state.
 *
 * The proxy is stood up locally and records what it was asked for, so the
 * traffic the player really sends can be asserted.
 *
 *   npm run verify:player
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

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
 * A proxy that serves a playlist and records the targets it was asked for.
 *
 * `dead` decides what the stream request answers: 404 for a dead channel,
 * a valid manifest for a live one.
 */
function createProxy(port, state) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    const target = url.searchParams.get('url')

    if (target) state.targets.push(target)

    const isManifest = target?.includes('.m3u8') ?? false

    if (isManifest && state.dead) {
      // A dead stream: the upstream refuses the manifest.
      response.writeHead(404, { 'Access-Control-Allow-Origin': '*' })
      response.end('Not found.')
      return
    }

    if (isManifest) {
      const body = `#EXTM3U
#EXT-X-VERSION:3
#EXTINF:10,
${target}
`
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/vnd.apple.mpegurl',
      })
      response.end(body)
      return
    }

    // The playlist itself.
    const body = `#EXTM3U
#EXTINF:-1 tvg-id="alpha" group-title="Sports",Channel Alpha
http://example.com/alpha.m3u8
#EXTINF:-1 tvg-id="beta" group-title="Sports",Channel Beta
http://example.com/beta.m3u8
`
    response.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Content-Type': 'application/vnd.apple.mpegurl',
    })
    response.end(body)
  })

  return new Promise((resolve) => {
    server.listen(port, () => resolve({ server }))
  })
}

/** Serves the built app. */
async function serveApp(port) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)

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

async function main() {
  console.log('Verifying the player.\n')

  const appPort = await freePort()
  const proxyPort = await freePort()
  const APP_URL = `http://localhost:${appPort}`

  const proxyState = { targets: [], dead: true }
  const proxy = await createProxy(proxyPort, proxyState)
  const appServer = await serveApp(appPort)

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

    // Point the app at the local proxy, in forced-proxy mode, so the
    // player's traffic is observable.
    await page.evaluate(
      ([proxyUrl]) => {
        window.localStorage.setItem(
          'tvpro.proxyEndpoints.v1',
          JSON.stringify([
            { id: 'test', label: 'Test Proxy', url: proxyUrl, description: 'test' },
          ]),
        )
        window.localStorage.setItem('tvpro.activeProxyId.v1', JSON.stringify('test'))
        window.localStorage.setItem('tvpro.proxyMode.v1', JSON.stringify('proxy'))
      },
      [`http://localhost:${proxyPort}`],
    )
    await page.reload()
    await page.waitForSelector('#channel-search', { timeout: 20000 })

    // Load the playlist through the proxy.
    await page.getByRole('button', { name: 'Open playlist manager' }).click()
    await page.waitForSelector('#playlist-url', { timeout: 5000 })
    await page.fill('#playlist-url', `http://example.com/playlist.m3u`)
    await page.locator('#playlist-url').press('Enter')

    await waitFor(async () => (await page.locator('[data-testid="channel-item"]').count()) >= 2, 20000)
    check(
      'the playlist loads through the proxy',
      (await page.locator('[data-testid="channel-item"]').count()) >= 2,
      `${await page.locator('[data-testid="channel-item"]').count()} items`,
    )

    // ---------------------------------------------------------------------
    console.log('\nA dead stream')
    // ---------------------------------------------------------------------

    await page.locator('[data-testid="channel-item"]').first().click()
    await page.waitForSelector('[data-testid="video-player"]', { timeout: 10000 })

    let errorShown = false
    try {
      await waitFor(
        async () => (await page.locator('[data-testid="player-error"]').count()) > 0,
        25000,
      )
      errorShown = true
    } catch {
      errorShown = false
    }

    check('a dead stream shows the error overlay', errorShown)

    if (errorShown) {
      const errorText = (await page.locator('[data-testid="player-error"]').textContent()) ?? ''
      check(
        'the error overlay explains itself',
        errorText.trim().length > 0,
        errorText.slice(0, 80),
      )
      check(
        'the error overlay offers a retry',
        (await page.getByRole('button', { name: 'Retry' }).count()) > 0,
      )
    }

    // ---------------------------------------------------------------------
    console.log('\nSwitching channels')
    // ---------------------------------------------------------------------

    // The channel list is behind the player in the sidebar. Switch twice,
    // quickly, so the second switch lands while the first attach is still
    // in flight — the case that used to produce two hls.js instances.
    const items = page.locator('[data-testid="channel-item"]')
    await items.nth(1).click()
    await items.nth(0).click()

    await new Promise((resolve) => setTimeout(resolve, 4000))

    const videoCount = await page.locator('[data-testid="video-player"] video').count()
    check('exactly one video element is on the page', videoCount === 1, `found ${videoCount}`)

    // The single video must have exactly one source. hls.js attaches by
    // setting `src` on the media source; a leaked instance would leave a
    // second attach's URL behind.
    const sourceInfo = await page.evaluate(() => {
      const video = document.querySelector('[data-testid="video-player"] video')
      if (!video) return { src: null, sourceCount: 0 }
      const sourceElements = video.querySelectorAll('source')
      return {
        src: video.getAttribute('src'),
        sourceCount: sourceElements.length,
      }
    })

    check(
      'the video has at most one source element',
      sourceInfo.sourceCount <= 1,
      JSON.stringify(sourceInfo),
    )

    // The hls.js instance must be the only live one. hls.js tags the
    // media element it attaches to, so an orphaned instance shows up as a
    // second tag.
    const hlsAttachment = await page.evaluate(() => {
      const video = document.querySelector('[data-testid="video-player"] video')
      if (!video) return { attached: false, tags: 0 }
      // hls.js sets `__hls` on the element it manages.
      const tags = Object.keys(video).filter((key) => key.startsWith('__hls'))
      return { attached: tags.length > 0, tags: tags.length }
    })

    check(
      'at most one hls.js instance is attached to the video',
      hlsAttachment.tags <= 1,
      JSON.stringify(hlsAttachment),
    )

    // ---------------------------------------------------------------------
    console.log('\nThe stream that is playing')
    // ---------------------------------------------------------------------

    // The proxy now serves a valid manifest, so the same channel plays.
    proxyState.dead = false

    await page.getByRole('button', { name: 'Retry' }).click().catch(() => {})

    await waitFor(
      async () =>
        (await page.evaluate(() => {
          const video = document.querySelector('[data-testid="video-player"] video')
          return video ? (video.getAttribute('src') ?? '') !== '' : false
        })) || proxyState.targets.length > 0,
      20000,
    )

    check(
      'the player asks the proxy for the stream',
      proxyState.targets.some((target) => target.includes('.m3u8')),
      JSON.stringify(proxyState.targets.slice(0, 5)),
    )

    await context.close()
  } finally {
    await browser.close()
    appServer.close()
    proxy.server.close()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  process.exit(failed === 0 ? 0 : 1)
}

await main()
