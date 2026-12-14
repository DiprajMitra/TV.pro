import { createServer } from 'node:http'
import worker, { STATE_PATH } from '../worker.js'
import { createUpstreamFetch, startUpstream } from './worker-test-host.mjs'

/**
 * Verification of the Cloudflare Worker.
 *
 * The worker does two jobs — it is the CORS proxy, and it serves the shared
 * store behind the admin dashboard — so both are exercised here against a
 * fake KV binding and a real upstream server.
 *
 * The proxy branch matters as much as the store: it is what every playlist
 * and every stream segment goes through, and a change to its headers can
 * break playback everywhere without any visible error in the app.
 *
 *   node scripts/verify-worker.mjs
 */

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

/** A stand-in for the worker's KV binding. */
function createStore() {
  const map = new Map()

  return {
    async get(key) {
      return map.get(key) ?? null
    },
    async put(key, value) {
      map.set(key, value)
    },
  }
}

/** The environment a fully configured worker sees. */
function createEnv(token = 'secret') {
  return {
    ADMIN_TOKEN: token,
    ADMIN_KV: createStore(),
  }
}

async function main() {
  console.log('Verifying the Cloudflare Worker.\n')

  /* ---------------------------------------------------------------- */
  console.log('The shared store')
  /* ---------------------------------------------------------------- */

  const env = createEnv()
  const base = 'https://worker.test'

  // An empty store is an empty dataset, not an error — the player treats it
  // as "no curated content" rather than as a failure.
  let response = await worker.fetch(new Request(`${base}/api/admin/state`), env)
  check('a read on an empty store succeeds', response.status === 200, String(response.status))

  let payload = await response.json()
  check(
    'the empty store returns an empty dataset',
    payload.state.playlists.length === 0 && payload.state.channels.length === 0,
  )

  // A write needs the token.
  response = await worker.fetch(
    new Request(`${base}/api/admin/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playlists: [], channels: [] }),
    }),
    env,
  )
  check('a write without a token is refused', response.status === 401, String(response.status))

  response = await worker.fetch(
    new Request(`${base}/api/admin/state`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' },
      body: JSON.stringify({ playlists: [], channels: [] }),
    }),
    env,
  )
  check('a write with the wrong token is refused', response.status === 401, String(response.status))

  // The right token publishes.
  const dataset = {
    playlists: [
      {
        id: 'apl-1',
        name: 'Football',
        url: 'https://example.com/playlist.m3u',
        proxyMode: 'auto',
        active: true,
        order: 0,
      },
    ],
    channels: [
      {
        id: 'ach-1',
        title: 'Live Match',
        url: 'https://example.com/live.m3u8',
        logo: '',
        category: 'Football',
        featured: true,
        order: 0,
      },
    ],
  }

  response = await worker.fetch(
    new Request(`${base}/api/admin/state`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
      body: JSON.stringify(dataset),
    }),
    env,
  )
  check('a write with the right token succeeds', response.status === 200, String(response.status))

  response = await worker.fetch(new Request(`${base}/api/admin/state`), env)
  payload = await response.json()
  check(
    'the published dataset reads back',
    payload.state.playlists.length === 1 &&
      payload.state.playlists[0].name === 'Football' &&
      payload.state.channels.length === 1,
  )

  // A malformed payload is refused rather than stored.
  response = await worker.fetch(
    new Request(`${base}/api/admin/state`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
      body: 'not json',
    }),
    env,
  )
  check('a malformed body is refused', response.status === 400, String(response.status))

  response = await worker.fetch(
    new Request(`${base}/api/admin/state`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
      body: '[1,2,3]',
    }),
    env,
  )
  check('an array body is refused', response.status === 400, String(response.status))

  response = await worker.fetch(
    new Request(`${base}/api/admin/state`, { method: 'DELETE' }),
    env,
  )
  check('an unsupported method is refused', response.status === 405, String(response.status))

  // A worker with no token configured cannot be written to at all — it fails
  // closed rather than accepting an unauthenticated write.
  response = await worker.fetch(
    new Request(`${base}/api/admin/state`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer secret' },
      body: '{}',
    }),
    { ADMIN_KV: env.ADMIN_KV },
  )
  check(
    'a worker with no token configured refuses writes',
    response.status === 503,
    String(response.status),
  )

  // A worker with no KV binding says so rather than pretending to work.
  response = await worker.fetch(new Request(`${base}/api/admin/state`), {})
  check('a worker with no KV binding reports it', response.status === 503, String(response.status))

  /* ---------------------------------------------------------------- */
  console.log('\nThe CORS proxy')
  /* ---------------------------------------------------------------- */

  // A real upstream, so the fetch is a genuine one. It is addressed by a
  // hostname that resolves to the loopback interface rather than by
  // `localhost`, because the worker refuses to proxy loopback targets.
  const upstream = await startUpstream((request, reply) => {
    if (request.url.endsWith('.m3u8')) {
      reply.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
      reply.end('#EXTM3U\n#EXTINF:-1,Channel One\nsegment1.ts\n')
      return
    }

    reply.writeHead(200, { 'Content-Type': 'text/plain' })
    reply.end('hello')
  })

  const upstreamBase = upstream.origin
  const upstreamEnv = { ...env, fetch: createUpstreamFetch(upstream.port) }

  response = await worker.fetch(new Request(`${base}/`), env)
  check('a request without a url is refused', response.status === 400, String(response.status))
  // The admin dashboard's health probe asks for exactly this URL, so the
  // refusal has to be readable cross-origin — a response without the CORS
  // header is blocked by the browser before the dashboard can read the
  // status, and the card would report a working worker as offline.
  check(
    'the refusal carries the CORS header',
    response.headers.get('access-control-allow-origin') === '*',
  )

  response = await worker.fetch(new Request(`${base}/?url=not-a-url`), env)
  check('an unparseable url is refused', response.status === 400, String(response.status))
  check(
    'the unparseable-url refusal carries the CORS header',
    response.headers.get('access-control-allow-origin') === '*',
  )

  response = await worker.fetch(
    new Request(`${base}/?url=${encodeURIComponent(`${upstreamBase}/plain.txt`)}`),
    upstreamEnv,
  )
  check('the proxy forwards a target', response.status === 200, String(response.status))
  check('the proxied body comes through', (await response.text()) === 'hello')
  check(
    'the proxy adds the CORS header',
    response.headers.get('access-control-allow-origin') === '*',
  )

  response = await worker.fetch(
    new Request(`${base}/?url=${encodeURIComponent(`${upstreamBase}/playlist.m3u8`)}`),
    upstreamEnv,
  )
  const manifest = await response.text()
  check(
    'the m3u8 content type is set',
    response.headers.get('content-type') === 'application/vnd.apple.mpegurl',
  )
  check(
    'relative segments are rewritten through the proxy',
    manifest.includes('https://worker.test/?url=') && !manifest.includes('\nsegment1.ts'),
    manifest,
  )

  upstream.close()

  /* ---------------------------------------------------------------- */
  console.log('\nCache headers')
  /* ---------------------------------------------------------------- */

  const cacheUpstream = await startUpstream((request, reply) => {
    if (request.url.endsWith('.m3u8')) {
      reply.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
      reply.end('#EXTM3U\n#EXTINF:-1,Channel One\nsegment1.ts\n')
      return
    }

    if (request.url.endsWith('.ts')) {
      reply.writeHead(200, { 'Content-Type': 'video/mp2t' })
      reply.end('segment')
      return
    }

    reply.writeHead(200, { 'Content-Type': 'video/mp4' })
    reply.end('movie')
  })

  const cacheBase = cacheUpstream.origin
  const cacheEnv = { ...env, fetch: createUpstreamFetch(cacheUpstream.port) }

  response = await worker.fetch(
    new Request(`${base}/?url=${encodeURIComponent(`${cacheBase}/playlist.m3u8`)}`),
    cacheEnv,
  )
  check(
    'the manifest is cached briefly',
    response.headers.get('cache-control') === 'public, max-age=30',
    String(response.headers.get('cache-control')),
  )

  response = await worker.fetch(
    new Request(`${base}/?url=${encodeURIComponent(`${cacheBase}/segment1.ts`)}`),
    cacheEnv,
  )
  check(
    'a segment is cached for a long time',
    response.headers.get('cache-control') === 'public, max-age=31536000, immutable',
    String(response.headers.get('cache-control')),
  )

  response = await worker.fetch(
    new Request(`${base}/?url=${encodeURIComponent(`${cacheBase}/movie.mp4`)}`),
    cacheEnv,
  )
  check(
    'a growing mp4 is cached briefly',
    response.headers.get('cache-control') === 'public, max-age=60',
    String(response.headers.get('cache-control')),
  )

  // The dataset is public, but it must not be cached between the admin's
  // write and the next read.
  response = await worker.fetch(new Request(`${base}${STATE_PATH}`), env)
  check(
    'the admin state is never cached',
    response.headers.get('cache-control') === 'no-store',
    String(response.headers.get('cache-control')),
  )

  check(
    'the CORS headers vary on the origin',
    response.headers.get('vary') === 'Origin',
    String(response.headers.get('vary')),
  )

  cacheUpstream.close()

  /* ---------------------------------------------------------------- */
  console.log('\nPrivate targets are refused')
  /* ---------------------------------------------------------------- */

  // The worker is an open proxy. A target on the loopback interface, the
  // link-local range or an internal hostname must be refused before the
  // upstream is touched.
  const refused = [
    ['a loopback address', 'http://127.0.0.1/secret'],
    ['the loopback address by name', 'http://localhost/secret'],
    ['a link-local metadata address', 'http://169.254.169.254/latest/meta-data/'],
    ['an internal hostname', 'http://service.internal/secret'],
    ['a local hostname', 'http://printer.local/secret'],
    ['a non-http scheme', 'file:///etc/passwd'],
  ]

  for (const [label, target] of refused) {
    response = await worker.fetch(
      new Request(`${base}/?url=${encodeURIComponent(target)}`),
      env,
    )
    check(`${label} is refused`, response.status === 400, String(response.status))
    check(
      `${label} refusal carries the CORS header`,
      response.headers.get('access-control-allow-origin') === '*',
    )
  }

  /* ---------------------------------------------------------------- */
  console.log('\nAn oversized manifest')
  /* ---------------------------------------------------------------- */

  const hugeUpstream = await startUpstream((request, reply) => {
    reply.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
    // Well past the two megabyte cap.
    reply.end(`#EXTM3U\n${'#EXTINF:-1,\n'.repeat(200000)}`)
  })

  const hugeBase = hugeUpstream.origin
  const hugeEnv = { ...env, fetch: createUpstreamFetch(hugeUpstream.port) }

  response = await worker.fetch(
    new Request(`${base}/?url=${encodeURIComponent(`${hugeBase}/huge.m3u8`)}`),
    hugeEnv,
  )
  check('an oversized manifest is refused', response.status === 502, String(response.status))

  hugeUpstream.close()

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
