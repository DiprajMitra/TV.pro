/**
 * Fetching an XMLTV guide.
 *
 * This is the only module that touches the network for the guide. The
 * parsing lives in `xmltvParser.ts`, which is pure, so the awkward part of
 * the job — telling a gzipped body from a plain one — is kept here where
 * `fetch` and `DecompressionStream` exist.
 *
 * The guide can be plain XML (`guide.xml`) or gzipped XML (`guide.xml.gz`),
 * and providers are inconsistent about how they serve the gzipped variant.
 * The detection therefore uses three signals, described on `fetchEpg`.
 */

import { getProxiedUrl } from './proxy'

/** The two bytes every gzip stream starts with. */
const GZIP_MAGIC = [0x1f, 0x8b]

/** The options a guide fetch takes. */
export interface FetchEpgOptions {
  /** Aborts the request when it is signalled. */
  signal?: AbortSignal
  /** The proxy base to route the guide through. */
  proxyBase?: string
  /** Whether the guide should be routed through the proxy at all. */
  useProxy?: boolean
}

/** The outcome of a guide fetch. */
export interface FetchEpgResult {
  /** The guide's text, already inflated if it arrived compressed. */
  text: string
  /** True when the body arrived gzipped and had to be inflated. */
  wasGzipped: boolean
}

/**
 * Whether a URL names a gzipped file.
 *
 * The extension is only a hint: some providers serve `guide.xml` with a
 * gzipped body, and some serve `guide.xml.gz` as plain XML.
 */
function urlLooksGzipped(url: string): boolean {
  try {
    const path = new URL(url).pathname.toLowerCase()
    return path.endsWith('.gz')
  } catch {
    return url.toLowerCase().endsWith('.gz')
  }
}

/**
 * Whether a content type names a gzipped body.
 *
 * Also only a hint: a `.xml.gz` guide is often served as `application/xml`.
 */
function contentTypeLooksGzipped(contentType: string | null): boolean {
  if (!contentType) return false
  const value = contentType.toLowerCase()
  return value.includes('gzip') || value.includes('x-gzip')
}

/**
 * Whether a buffer starts with the gzip magic bytes.
 *
 * This is the ground truth. It has to be checked against the *raw* body,
 * before the browser's own content decoding has run: when a server sends
 * `Content-Encoding: gzip`, the browser has already inflated the body by
 * the time we see it, so the magic bytes are gone and inflating again
 * would corrupt the guide.
 */
function hasGzipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === GZIP_MAGIC[0] && bytes[1] === GZIP_MAGIC[1]
}

/**
 * Inflates a gzip buffer.
 *
 * `DecompressionStream` is a platform API rather than a dependency, so the
 * app carries no gzip library. When it is missing the caller gets a clear
 * message rather than a cryptic failure.
 */
async function inflateGzip(bytes: Uint8Array): Promise<string> {
  const Decompression = (
    globalThis as unknown as {
      DecompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array>
    }
  ).DecompressionStream

  if (!Decompression) {
    throw new Error(
      'This browser cannot decompress gzip guides. Use an uncompressed XMLTV guide instead.',
    )
  }

  const stream = new Response(bytes.buffer as ArrayBuffer).body?.pipeThrough(
    new Decompression('gzip'),
  )
  if (!stream) throw new Error('The guide response had no body.')

  const decoded = await new Response(stream).text()
  return decoded
}

/**
 * Decodes a buffer as UTF-8 text.
 *
 * A byte-order mark is stripped: XMLTV files are often saved with one, and
 * leaving it in front of the XML declaration makes some parsers choke.
 */
function decodeText(bytes: Uint8Array): string {
  const text = new TextDecoder('utf-8').decode(bytes)
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

/**
 * Fetches an XMLTV guide and returns its text.
 *
 * The proxy follows the same rule as the playlist: direct in Auto and
 * Direct mode, through the proxy when the user forces it. One mental model
 * for "how does this app reach the internet" is worth more than a second
 * toggle nobody remembers.
 *
 * Gzip is detected with three signals, because each one alone lies:
 *
 * | Signal | Fails when |
 * | --- | --- |
 * | the URL ends in `.gz` | the guide is `guide.xml` but the server gzips it |
 * | the content type is gzip | the provider serves `.xml.gz` as `application/xml` |
 * | the magic bytes `0x1f 0x8b` | — the ground truth |
 *
 * The algorithm is therefore:
 *
 * 1. Neither hint fires → read the body as text. This is the common case,
 *    a plain `.xml` guide. If the result does not look like XML, the body
 *    is retried through the gzip path using a clone of the response.
 * 2. Either hint fires → read the body as bytes and look at the magic
 *    bytes. Present → inflate. Absent → the browser already inflated it
 *    (or the hint lied) → decode the bytes as text.
 *
 * That is correct in all four combinations: a `.xml.gz` served as
 * `application/gzip`, a `.xml.gz` served as `application/xml`, a `.xml`
 * with `Content-Encoding: gzip`, and a `.xml.gz` with
 * `Content-Encoding: gzip` — where the magic bytes are absent because the
 * browser inflated the body, so it is decoded as text rather than
 * inflated twice.
 *
 * @param url     The guide URL.
 * @param options Abort signal, proxy base and whether to use the proxy.
 */
export async function fetchEpg(
  url: string,
  options: FetchEpgOptions = {},
): Promise<FetchEpgResult> {
  const { signal, proxyBase, useProxy = false } = options

  if (!url) throw new Error('No guide URL was given.')

  const target = getProxiedUrl(url, useProxy, proxyBase)

  const response = await fetch(target, { signal })
  if (!response.ok) {
    throw new Error(`The guide request failed (${response.status}).`)
  }

  const byName = urlLooksGzipped(url)
  const byType = contentTypeLooksGzipped(response.headers.get('content-type'))

  if (!byName && !byType) {
    const text = await response.text()

    // The body announced nothing but might still be gzip. This is rare, but
    // a guide that starts with the magic bytes is not text, so it is worth
    // the retry.
    const bytes = new TextEncoder().encode(text)
    if (!hasGzipMagic(bytes) && text.trimStart().startsWith('<')) {
      return { text, wasGzipped: false }
    }

    // The text is not XML. Try the raw body as gzip.
    const raw = await response.clone().arrayBuffer()
    const rawBytes = new Uint8Array(raw)
    if (hasGzipMagic(rawBytes)) {
      return { text: await inflateGzip(rawBytes), wasGzipped: true }
    }

    return { text, wasGzipped: false }
  }

  const buffer = await response.arrayBuffer()
  const bytes = new Uint8Array(buffer)

  if (hasGzipMagic(bytes)) {
    return { text: await inflateGzip(bytes), wasGzipped: true }
  }

  // The browser already inflated it, or the hint lied. Either way the bytes
  // are plain text now.
  return { text: decodeText(bytes), wasGzipped: false }
}
