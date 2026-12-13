import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { readFile } from 'node:fs/promises'
import { existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * End-to-end verification of tolerant playlist fetching and universal stream
 * playback.
 *
 * Covers the three things that used to stop a real-world playlist from
 * working:
 *
 * - the URL's extension is never consulted, so a `.txt` playlist and an
 *   extensionless one both load;
 * - an `#EXTINF` line without `tvg-id` or `tvg-logo` parses, and a
 *   non-Latin channel name gets a stable id rather than its stream URL;
 * - a stream whose URL does not end in `.m3u8` still reaches the player,
 *   and an `http://` stream on an `https://` page is routed through the
 *   proxy instead of being blocked.
 *
 *   npm run verify:streams
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

/**
 * A self-signed certificate for the `https://` part of the suite.
 *
 * The mixed-content rule only exists on a secure page, so the test has to
 * serve the app over TLS. The certificate is generated on demand and lives
 * in the OS temp directory, so nothing is written into the repository.
 */
const TLS_DIR = path.join(os.tmpdir(), 'tvpro-verify-tls')
const TLS_KEY = path.join(TLS_DIR, 'key.pem')
const TLS_CERT = path.join(TLS_DIR, 'cert.pem')

/**
 * Makes sure a usable key and certificate exist.
 *
 * @returns The key and certificate paths.
 */
async function ensureCertificate() {
  if (existsSync(TLS_KEY) && existsSync(TLS_CERT)) {
    return { key: await readFile(TLS_KEY), cert: await readFile(TLS_CERT) }
  }

  mkdirSync(TLS_DIR, { recursive: true })

  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      TLS_KEY,
      '-out',
      TLS_CERT,
      '-days',
      '2',
      '-subj',
      '/CN=localhost',
    ],
    { stdio: 'ignore' },
  )

  return { key: await readFile(TLS_KEY), cert: await readFile(TLS_CERT) }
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
 * A playlist with a `tvg-id`, a logo and a group.
 *
 * The stream points at the local server so the test can watch the request
 * rather than reaching out to the internet.
 */
const fullPlaylist = (origin) => `#EXTM3U
#EXTINF:-1 tvg-id="one" tvg-logo="${origin}/one.png" group-title="General",Channel One
${origin}/live.php
`

/**
 * A complete media playlist.
 *
 * hls.js needs a target duration, so a manifest without one is rejected as
 * unplayable however it was delivered.
 */
const MANIFEST = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXT-X-TARGETDURATION:4',
  '#EXT-X-MEDIA-SEQUENCE:0',
  '#EXTINF:4.0,',
  'segment1.ts',
  '#EXT-X-ENDLIST',
  '',
].join('\n')

/**
 * A playlist with no `tvg-id`, no `tvg-logo` and non-Latin names.
 *
 * The names are the point: a Chinese or Bangla name contains no Latin
 * characters, so the id cannot be a slug of it.
 */
const UTF8_PLAYLIST = `#EXTM3U
#EXTINF:-1 group-title="Sports",体育频道
http://example.com/sports.m3u8
#EXTINF:-1,বাংলা চ্যানেল
http://example.com/bangla.m3u8

#EXTINF:-1,Plain Channel
http://example.com/plain.m3u8
`

/**
 * Serves the built app, the playlists and the streams.
 *
 * `requests` records the paths that were asked for, which is how the test
 * proves a request went through the proxy rather than straight to the
 * origin.
 *
 * `protocol` decides whether the app is served over `http` or `https`. The
 * `https` case exists because the browser's mixed-content rule only applies
 * to a secure page.
 *
 * `streamOrigin` is the origin the playlists point their streams at. It
 * defaults to the app's own origin, but the secure page needs its streams
 * to live on a plain-`http://` origin — that is the whole point of the
 * mixed-content case.
 */
