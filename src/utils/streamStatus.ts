/**
 * Stream availability probing.
 *
 * Probes channel URLs in small concurrent batches so the browser never blocks.
 *
 * Every probe is sent through the CORS proxy: most IPTV providers omit
 * `Access-Control-Allow-Origin`, so a direct browser request fails with a
 * CORS error that is indistinguishable from a dead stream. The worker
 * re-adds the header and preserves the upstream status code, which makes it
 * the only source of an *accurate* verdict.
 */

import { getProxiedUrl } from './proxy'

/** Number of probes running at the same time. */
export const PROBE_CONCURRENCY = 5

/** Per-request timeout in milliseconds. */
export const PROBE_TIMEOUT_MS = 4000

/**
 * HTTP statuses that mean "the server is alive but refuses this verb".
 *
 * These are not a failure — the stream may well be playable — so the probe
 * retries with GET before giving up.
 */
const METHOD_REFUSED = new Set([405, 501])

/** The outcome of a single probe. */
export interface ProbeResult {
  /** Whether the stream looks reachable. */
  status: 'online' | 'offline'
  /** Final HTTP status code, or 0 when the request never completed. */
  httpStatus: number
  /** Which method produced the verdict. */
  method: 'HEAD' | 'GET'
  /** Short human-readable explanation, surfaced in tooltips. */
  reason: string
}

/** Options for a single probe. */
export interface ProbeOptions {
  /** Per-request timeout in milliseconds. Defaults to {@link PROBE_TIMEOUT_MS}. */
  timeoutMs?: number
  /** Cancels the probe (and, via the runner, every sibling probe). */
  signal?: AbortSignal
  /** The proxy base the probe is routed through. Defaults to the active one. */
  proxyBase?: string
}

/** Progress counters for a batch run. */
export interface BatchProgress {
  /** Number of channels that have a verdict. */
  completed: number
  /** Total number of channels in the run. */
  total: number
  /** How many are online. */
  online: number
  /** How many are offline. */
  offline: number
}

/** Callbacks fired by {@link checkStreams}. */
export type BatchCallbacks = {
  /** Called once per channel as soon as its verdict is known. */
  onResult?: (channelId: string, result: ProbeResult) => void
  /** Called after every settled probe. */
  onProgress?: (progress: BatchProgress) => void
  /** Called once when the run finishes or is cancelled. */
  onDone?: (progress: BatchProgress, cancelled: boolean) => void
}

/** A channel as far as the probe runner is concerned. */
export interface ProbeTarget {
  /** Channel id, used as the result key. */
  id: string
  /** Stream URL. May already be proxy-wrapped. */
  url: string
}

/**
 * Runs a single request with a timeout.
 *
 * A dedicated `AbortController` is used so a slow origin cannot hold the
 * batch hostage, and it is linked to the caller's `signal` so that a user
 * cancel tears down every in-flight request at once.
 *
 * @returns The HTTP response, or `null` when the request was aborted.
 */
async function timedFetch(
  url: string,
  method: 'HEAD' | 'GET',
  options: ProbeOptions,
): Promise<{ response: Response | null; timedOut: boolean; cancelled: boolean }> {
  const { timeoutMs = PROBE_TIMEOUT_MS, signal } = options

  const controller = new AbortController()
  let timedOut = false
  let cancelled = false

  const onParentAbort = () => {
    cancelled = true
    controller.abort()
  }

  if (signal) {
    if (signal.aborted) {
      return { response: null, timedOut: false, cancelled: true }
    }
    signal.addEventListener('abort', onParentAbort, { once: true })
  }

  const timer = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    const response = await fetch(url, {
      method,
      signal: controller.signal,
      // `Range` keeps the GET fallback small. A single byte range is
      // CORS-safelisted, so it adds no extra preflight on top of HEAD's.
      ...(method === 'GET' ? { headers: { Range: 'bytes=0-1024' } } : {}),
      mode: 'cors',
      cache: 'no-store',
      redirect: 'follow',
    })

    return { response, timedOut: false, cancelled: false }
  } catch {
    return { response: null, timedOut, cancelled }
  } finally {
    window.clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onParentAbort)
  }
}

/**
 * Turns an HTTP status into a verdict.
 *
 * - 2xx (and 3xx) → online: the origin answered.
 * - 405/501       → the server refuses HEAD; retry with GET.
 * - everything else (4xx, 5xx) → offline. The worker answers 502 when its own
 *   fetch fails and Cloudflare answers 530 for an unresolvable host; both
 *   mean the stream is unreachable.
 */
