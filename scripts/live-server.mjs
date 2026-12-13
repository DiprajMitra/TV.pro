import { createServer } from 'node:http'

/**
 * A synthetic live HLS server, for verifying the LIVE badge and the
 * sync-to-live control.
 *
 * Every public HLS test stream reachable from this machine is VOD — they all
 * carry an `#EXT-X-ENDLIST`, which is exactly what tells hls.js that a stream
 * has ended. There is no public live stream to test against, so this server
 * builds one: it fetches a real VOD playlist once, takes the real segment
 * URLs out of it, and then serves a sliding window over those segments with
 * no `#EXT-X-ENDLIST` and an advancing media sequence.
 *
 * The media is real (it comes from mux.dev), so the browser decodes genuine
 * frames — but the playlist behaves like a live one, which is what the badge
 * reads.
 *
 *   node scripts/live-server.mjs [port]
 */

const PORT = Number(process.argv[2] ?? 8787)

/** The VOD playlist the segments are lifted from. */
const SOURCE_MANIFEST = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'

/** How many segments the sliding window holds. */
const WINDOW_SIZE = 30

/**
 * How often the live edge advances, in seconds.
 *
 * A real broadcast adds a segment every target duration. The media here is
 * VOD footage, though, so its presentation timestamps only ever move
 * forward — advancing the window faster than the footage advances would
 * rewind the timeline and make hls.js re-align, which is exactly what the
 * latency readout is supposed to measure.
 */
const EDGE_ADVANCE_SECONDS = 11

/** The upstream playlist, fetched once at startup. */
let segments = []
let sourceDuration = 11

/** When the server started, so the live window can slide from a known point. */
const startedAt = Date.now()

/**
 * Fetches the upstream playlist and extracts its segment URLs.
 *
 * The manifest may be a master playlist listing variant playlists rather
 * than a media playlist, so the first variant is resolved too — the browser
 * needs a media playlist with real segment references.
 *
 * Only the segment paths matter — the bytes are proxied from mux.dev, so the
 * content is real video.
 */
async function loadSource() {
  const lines = await fetchPlaylistLines(SOURCE_MANIFEST)

  // A master playlist lists variants; the segments live in one of those.
  const isMaster = lines.some((line) => line.startsWith('#EXT-X-STREAM-INF'))
  let mediaLines = lines
  // Segment URLs are relative to whichever playlist lists them, so the base
  // has to follow the resolution down to the media playlist.
  let base = SOURCE_MANIFEST

  if (isMaster) {
    const variant = pickVariant(lines)
    if (!variant) {
      throw new Error('The source master playlist listed no variants.')
    }
    base = new URL(variant, SOURCE_MANIFEST).toString()
    mediaLines = await fetchPlaylistLines(base)
  }

  segments = mediaLines
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((line) => new URL(line, base).toString())

  if (segments.length === 0) {
    throw new Error('The source manifest contained no segments.')
  }

  // The upstream playlist states its own target duration. Using it keeps the
  // window's timeline honest.
  const targetDurationLine = mediaLines.find((line) => line.startsWith('#EXT-X-TARGETDURATION:'))
  if (targetDurationLine) {
    const parsed = Number(targetDurationLine.split(':')[1])
    if (Number.isFinite(parsed) && parsed > 0) sourceDuration = parsed
  }

  console.log(
    `Loaded ${segments.length} segments from the source manifest (target duration ${sourceDuration}s).`,
  )
}

/** The advertised target duration, which the live playlist also states. */
function targetDuration() {
  return Math.ceil(sourceDuration)
}