async function serveApp(port, requests, protocol = 'http', streamOrigin) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()
  const appOrigin = `${protocol}://localhost:${port}`
  const streams = streamOrigin ?? appOrigin

  const handler = async (request, response) => {
    const url = new URL(request.url ?? '/', appOrigin)
    requests.push(url.pathname)

    // A playlist served as plain text — the GitHub Gist raw case.
    if (url.pathname === '/playlist.txt') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'text/plain; charset=utf-8',
      })
      response.end(fullPlaylist(streams))
      return
    }

    // The same playlist with no extension at all.
    if (url.pathname === '/playlist-noext') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/octet-stream',
      })
      response.end(fullPlaylist(streams))
      return
    }

    // The UTF-8 playlist, also as plain text.
    if (url.pathname === '/playlist-utf8.txt') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'text/plain; charset=utf-8',
      })
      response.end(UTF8_PLAYLIST)
      return
    }

    // A playlist served without CORS headers. The direct request fails in
    // the browser, so the proxy has to take over.
    if (url.pathname === '/playlist-nocors.txt') {
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end(fullPlaylist(streams))
      return
    }

    // A playlist whose only channel points at a PHP-style endpoint.
    if (url.pathname === '/playlist-php.txt') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'text/plain; charset=utf-8',
      })
      response.end(
        [
          '#EXTM3U',
          '#EXTINF:-1 group-title="Live",PHP Stream',
          `${streams}/live.php`,
          '',
        ].join('\n'),
      )
      return
    }

    // Not a playlist at all.
    if (url.pathname === '/page.html') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'text/html',
      })
      response.end('<!doctype html><html><body>not a playlist</body></html>')
      return
    }

    // A stream that is not an .m3u8: a PHP-style endpoint. It serves a
    // manifest, but nothing about the URL or the content type says so.
    if (url.pathname === '/live.php') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end(MANIFEST)
      return
    }

    if (url.pathname === '/segment1.ts') {
      response.writeHead(200, { 'Content-Type': 'video/mp2t' })
      response.end('segment-bytes')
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
  }

  const server =
    protocol === 'https'
      ? createSecureServer(await ensureCertificate(), handler)
      : createServer(handler)

  await new Promise((resolve) => server.listen(port, resolve))
  return server
}

/**
 * A recording proxy.
 *
 * It forwards to the origin and records what it was asked for, which is how
 * the test proves that a request went through the proxy rather than straight
 * to the origin.
 */
async function serveProxy(port, requests, origin) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)
    const target = url.searchParams.get('url')

    if (!target) {
      response.writeHead(400)
      response.end('Missing ?url= parameter')
      return
    }

    requests.push(new URL(target).pathname)

    const upstream = await fetch(target)
    const body = Buffer.from(await upstream.arrayBuffer())

    response.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'Access-Control-Allow-Origin': '*',
    })
    response.end(body)
  })

  void origin
  await new Promise((resolve) => server.listen(port, resolve))
  return server
}

/**
 * The names of the channels currently listed in the sidebar.
 *
 * The list also holds the admin's curated channels, so a check looks for
 * the channel it expects rather than counting the list.
 */
function channelNames(page) {
  return page
    .locator('[data-testid="channel-item"] span.block.truncate')
    .allTextContents()
}

/** Waits until a channel with the given name is listed. */
async function waitForChannel(page, name, timeout = 20000) {
  return waitFor(async () => (await channelNames(page)).includes(name), timeout)
}

/**
 * Closes the playlist manager, if it is open.
 *
 * A failed load leaves the dialog open, so it has to be closed before the
 * next one can be opened.
 */
async function closeManager(page) {
  if ((await page.locator('#playlist-dialog-title').count()) === 0) return

  // The dialog animates out, so the button is briefly unstable. Pressing
  // Escape is more reliable than clicking a moving target.
  await page.keyboard.press('Escape')
  await page
    .waitForSelector('#playlist-dialog-title', { state: 'detached', timeout: 5000 })
    .catch(async () => {
      await page.getByRole('button', { name: 'Close' }).first().click({ force: true })
      await page.waitForSelector('#playlist-dialog-title', { state: 'detached', timeout: 5000 })
    })
}

/** Loads a playlist through the app's own playlist manager. */
async function loadPlaylist(page, url) {
  await closeManager(page)
  await page.getByRole('button', { name: 'Open playlist manager' }).click()
  await page.waitForSelector('#playlist-url', { timeout: 5000 })
  await page.fill('#playlist-url', url)
  await page.locator('#playlist-url').press('Enter')
}

/** The error the loader is showing, if any. */
async function loaderError(page) {
  const locator = page.locator('[role="alert"]')
  if ((await locator.count()) === 0) return ''
  return ((await locator.first().textContent()) ?? '').trim()
}

