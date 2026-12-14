import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * End-to-end verification of the sports viewing features.
 *
 * Covers the keyboard shortcuts and their guards, the LIVE badge and its
 * sync-to-live control, the mini player, and theater mode.
 *
 * The LIVE badge needs a genuine live playlist. Every public HLS test stream
 * is VOD — they all carry an `#EXT-X-ENDLIST`, which is exactly what tells
 * hls.js that a stream has ended — so the synthetic live server is started
 * alongside this script.
 *
 *   npm run verify
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const APP_PORT = Number(process.env.VERIFY_APP_PORT ?? 5180)
const LIVE_PORT = Number(process.env.VERIFY_LIVE_PORT ?? 8788)

let APP_URL = `http://localhost:${APP_PORT}`
let LIVE_URL = `http://localhost:${LIVE_PORT}/live.m3u8`

/** A VOD stream, used for the negative case: a VOD must not show LIVE. */
const VOD_URL = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

/**
 * Builds the test playlist.
 *
 * Two channels point at the synthetic live server and two at a real VOD
 * stream, so both the positive and the negative case are covered.
 */
function buildPlaylist() {
  return `#EXTM3U
#EXTINF:-1 tvg-id="live1" tvg-name="Live One" group-title="Sports",Live One
${LIVE_URL}
#EXTINF:-1 tvg-id="vod1" tvg-name="Vod One" group-title="Movies",Vod One
${VOD_URL}
#EXTINF:-1 tvg-id="live2" tvg-name="Live Two" group-title="Sports",Live Two
${LIVE_URL}
#EXTINF:-1 tvg-id="vod2" tvg-name="Vod Two" group-title="Movies",Vod Two
${VOD_URL}
`
}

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
async function waitFor(fn, timeout = 20000, interval = 200) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  throw new Error(`Timed out after ${timeout}ms. Last value: ${JSON.stringify(last)}`)
}

/**
 * Serves the built app and the test playlist on a local port.
 *
 * The playlist is served with permissive CORS headers, since the app fetches
 * the playlist directly from the browser.
 */
async function serveApp(port) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    const cors = { 'Access-Control-Allow-Origin': '*' }

    if (url.pathname === '/playlist.m3u') {
      response.writeHead(200, { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' })
      response.end(buildPlaylist())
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

/** Starts the synthetic live server as a child process. */
function startLiveServer(port) {
  const child = spawn(
    process.execPath,
    [path.join(ROOT, 'scripts/live-server.mjs'), String(port)],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The live server did not start in time.')), 30000)

    child.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('listening on')) {
        clearTimeout(timer)
        resolve(child)
      }
    })

    child.stderr.on('data', (chunk) => process.stderr.write(chunk))
    child.on('exit', (code) => reject(new Error(`The live server exited with code ${code}.`)))
  })
}

/**
 * Finds a free port.
 *
 * The verification run must not collide with a dev server the developer
 * already has open, so the ports are chosen rather than fixed.
 */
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

/** Loads the app and installs the test playlist. */
async function openApp(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()

  page.on('pageerror', (error) => console.log(`  [page error] ${error.message}`))

  await page.goto(APP_URL)
  await page.waitForSelector('#channel-search', { timeout: 20000 })

  // Load the test playlist through the app's own playlist manager.
  await page.getByRole('button', { name: 'Open playlist manager' }).click()
  await page.waitForSelector('#playlist-url', { timeout: 10000 })
  await page.fill('#playlist-url', `${APP_URL}/playlist.m3u`)
  await page.locator('#playlist-url').press('Enter')

  // The playlist is loaded when the four test channels appear.
  await waitFor(
    async () => (await page.getByRole('heading', { name: 'Live One' }).count()) > 0,
    20000,
  )

  await page.keyboard.press('Escape')

  return { context, page }
}

/** The current playback position of the video element. */
function currentTime(page) {
  return page.locator('video').evaluate((video) => video.currentTime)
}

/** Clicks a channel in the sidebar. */
async function selectChannel(page, name) {
  await page
    .getByTestId('channel-item')
    .filter({ hasText: name })
    .first()
    .click()
}