/** Fetches a playlist and returns its trimmed lines. */
async function fetchPlaylistLines(url) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Could not load ${url}: HTTP ${response.status}`)
  }
  return (await response.text()).split('\n').map((line) => line.trim())
}

/**
 * Picks the variant to take the segments from.
 *
 * The *lowest* bitrate is chosen, not the first one. The fixture's job is to
 * prove the live edge behaves like a live edge, and the media is only the
 * carrier for that — a 720p rendition is three megabytes a segment and takes
 * eight seconds to arrive from the upstream, which is long enough that the
 * buffer never fills before the test's window closes. The 240p rendition is a
 * tenth of the size and arrives in a third of a second, which keeps the test
 * about the live edge rather than about the upstream's bandwidth.
 */
function pickVariant(lines) {
  // A master playlist alternates an #EXT-X-STREAM-INF line with the URI of
  // the variant it describes, so the attributes and the URI have to be read
  // as pairs.
  const variants = []
  let pending = null

  for (const line of lines) {
    if (line.length === 0) continue

    if (line.startsWith('#EXT-X-STREAM-INF')) {
      const match = line.match(/BANDWIDTH=(\d+)/)
      pending = match ? Number(match[1]) : Number.POSITIVE_INFINITY
      continue
    }

    if (line.startsWith('#')) continue

    if (pending !== null) {
      variants.push({ uri: line, bandwidth: pending })
      pending = null
    }
  }

  if (variants.length === 0) {
    // A playlist that is not a master — there is nothing to choose.
    return lines.find((line) => line.length > 0 && !line.startsWith('#')) ?? null
  }

  variants.sort((a, b) => a.bandwidth - b.bandwidth)
  return variants[0].uri
}

/**
 * Builds the live playlist for a given media sequence number.
 *
 * The window slides forward one segment at a time. Each media sequence
 * number identifies a segment in the live timeline, and hls.js derives the
 * live edge from the highest sequence number it has seen.
 */
function buildLivePlaylist(mediaSequence) {
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${targetDuration()}`,
    `#EXT-X-MEDIA-SEQUENCE:${mediaSequence}`,
    // The playlist is live: no EXT-X-ENDLIST, and no PLAYLIST-TYPE.
    '#EXT-X-INDEPENDENT-SEGMENTS',
  ]

  for (let index = 0; index < WINDOW_SIZE; index += 1) {
    const index2 = mediaSequence + index
    // The footage is finite, so the window clamps at the end rather than
    // wrapping — wrapping would restart the timestamps and make the
    // timeline non-monotonic.
    if (index2 >= segments.length) break

    const segment = segments[index2]
    lines.push(`#EXTINF:${sourceDuration.toFixed(3)},`)
    // The segment is addressed through this server, which relays the bytes.
    lines.push(`/segment?src=${encodeURIComponent(segment)}`)
  }

  return `${lines.join('\n')}\n`
}

/**
 * Proxies a segment request to the upstream host.
 *
 * The browser fetches this server's origin, so the segment bytes have to be
 * fetched here and relayed — the upstream host does not send permissive CORS
 * headers for a browser page on a different origin.
 *
 * Some upstream paths are themselves playlists (the mux.dev variants nest a
 * playlist per rendition), so the response is inspected: a playlist is
 * rewritten to point its segments back here, and anything else is relayed
 * as raw bytes.
 */
async function proxySegment(target, response) {
  try {
    const upstream = await fetch(target)
    if (!upstream.ok) {
      response.writeHead(upstream.status)
      response.end()
      return
    }

    const contentType = upstream.headers.get('content-type') ?? ''
    const body = Buffer.from(await upstream.arrayBuffer())

    if (contentType.includes('mpegurl') || body.subarray(0, 7).toString() === '#EXTM3U') {
      const rewritten = rewritePlaylist(body.toString('utf8'), target)
      response.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      })
      response.end(rewritten)
      return
    }

    response.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    })
    response.end(body)
  } catch (error) {
    response.writeHead(502, { 'Content-Type': 'text/plain' })
    response.end(`Could not fetch the segment: ${error.message}`)
  }
}

/**
 * Rewrites a playlist's segment URLs so they are fetched through this server.
 */
function rewritePlaylist(text, baseUrl) {
  const base = new URL(baseUrl)
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()
      if (trimmed.length === 0 || trimmed.startsWith('#')) return line
      const absolute = new URL(trimmed, base).toString()
      return `/segment?src=${encodeURIComponent(absolute)}`
    })
    .join('\n')
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`)

  // CORS preflight, so the page can talk to this origin freely.
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    })
    response.end()
    return
  }

  if (url.pathname === '/live.m3u8') {
    // The media sequence advances with wall-clock time, so the live edge
    // moves the way a real broadcast's does. It is anchored to the server's
    // start time so the window slides forward smoothly.
    const elapsed = Math.floor((Date.now() - startedAt) / 1000 / EDGE_ADVANCE_SECONDS)
    const mediaSequence = Math.min(elapsed, Math.max(segments.length - WINDOW_SIZE, 0))

    response.writeHead(200, {
      'Content-Type': 'application/vnd.apple.mpegurl',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    })
    response.end(buildLivePlaylist(mediaSequence))
    return
  }

  // Everything else is treated as a segment request.
  if (url.pathname === '/segment') {
    const target = url.searchParams.get('src')
    if (!target) {
      response.writeHead(400, { 'Content-Type': 'text/plain' })
      response.end('Missing the src parameter.')
      return
    }
    void proxySegment(target, response)
    return
  }

  response.writeHead(404, { 'Content-Type': 'text/plain' })
  response.end('Not found.')
})

loadSource()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`Synthetic live server listening on http://localhost:${PORT}/live.m3u8`)
    })
  })
  .catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
