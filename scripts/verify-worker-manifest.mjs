import { createServer } from 'node:http'
import worker from '../worker.js'
import { createUpstreamFetch, startUpstream } from './worker-test-host.mjs'

/**
 * Verification of the worker's HLS manifest handling.
 *
 * The proxy has to recognise a manifest and rewrite its segment URLs, and
 * both jobs are harder than they look:
 *
 * - Providers serve manifests from PHP scripts and from extensionless paths,
 *   so the content type and the URL extension cannot be trusted. The body's
 *   first bytes are the only reliable signal.
 * - A manifest is often reached through a redirect, and its relative
 *   segments are relative to where it *ends up*, not to where it was
 *   requested from.
 *
 * Both are exercised here against a real upstream server.
 *
 *   node scripts/verify-worker-manifest.mjs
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

/** A manifest with relative segment URLs, as a real provider serves one. */
const MANIFEST = ['#EXTM3U', '#EXTINF:-1,Channel One', 'segment1.ts', '#EXTINF:-1,Channel Two', 'segment2.ts', ''].join('\n')

async function main() {
  console.log('Verifying the worker\'s manifest handling.\n')

  /* ---------------------------------------------------------------- */
  console.log('The upstream')
  /* ---------------------------------------------------------------- */

  // A real upstream, so the fetch is a genuine one and the redirect is
  // actually followed.
  const upstream = await startUpstream((request, reply) => {
    const path = request.url.split('?')[0]

    // A redirect to a manifest in a different directory — the case where
    // resolving segments against the requested URL goes wrong.
    if (path === '/redirect') {
      reply.writeHead(302, { Location: '/hls/master.m3u8' })
      reply.end()
      return
    }

    if (path === '/hls/master.m3u8') {
      reply.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
      reply.end(MANIFEST)
      return
    }

    if (path === '/hls/segment1.ts') {
      reply.writeHead(200, { 'Content-Type': 'video/mp2t' })
      reply.end('segment-bytes')
      return
    }

    // A manifest served from a PHP-style endpoint: wrong content type, no
    // extension. Only the body's first bytes reveal what it is.
    if (path === '/live.php') {
      reply.writeHead(200, { 'Content-Type': 'text/html' })
      reply.end(MANIFEST)
      return
    }

    // A manifest at an extensionless path, with a generic content type.
    if (path === '/live/2/') {
      reply.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      reply.end(MANIFEST)
      return
    }

    // A manifest that leads with a byte-order mark and blank lines.
    if (path === '/bom.m3u8') {
      reply.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
      reply.end(`﻿\n\n${MANIFEST}`)
      return
    }

    // An ordinary page. It must not be mistaken for a manifest.
    if (path === '/page.html') {
      reply.writeHead(200, { 'Content-Type': 'text/html' })
      reply.end('<!doctype html><html><body>not a playlist</body></html>')
      return
    }

    reply.writeHead(404, { 'Content-Type': 'text/plain' })
    reply.end('not found')
  })

  const upstreamBase = upstream.origin

  const env = {
    ADMIN_TOKEN: 'secret',
    ADMIN_KV: { async get() { return null }, async put() {} },
    fetch: createUpstreamFetch(upstream.port),
  }
  const base = 'https://worker.test'

  /** Fetches a target through the worker. */
  const proxy = (target) =>
    worker.fetch(new Request(`${base}/?url=${encodeURIComponent(target)}`), env)

  /* ---------------------------------------------------------------- */
  console.log('\nRecognising a manifest')
  /* ---------------------------------------------------------------- */

  // The content type says HTML and the path says PHP — only the body says
  // what it is.
  let response = await proxy(`${upstreamBase}/live.php`)
  let body = await response.text()
  check(
    'a manifest served as text/html from a PHP endpoint is detected',
    response.headers.get('content-type') === 'application/vnd.apple.mpegurl',
    response.headers.get('content-type') ?? '',
  )
  check(
    'its segment URLs are rewritten through the proxy',
    body.includes('https://worker.test/?url=') && !body.includes('\nsegment1.ts'),
    body,
  )

  // The same for an extensionless path with a generic content type.
  response = await proxy(`${upstreamBase}/live/2/`)
  body = await response.text()
  check(
    'a manifest at an extensionless path is detected',
    response.headers.get('content-type') === 'application/vnd.apple.mpegurl',
    response.headers.get('content-type') ?? '',
  )
  check(
    'its segment URLs are rewritten through the proxy',
    body.includes('https://worker.test/?url=') && !body.includes('\nsegment1.ts'),
    body,
  )

  // A byte-order mark and leading blank lines must not hide the header.
  response = await proxy(`${upstreamBase}/bom.m3u8`)
  body = await response.text()
  check(
    'a manifest behind a byte-order mark is detected',
    response.headers.get('content-type') === 'application/vnd.apple.mpegurl',
    response.headers.get('content-type') ?? '',
  )

  // An ordinary page is not a manifest and must be passed through untouched.
  response = await proxy(`${upstreamBase}/page.html`)
  body = await response.text()
  check(
    'an HTML page is not mistaken for a manifest',
    response.headers.get('content-type') === 'text/html',
    response.headers.get('content-type') ?? '',
  )
  check(
    'an HTML page is passed through unchanged',
    body.includes('not a playlist') && !body.includes('worker.test'),
    body,
  )

  /* ---------------------------------------------------------------- */
  console.log('\nResolving relative segments')
  /* ---------------------------------------------------------------- */

  // The manifest is reached through a redirect, so its segments are relative
  // to /hls/ — not to the /redirect path that was requested.
  response = await proxy(`${upstreamBase}/redirect`)
  body = await response.text()
  check(
    'a redirected manifest is followed',
    response.status === 200 && body.startsWith('#EXTM3U'),
    `${response.status}: ${body.slice(0, 80)}`,
  )

  const expectedSegment = `${upstreamBase}/hls/segment1.ts`
  check(
    'its segments resolve against the final URL, not the requested one',
    body.includes(encodeURIComponent(expectedSegment)),
    `expected ${encodeURIComponent(expectedSegment)}\n${body}`,
  )
  check(
    'the segments do not resolve against the redirect path',
    !body.includes(encodeURIComponent(`${upstreamBase}/segment1.ts`)),
    body,
  )

  // A rewritten segment URL must actually work when fetched back.
  const segmentUrl = body
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('https://worker.test/?url='))

  if (!segmentUrl) {
    check('the rewritten segment URL can be fetched back', false, 'no segment URL in the manifest')
  } else {
    const segmentResponse = await worker.fetch(new Request(segmentUrl), env)
    const segmentBody = await segmentResponse.text()
    check(
      'the rewritten segment URL can be fetched back',
      segmentResponse.status === 200 && segmentBody === 'segment-bytes',
      `${segmentResponse.status}: ${segmentBody}`,
    )
  }

  upstream.close()

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