/** The channel name shown in the header. */
function channelHeading(page) {
  return page.locator('main h1').first().textContent()
}

async function main() {
  console.log('Verifying the sports viewing features.\n')

  // The ports are chosen at runtime so the run cannot collide with a dev
  // server the developer already has open.
  const appPort = await freePort()
  const livePort = await freePort()
  APP_URL = `http://localhost:${appPort}`
  LIVE_URL = `http://localhost:${livePort}/live.m3u8`

  const liveServer = await startLiveServer(livePort)
  const appServer = await serveApp(appPort)

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'],
  })

  try {
    const { context, page } = await openApp(browser)

    // ---------------------------------------------------------------------
    console.log('Keyboard shortcuts')
    // ---------------------------------------------------------------------

    // Select the live channel so there is something to play.
    await selectChannel(page, 'Live One')

    await waitFor(async () => {
      const paused = await page.locator('video').evaluate((video) => video.paused)
      return paused === false
    }, 25000)
    check('the stream starts playing', await page.locator('video').evaluate((v) => !v.paused))

    // Space toggles playback.
    await page.keyboard.press('Space')
    await waitFor(async () => page.locator('video').evaluate((v) => v.paused), 5000)
    check('Space pauses playback', await page.locator('video').evaluate((v) => v.paused))

    await page.keyboard.press('Space')
    await waitFor(async () => page.locator('video').evaluate((v) => !v.paused), 5000)
    check('Space resumes playback', await page.locator('video').evaluate((v) => !v.paused))

    // M toggles mute.
    const mutedBefore = await page.locator('video').evaluate((v) => v.muted)
    await page.keyboard.press('m')
    await waitFor(async () => page.locator('video').evaluate((v) => v.muted) !== mutedBefore, 5000)
    check('M toggles mute', (await page.locator('video').evaluate((v) => v.muted)) !== mutedBefore)

    // The arrow keys walk the channel list.
    const headingBefore = await channelHeading(page)
    await page.keyboard.press('ArrowDown')
    await waitFor(async () => (await channelHeading(page)) !== headingBefore, 5000)
    const headingAfterDown = await channelHeading(page)
    check('ArrowDown switches to the next channel', headingAfterDown !== headingBefore)

    await page.keyboard.press('ArrowUp')
    await waitFor(async () => (await channelHeading(page)) === headingBefore, 5000)
    check('ArrowUp switches back', (await channelHeading(page)) === headingBefore)

    // The shortcuts must not fire while the viewer is typing.
    //
    // The player's state is made deterministic first: paused and unmuted.
    // Without that, a stream that happens to pause or unmute itself while the
    // keystrokes are in flight looks exactly like a shortcut firing, and the
    // check becomes a coin toss rather than an assertion.
    await page.locator('video').evaluate((video) => {
      video.pause()
      video.muted = false
    })
    await page.focus('#channel-search')
    await page.keyboard.type('Live')
    const typed = await page.inputValue('#channel-search')
    const pausedBeforeTyping = await page.locator('video').evaluate((v) => v.paused)
    const mutedBeforeTyping = await page.locator('video').evaluate((v) => v.muted)
    // The space bar in a text field has to insert a space, not pause.
    await page.keyboard.press('Space')
    await page.keyboard.press('m')
    await new Promise((resolve) => setTimeout(resolve, 400))
    check(
      'typing in the search box is not hijacked',
      (await page.inputValue('#channel-search')).includes(typed),
      `expected ${JSON.stringify(typed)}, got ${JSON.stringify(await page.inputValue('#channel-search'))}`,
    )
    check(
      'the shortcuts do not fire while typing',
      (await page.locator('video').evaluate((v) => v.paused)) === pausedBeforeTyping &&
        (await page.locator('video').evaluate((v) => v.muted)) === mutedBeforeTyping,
      `paused ${pausedBeforeTyping} → ${await page.locator('video').evaluate((v) => v.paused)}, muted ${mutedBeforeTyping} → ${await page.locator('video').evaluate((v) => v.muted)}`,
    )
    await page.fill('#channel-search', '')

    // The check above paused the video on purpose; the live-edge checks that
    // follow need it running again.
    await page.locator('video').evaluate((video) => {
      void video.play().catch(() => undefined)
    })
    await waitFor(async () => page.locator('video').evaluate((v) => !v.paused), 10000)

    // ---------------------------------------------------------------------
    console.log('\nThe LIVE badge')
    // ---------------------------------------------------------------------

    // The live channel must show a badge.
    const liveBadge = page.getByTestId('live-badge')
    await waitFor(async () => (await liveBadge.count()) > 0, 30000)
    check('a live stream shows the LIVE badge', (await liveBadge.count()) > 0)
    check(
      'the badge reads LIVE',
      (await liveBadge.textContent())?.trim().startsWith('LIVE') ?? false,
      (await liveBadge.textContent()) ?? '',
    )

    // Falling behind the live edge turns the badge gray and reveals the
    // sync control. The buffer is bounded by the player's max-buffer
    // setting, so the furthest-back position that is actually playable is
    // the start of the buffered range.
    //
    // The seek is retried: the buffer is filled asynchronously, and a seek
    // issued before it holds is clamped back to the live edge.
    await waitFor(async () => {
      const moved = await page.locator('video').evaluate((video) => {
        if (video.buffered.length === 0) return false
        video.currentTime = video.buffered.start(0)
        return true
      })
      if (!moved) return false
      // Wait for the badge to notice the new distance.
      await new Promise((resolve) => setTimeout(resolve, 1200))
      return (await page.getByTestId('sync-to-live').count()) > 0
    }, 30000)

    const syncButton = page.getByTestId('sync-to-live')
    await waitFor(async () => (await syncButton.count()) > 0, 15000)
    check('falling behind the live edge reveals Sync to Live', (await syncButton.count()) > 0)

    const badgeText = (await liveBadge.textContent()) ?? ''
    check('the badge shows the gap when behind', /LIVE −\d+s/.test(badgeText), badgeText)

    const timeBeforeSync = await currentTime(page)
    await syncButton.click()
    await waitFor(async () => (await currentTime(page)) > timeBeforeSync + 1, 10000)
    check(
      'Sync to Live jumps forward to the live edge',
      (await currentTime(page)) > timeBeforeSync + 1,
      `before=${timeBeforeSync} after=${await currentTime(page)}`,
    )

    // A VOD stream must not show the badge at all.
    await selectChannel(page, 'Vod One')
    await new Promise((resolve) => setTimeout(resolve, 6000))
    check('a VOD stream shows no LIVE badge', (await page.getByTestId('live-badge').count()) === 0)

    // ---------------------------------------------------------------------
    console.log('\nThe mini player')
    // ---------------------------------------------------------------------

    // Back to a live channel so there is a picture to dock.
    await selectChannel(page, 'Live Two')
    await waitFor(async () => (await page.getByTestId('live-badge').count()) > 0, 30000)

    // The badge appears as soon as the manifest parses, which is before the
    // first frame is on screen. The docking check below asserts that
    // playback continues, so the video has to be running by then.
    await waitFor(async () => !(await page.locator('video').evaluate((v) => v.paused)), 30000)

    await page.getByRole('button', { name: 'Mini player' }).click()
    await waitFor(async () => (await page.getByTestId('mini-player-placeholder').count()) > 0, 5000)
    check('the mini player placeholder appears', (await page.getByTestId('mini-player-placeholder').count()) > 0)

    const playerStyle = await page.getByTestId('video-player').evaluate((element) => ({
      position: getComputedStyle(element).position,
      classes: element.className,
      parent: element.parentElement?.className,
    }))
    check(
      'the docked player is fixed to the viewport',
      playerStyle.position === 'fixed',
      JSON.stringify(playerStyle),
    )

    // The video element must survive the swap — that is the whole point of
    // docking rather than remounting.
    const videoAlive = await page.locator('video').evaluate((video) => {
      const before = video.currentTime
      return new Promise((resolve) => {
        setTimeout(() => resolve({ before, after: video.currentTime, paused: video.paused }), 1200)
      })
    })
    check(
      'the video keeps playing while docked',
      videoAlive.after > videoAlive.before && !videoAlive.paused,
      JSON.stringify(videoAlive),
    )

    // Returning to the player restores the full-size layout.
    await page.getByTestId('mini-player-placeholder').getByRole('button').click()
    await waitFor(async () => (await page.getByTestId('mini-player-placeholder').count()) === 0, 5000)
    check('the placeholder disappears when the player is restored', true)

    // ---------------------------------------------------------------------
    console.log('\nThe auto-docking player')
    // ---------------------------------------------------------------------

    // The player docks on its own once it has scrolled out of view, and
    // comes back when it is scrolled to. Two things used to go wrong.
    //
    // It flickered. The dock decision was made by observing a marker that
    // sat below the player — and the player itself moved that marker,
    // because docking took the player out of the flow. Each round trip
    // changed the page's height, the page grew and shrank under the
    // viewer's finger, and the player flipped in and out of the corner
    // seven times over a short scroll.
    //
    // And it appeared as a popup while the player was still on screen. The
    // old threshold docked the player once its bottom edge passed 60% of
    // the way down the column, which is nowhere near "out of view".
    const docking = await page.evaluate(async () => {
      const main = document.querySelector('main')
      const player = document.querySelector('[data-testid="video-player"]')

      // The playlist has to have settled, or the page's height is still
      // changing for reasons that have nothing to do with docking.
      await new Promise((resolve) => setTimeout(resolve, 1500))

      let flips = 0
      let last = player.dataset.mini
      const observer = new MutationObserver(() => {
        if (player.dataset.mini !== last) {
          flips += 1
          last = player.dataset.mini
        }
      })
      observer.observe(player, { attributes: true, attributeFilter: ['data-mini'] })

      const heightBefore = main.scrollHeight

      for (let step = 0; step < 30; step += 1) {
        main.scrollTop += 40
        await new Promise((resolve) => setTimeout(resolve, 35))
      }

      const heightAfter = main.scrollHeight
      observer.disconnect()

      return { flips, heightBefore, heightAfter }
    })

    check(
      'the player does not flicker while the page scrolls',
      docking.flips <= 1,
      `${docking.flips} state changes`,
    )

    check(
      'docking the player does not change the page height',
      Math.abs(docking.heightAfter - docking.heightBefore) <= 1,
      `${docking.heightBefore} → ${docking.heightAfter}`,
    )

    // At the top of the page the player must be in the page, not floating
    // in the corner.
    const atTop = await page.evaluate(async () => {
      const main = document.querySelector('main')
      const player = document.querySelector('[data-testid="video-player"]')

      main.scrollTop = 0
      await new Promise((resolve) => setTimeout(resolve, 500))

      const rect = player.getBoundingClientRect()
      return {
        mini: player.dataset.mini,
        visible: rect.bottom > 0 && rect.top < window.innerHeight,
      }
    })

    check('the player is in the page at the top', atTop.mini === 'false', JSON.stringify(atTop))
    check(
      'the player is on screen at the top',
      atTop.visible === true,
      JSON.stringify(atTop),
    )

    // ---------------------------------------------------------------------
    console.log('\nTheater mode')
    // ---------------------------------------------------------------------

    await page.keyboard.press('t')
    await new Promise((resolve) => setTimeout(resolve, 500))
    const theaterExit = await page.getByRole('button', { name: 'Exit theater mode' }).count()
    check('T enters theater mode', theaterExit > 0)

    await page.keyboard.press('t')
    await new Promise((resolve) => setTimeout(resolve, 500))
    check(
      'T exits theater mode',
      (await page.getByRole('button', { name: 'Exit theater mode' }).count()) === 0,
    )

    await context.close()
  } finally {
    await browser.close()
    appServer.close()
    liveServer.kill()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  process.exit(failed === 0 ? 0 : 1)
}

await main()
