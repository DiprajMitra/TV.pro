import { useCallback, useMemo, useRef, useState } from 'react'
import type { PlaybackRoute, ProxyMode } from '../types'

/**
 * Tracks which route a stream is being attempted on and decides when to
 * escalate to the CORS proxy.
 *
 * The escalation rule is deliberately conservative: only a *fatal network*
 * error escalates. Media/decode errors are not caused by CORS, so retrying
 * them through a proxy would just add latency without fixing anything.
 */
export function usePlaybackFallback() {
  /** The user's selected mode. */
  const [mode, setMode] = useState<ProxyMode>('auto')

  /** The route the current attempt is actually using. Drives the badge. */
  const [route, setRoute] = useState<PlaybackRoute>('direct')

  /** True while the player is escalating from direct to proxy. */
  const [isFallingBack, setIsFallingBack] = useState(false)

  /**
   * The route of the attempt currently in flight.
   *
   * This is a ref rather than state because the escalation handler needs to
   * read it synchronously while handling an error, and because reading it
   * must not re-trigger the effect that starts a new attempt.
   */
  const routeRef = useRef<PlaybackRoute>('direct')

  /** Whether the current attempt has already escalated, to avoid loops. */
  const escalatedRef = useRef(false)

  /**
   * Chooses the route to use for a fresh attempt.
   *
   * In `auto` mode every attempt starts direct — escalation only happens
   * after a failure, so a channel that works directly is never proxied.
   */
  const startRoute = useCallback((nextMode: ProxyMode): PlaybackRoute => {
    const nextRoute: PlaybackRoute = nextMode === 'proxy' ? 'proxy' : 'direct'
    escalatedRef.current = false
    setIsFallingBack(false)
    routeRef.current = nextRoute
    setRoute(nextRoute)
    return nextRoute
  }, [])

  /**
   * Records the route an attempt is actually using.
   *
   * Used when the player picks the proxy for a reason of its own — an
   * `http://` stream on an `https://` page is blocked by the browser, so the
   * proxy is not a fallback but the only option. The route badge has to show
   * that, and the escalation guard has to know the attempt did not start
   * direct.
   *
   * Unlike `startRoute`, this does not clear the escalation flag: the player
   * has already decided the route, so there is nothing left to escalate to.
   */
  const noteRoute = useCallback((nextRoute: PlaybackRoute) => {
    routeRef.current = nextRoute
    setRoute(nextRoute)
  }, [])

  /**
   * Decides whether a fatal error should trigger the proxy fallback.
   *
   * The mode is passed in rather than read from the hook's own state, because
   * the parent may own it — the hook's internal `mode` would then be stale.
   *
   * Returns the route to retry on, or null when the error should be surfaced
   * to the user instead.
   */
  const escalate = useCallback(
    (
      failedRoute: PlaybackRoute,
      errorKind: 'network' | 'manifest' | 'media' | 'other',
      activeMode: ProxyMode,
    ): PlaybackRoute | null => {
      // Escalation is only meaningful from a direct attempt, and only in auto
      // mode. In forced modes the user has already stated their preference.
      if (activeMode !== 'auto') return null
      if (failedRoute !== 'direct') return null
      if (escalatedRef.current) return null

      // Media and decode failures are not CORS problems.
      if (errorKind !== 'network' && errorKind !== 'manifest') return null

      escalatedRef.current = true
      setIsFallingBack(true)
      routeRef.current = 'proxy'
      setRoute('proxy')
      return 'proxy'
    },
    [],
  )

  /** The route of the attempt currently in flight. */
  const currentRoute = useCallback(() => routeRef.current, [])

  /** Clears the fallback-in-progress flag once the new attempt settles. */
  const settle = useCallback(() => {
    setIsFallingBack(false)
  }, [])

  // The returned object is memoised so consumers can safely depend on it in
  // effect dependency arrays — a fresh object literal every render would
  // restart playback on each state update.
  return useMemo(
    () => ({
      mode,
      setMode,
      route,
      isFallingBack,
      startRoute,
      noteRoute,
      escalate,
      currentRoute,
      settle,
    }),
    [mode, route, isFallingBack, startRoute, noteRoute, escalate, currentRoute, settle],
  )
}