function classify(status: number): 'online' | 'offline' | 'retry' {
  if (status >= 200 && status < 400) return 'online'
  if (METHOD_REFUSED.has(status)) return 'retry'
  return 'offline'
}

/**
 * Probes a single stream URL and reports whether it looks reachable.
 *
 * HEAD is tried first because it returns the upstream status with no body.
 * Only when the server refuses the verb (405/501) is a range-limited GET
 * used instead — that fallback pulls at most 1KB.
 *
 * @param url     The stream URL. It is always routed through the CORS proxy.
 * @param options Timeout and cancellation controls. `proxyBase` selects which
 *                configured proxy the probe is sent through.
 */
export async function probeStream(url: string, options: ProbeOptions = {}): Promise<ProbeResult> {
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS
  const probeUrl = getProxiedUrl(url, true, options.proxyBase)

  if (!probeUrl) {
    return { status: 'offline', httpStatus: 0, method: 'HEAD', reason: 'No URL' }
  }

  // --- HEAD ---
  const head = await timedFetch(probeUrl, 'HEAD', options)

  if (head.cancelled) {
    return { status: 'offline', httpStatus: 0, method: 'HEAD', reason: 'Cancelled' }
  }

  if (!head.response) {
    return {
      status: 'offline',
      httpStatus: 0,
      method: 'HEAD',
      reason: head.timedOut ? `Timed out after ${timeoutMs}ms` : 'Network error',
    }
  }

  const headStatus = head.response.status
  const headVerdict = classify(headStatus)

  if (headVerdict !== 'retry') {
    return {
      status: headVerdict,
      httpStatus: headStatus,
      method: 'HEAD',
      reason: headVerdict === 'online' ? 'Responded' : `HTTP ${headStatus}`,
    }
  }

  // --- GET fallback (only reached for 405/501) ---
  const get = await timedFetch(probeUrl, 'GET', options)

  if (get.cancelled) {
    return { status: 'offline', httpStatus: 0, method: 'GET', reason: 'Cancelled' }
  }

  if (!get.response) {
    return {
      status: 'offline',
      httpStatus: 0,
      method: 'GET',
      reason: get.timedOut ? `Timed out after ${timeoutMs}ms` : 'Network error',
    }
  }

  const getStatus = get.response.status
  // The verb was already refused once, so a GET refusal means the resource is
  // gone rather than that GET is unsupported.
  const getVerdict = classify(getStatus) === 'online' ? 'online' : 'offline'

  return {
    status: getVerdict,
    httpStatus: getStatus,
    method: 'GET',
    reason: getVerdict === 'online' ? 'Responded' : `HTTP ${getStatus}`,
  }
}

/**
 * Probes many channels in small concurrent batches.
 *
 * The runner keeps at most {@link PROBE_CONCURRENCY} requests in flight and
 * awaits each one, so the event loop is never blocked and the page stays
 * responsive. Aborting `options.signal` stops the run and tears down every
 * in-flight request.
 *
 * @param targets  The channels to probe.
 * @param callbacks Progress and per-result callbacks.
 * @param options  Timeout and cancellation controls.
 */
export async function checkStreams(
  targets: ProbeTarget[],
  callbacks: BatchCallbacks = {},
  options: ProbeOptions = {},
): Promise<void> {
  const { onResult, onProgress, onDone } = callbacks
  const { signal } = options

  const total = targets.length
  const progress: BatchProgress = { completed: 0, total, online: 0, offline: 0 }

  if (total === 0) {
    onDone?.(progress, false)
    return
  }

  let cursor = 0
  let cancelled = false

  const worker = async (): Promise<void> => {
    for (;;) {
      if (cancelled || signal?.aborted) {
        cancelled = true
        return
      }

      const index = cursor
      cursor += 1
      if (index >= total) return

      const target = targets[index]
      const result = await probeStream(target.url, options)

      if (signal?.aborted) {
        cancelled = true
        return
      }

      progress.completed += 1
      if (result.status === 'online') progress.online += 1
      else progress.offline += 1

      onResult?.(target.id, result)
      onProgress?.({ ...progress })
    }
  }

  const workerCount = Math.min(PROBE_CONCURRENCY, total)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  onDone?.({ ...progress }, cancelled)
}
