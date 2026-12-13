/**
 * The electronic programme guide for the loaded playlist.
 *
 * The hook owns the whole life of a guide: fetching it, parsing it, indexing
 * it by channel, and answering "what is on now" for whichever channel the
 * viewer is watching.
 *
 * The index lives in a ref rather than in state. A guide holds thousands of
 * programmes, and putting that in React state would copy it on every channel
 * change — which happens every time the viewer switches channel.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Channel, EpgNowNext, EpgProgramme, EpgStatus } from '../types'
import { fetchEpg } from '../utils/epgSource'
import { indexProgrammes, normalizeEpgId, parseXmltv, selectNowNext } from '../utils/xmltvParser'

/** The options the guide hook takes. */
export interface UseEpgOptions {
  /** The guide URL of the loaded playlist. Empty means "no guide". */
  url: string
  /** Whether the guide should be fetched through the proxy. */
  useProxy: boolean
  /** The proxy base to route the guide through. */
  proxyBase?: string
  /** Bumped to force a re-fetch of the same URL. */
  refreshToken: number
}

/** What the guide hook gives back. */
export interface UseEpgResult {
  /** The lifecycle of the guide fetch. */
  status: EpgStatus
  /** Why the fetch failed, when it did. */
  error: string | null
  /** True while the guide is being fetched or parsed. */
  isLoading: boolean
  /** How many programmes the guide holds. */
  programmeCount: number
  /** What is on now, and what follows, for a channel. */
  lookup: (channel: Channel | null) => EpgNowNext
  /** Re-fetches the guide. */
  refresh: () => void
}

/** The result of looking up a channel that is not in the guide. */
const EMPTY: EpgNowNext = { now: null, next: null, isGap: false }

/**
 * The names a channel is known by, in the order they are tried.
 *
 * A playlist and a guide rarely agree on how to spell a channel, so several
 * candidates are tried. The chain is `tvg-id` → `tvg-name` → the channel's
 * display name, and the guide's side offers its `id` and its `display-name`.
 *
 * Matching is exact equality on normalised ids. Fuzzy matching would show a
 * *wrong* programme under "Now Playing", which is worse than showing none.
 */
function candidateNames(channel: Channel | null): string[] {
  if (!channel) return []

  const names: string[] = []
  const push = (value: string | undefined | null) => {
    if (!value) return
    const normalized = normalizeEpgId(value)
    if (normalized && !names.includes(normalized)) names.push(normalized)
  }

  push(channel.tvgId)
  push(channel.attributes?.['tvg-name'])
  push(channel.name)

  return names
}

/**
 * Owns the guide for the loaded playlist.
 *
 * @param options The guide URL, the proxy settings and a refresh token.
 */
export function useEpg(options: UseEpgOptions): UseEpgResult {
  const { url, useProxy, proxyBase, refreshToken } = options

  /** The lifecycle of the fetch. */
  const [status, setStatus] = useState<EpgStatus>('idle')

  /** Why the fetch failed, when it did. */
  const [error, setError] = useState<string | null>(null)

  /** How many programmes the guide holds. */
  const [programmeCount, setProgrammeCount] = useState(0)

  /**
   * The parsed guide, indexed by normalised channel id and display name.
   *
   * A ref, not state: the index is large and read on every render of the
   * panel.
   */
  const indexRef = useRef<Map<string, EpgProgramme[]> | null>(null)

  /** The abort controller for the current fetch, so it can be cancelled. */
  const controllerRef = useRef<AbortController | null>(null)

  /** Bumped by `refresh` to re-trigger the fetch effect. */
  const [localToken, setLocalToken] = useState(0)

  /**
   * Looks up what is on now, and what follows, for a channel.
   *
   * The current time is read at call time rather than kept in state, so the
   * answer is right on every render without the hook owning a timer.
   */
  const lookup = useCallback((channel: Channel | null): EpgNowNext => {
    const index = indexRef.current
    if (!index) return EMPTY

    for (const name of candidateNames(channel)) {
      const bucket = index.get(name)
      if (bucket && bucket.length > 0) {
        return selectNowNext(bucket, Date.now())
      }
    }

    return EMPTY
  }, [])

  /** Re-fetches the guide. */
  const refresh = useCallback(() => {
    setLocalToken((token) => token + 1)
  }, [])

  // Fetch, parse and index the guide whenever its source changes.
  useEffect(() => {
    // Cancel a fetch that is still in flight.
    controllerRef.current?.abort()
    controllerRef.current = null

    if (!url) {
      indexRef.current = null
      setProgrammeCount(0)
      setError(null)
      setStatus('idle')
      return
    }

    const controller = new AbortController()
    controllerRef.current = controller

    setStatus('loading')
    setError(null)

    void (async () => {
      try {
        const result = await fetchEpg(url, {
          signal: controller.signal,
          proxyBase,
          useProxy,
        })

        const parsed = parseXmltv(result.text)
        indexRef.current = indexProgrammes(parsed.programmes, parsed.channels)
        setProgrammeCount(parsed.programmes.length)
        setStatus('ready')
      } catch (cause) {
        // An aborted fetch is not a failure — the user moved on.
        if (controller.signal.aborted) return

        indexRef.current = null
        setProgrammeCount(0)
        setError(cause instanceof Error ? cause.message : 'The guide could not be loaded.')
        setStatus('error')
      } finally {
        if (controllerRef.current === controller) controllerRef.current = null
      }
    })()

    return () => {
      controller.abort()
    }
  }, [url, useProxy, proxyBase, refreshToken, localToken])

  // Abort any in-flight fetch when the component unmounts.
  useEffect(() => {
    return () => {
      controllerRef.current?.abort()
    }
  }, [])

  const isLoading = status === 'loading'

  // The returned object is memoised so consumers can depend on it in effect
  // dependency arrays without restarting their effects.
  return useMemo(
    () => ({ status, error, isLoading, programmeCount, lookup, refresh }),
    [status, error, isLoading, programmeCount, lookup, refresh],
  )
}