async function main() {
  console.log('Verifying tolerant playlist fetching and universal playback.\n')

  const appPort = await freePort()
  const proxyPort = await freePort()

  const appRequests = []
  const proxyRequests = []

  const appServer = await serveApp(appPort, appRequests)
  const proxyServer = await serveProxy(proxyPort, proxyRequests, `http://localhost:${appPort}`)

  const appUrl = `http://localhost:${appPort}`
  const proxyUrl = `http://localhost:${proxyPort}`

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'],
  })

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    page.on('pageerror', (error) => console.log(`  [page error] ${error.message}`))

    await page.goto(appUrl)
    await page.waitForSelector('#channel-search', { timeout: 20000 })

    /* ---------------------------------------------------------------- */
    console.log('\nAccepting any playlist URL')
    /* ---------------------------------------------------------------- */

    await loadPlaylist(page, `${appUrl}/playlist.txt`)
    await waitForChannel(page, 'Channel One')
    check(
      'a .txt playlist loads',
      (await channelNames(page)).includes('Channel One'),
      JSON.stringify(await channelNames(page)),
    )

    // A second playlist, this time with no extension.
    await loadPlaylist(page, `${appUrl}/playlist-noext`)
    await waitForChannel(page, 'Channel One')
    check(
      'an extensionless playlist loads',
      (await channelNames(page)).includes('Channel One'),
      JSON.stringify(await channelNames(page)),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nParsing a tolerant #EXTINF')
    /* ---------------------------------------------------------------- */

    await loadPlaylist(page, `${appUrl}/playlist-utf8.txt`)
    await waitForChannel(page, 'Plain Channel')

    const names = await channelNames(page)
    check(
      'an #EXTINF with no tvg-id or tvg-logo parses',
      names.includes('Plain Channel'),
      JSON.stringify(names),
    )
    check(
      'a Chinese channel name survives intact',
      names.includes('体育频道'),
      JSON.stringify(names),
    )
    check(
      'a Bangla channel name survives intact',
      names.includes('বাংলা চ্যানেল'),
      JSON.stringify(names),
    )

    // The channel ids themselves are checked in the pure-parser suite
    // (`verify:m3u`), where they can be observed directly.

    /* ---------------------------------------------------------------- */
    console.log('\nRejecting a non-playlist')
    /* ---------------------------------------------------------------- */

    await loadPlaylist(page, `${appUrl}/page.html`)
    await waitFor(async () => (await loaderError(page)).length > 0, 20000)
    check(
      'an HTML page is reported as not a playlist',
      (await loaderError(page)).toLowerCase().includes('playlist'),
      await loaderError(page),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nPlaying a stream that is not an .m3u8')
    /* ---------------------------------------------------------------- */

    // The playlist's only channel points at a PHP-style endpoint: the URL
    // has no `.m3u8` extension and the content type is `text/html`. Only
    // the body says what it is.
    await loadPlaylist(page, `${appUrl}/playlist-php.txt`)
    await waitForChannel(page, 'PHP Stream')
    check(
      'a playlist whose channel is a PHP endpoint loads',
      (await channelNames(page)).includes('PHP Stream'),
      JSON.stringify(await channelNames(page)),
    )

    // Play it. The player must hand it to hls.js, which sniffs the body,
    // rather than declaring the format unsupported because of the URL.
    await page
      .locator('[data-testid="channel-item"]')
      .filter({ hasText: 'PHP Stream' })
      .first()
      .click()
    await new Promise((resolve) => setTimeout(resolve, 3000))

    const playerError = await page
      .getByTestId('player-error')
      .textContent()
      .catch(() => '')

    check(
      'the non-.m3u8 stream is not rejected as an unsupported format',
      !(playerError ?? '').includes('Unsupported stream'),
      playerError ?? '',
    )

    // The segment must have been requested — proof the manifest was parsed.
    check(
      'the stream was fetched and its segment requested',
      appRequests.includes('/segment1.ts'),
      JSON.stringify(appRequests),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nRouting an insecure stream through the proxy')
    /* ---------------------------------------------------------------- */

    // The proxy endpoint has to be the recording proxy for the request to be
    // observable, and the app must be told about it.
    await page.evaluate((endpoint) => {
      window.localStorage.setItem(
        'tvpro.proxyEndpoints.v1',
        JSON.stringify([
          {
            id: 'recording',
            label: 'Recording Proxy',
            url: endpoint,
            description: 'A proxy that records what it is asked for.',
          },
        ]),
      )
      window.localStorage.setItem('tvpro.activeProxyId.v1', JSON.stringify('recording'))
      window.localStorage.setItem('tvpro.proxyMode.v1', JSON.stringify('proxy'))
    }, proxyUrl)

    await page.reload()
    await page.waitForSelector('#channel-search', { timeout: 20000 })

    const before = proxyRequests.length

    await loadPlaylist(page, `${appUrl}/playlist.txt`)
    await waitForChannel(page, 'Channel One')

    // Play the channel. The proxy mode is "proxy", so the stream request
    // has to go through the recording proxy.
    await page
      .locator('[data-testid="channel-item"]')
      .filter({ hasText: 'Channel One' })
      .first()
      .click()
    await new Promise((resolve) => setTimeout(resolve, 2500))

    check(
      'the stream request goes through the proxy',
      proxyRequests.length > before,
      `proxy saw ${proxyRequests.length - before} request(s)`,
    )
    check(
      'the proxy was asked for the original stream URL',
      proxyRequests.includes('/live.php'),
      JSON.stringify(proxyRequests),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nRetrying a playlist through the proxy')
    /* ---------------------------------------------------------------- */

    // The proxy mode is now "proxy", so a playlist that sends no CORS
    // headers still loads — the fetch goes through the proxy, which adds
    // them.
    const proxyBefore = proxyRequests.length
    await loadPlaylist(page, `${appUrl}/playlist-nocors.txt`)
    await waitForChannel(page, 'Channel One')
    check(
      'a playlist without CORS headers loads through the proxy',
      (await channelNames(page)).includes('Channel One'),
      JSON.stringify(await channelNames(page)),
    )
    check(
      'the proxy was asked for the playlist',
      proxyRequests.length > proxyBefore && proxyRequests.includes('/playlist-nocors.txt'),
      JSON.stringify(proxyRequests),
    )

    await context.close()

    /* ---------------------------------------------------------------- */
    console.log('\nRouting an insecure stream on a secure page')
    /* ---------------------------------------------------------------- */

    // The mixed-content rule only exists on a secure page, so the app is
    // served over TLS here. The browser context ignores the self-signed
    // certificate.
    const securePort = await freePort()
    const secureRequests = []
    // The secure page's channels point at the plain-HTTP origin, which is
    // what the browser would refuse to load as a subresource.
    const secureServer = await serveApp(
      securePort,
      secureRequests,
      'https',
      `http://localhost:${appPort}`,
    )
    const secureUrl = `https://localhost:${securePort}`

    try {
      const secureContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        ignoreHTTPSErrors: true,
      })
      const securePage = await secureContext.newPage()
      securePage.on('pageerror', (error) => console.log(`  [page error] ${error.message}`))

      await securePage.goto(secureUrl)
      await securePage.waitForSelector('#channel-search', { timeout: 20000 })

      // The proxy mode is "auto", which is the case the requirement calls
      // out: the mode does not say "proxy", but the browser would still
      // block a plain `http://` stream, so the proxy has to take over.
      await securePage.evaluate((endpoint) => {
        window.localStorage.setItem(
          'tvpro.proxyEndpoints.v1',
          JSON.stringify([
            {
              id: 'recording',
              label: 'Recording Proxy',
              url: endpoint,
              description: 'A proxy that records what it is asked for.',
            },
          ]),
        )
        window.localStorage.setItem('tvpro.activeProxyId.v1', JSON.stringify('recording'))
        window.localStorage.setItem('tvpro.proxyMode.v1', JSON.stringify('auto'))
      }, proxyUrl)

      await securePage.reload()
      await securePage.waitForSelector('#channel-search', { timeout: 20000 })

      // The playlist is served over TLS but its stream points at the
      // plain-HTTP origin, which is exactly the case that would be blocked.
      const secureProxyBefore = proxyRequests.length

      await loadPlaylist(securePage, `${secureUrl}/playlist.txt`)
      await waitForChannel(securePage, 'Channel One')

      await securePage
        .locator('[data-testid="channel-item"]')
        .filter({ hasText: 'Channel One' })
        .first()
        .click()
      await new Promise((resolve) => setTimeout(resolve, 2500))

      const secureError = await securePage
        .getByTestId('player-error')
        .textContent()
        .catch(() => '')

      check(
        'an http:// stream on an https:// page is not blocked as mixed content',
        !(secureError ?? '').toLowerCase().includes('mixed content'),
        secureError ?? '',
      )
      check(
        'the insecure stream is routed through the proxy in auto mode',
        proxyRequests.length > secureProxyBefore,
        `proxy saw ${proxyRequests.length - secureProxyBefore} request(s)`,
      )
      check(
        'the proxy was asked for the insecure stream',
        proxyRequests.includes('/live.php'),
        JSON.stringify(proxyRequests),
      )

      await secureContext.close()
    } finally {
      secureServer.close()
    }
  } finally {
    await browser.close()
    appServer.close()
    proxyServer.close()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
