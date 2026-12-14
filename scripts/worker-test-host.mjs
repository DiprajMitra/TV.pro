import { createServer } from 'node:http'

/**
 * A local upstream for the worker tests.
 *
 * The worker refuses to proxy loopback, link-local and private targets — it
 * is an open proxy, and the cloud metadata endpoint lives on the link-local
 * range. That refusal is one of the behaviours under test, so the tests
 * need an upstream the worker *is* allowed to reach.
 *
 * The upstream is therefore addressed by a public-looking hostname, and the
 * worker's upstream fetch is routed to it through the `env.fetch` seam.
 * The hostname is never resolved — the seam intercepts the request before
 * any DNS lookup — so the test needs no `/etc/hosts` entry and no public
 * DNS.
 */

/** The hostname the test upstream is addressed by. */
export const TEST_HOST = 'upstream.worker-test.invalid'

/**
 * Starts an HTTP server on the loopback interface.
 *
 * @param {(request: any, reply: any) => void} handler The request handler.
 * @returns {Promise<{origin: string, close: () => void}>} The running
 *   server and the origin to address it by.
 */
export async function startUpstream(handler) {
  const server = createServer(handler)

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  const { port } = server.address()

  return {
    server,
    port,
    origin: `http://${TEST_HOST}:${port}`,
    close: () => server.close(),
  }
}

/**
 * An upstream fetch that routes the test hostname to a local server.
 *
 * Any other hostname goes to the real network, so a test that accidentally
 * reaches for the internet still behaves like the real thing.
 *
 * The hostname is rewritten to the loopback address for the request itself,
 * but the response's `url` is restored to the original — the worker
 * resolves a manifest's relative segments against the *final* URL, so a
 * rewritten `url` would produce rewritten segment URLs that point at
 * `127.0.0.1` instead of at the test host.
 *
 * @param {number} port The port the local server listens on.
 * @returns {(input: any, init?: any) => Promise<any>} The fetch.
 */
export function createUpstreamFetch(port) {
  return async (input, init) => {
    const url = typeof input === 'string' ? new URL(input) : new URL(input.url)

    if (url.hostname !== TEST_HOST) {
      return fetch(input, init)
    }

    url.hostname = '127.0.0.1'

    const response = await fetch(url.toString(), init)

    // The response's `url` is where the request *ended up* — after any
    // redirect. The worker resolves a manifest's relative segments against
    // it, so the hostname is put back while the path is left as it is.
    const finalUrl = new URL(response.url)
    if (finalUrl.hostname === '127.0.0.1') {
      finalUrl.hostname = TEST_HOST
    }

    Object.defineProperty(response, 'url', { value: finalUrl.toString(), configurable: true })

    return response
  }
}
