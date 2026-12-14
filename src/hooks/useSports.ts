import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SportsFeed, SportsMatch } from '../types/sports'
import { fetchScores, groupMatches } from '../utils/sportsApi'
import { SPORTS_LEAGUES } from '../types/sports'
import { clearCachedScores, loadCachedScores, saveCachedScores } from '../utils/sportsCache'

/**
 * How often the live scores are refreshed.
 *
 * A minute is the right cadence for football: a goal changes the score, and
 * a minute is soon enough to see it without hammering a free public API.
 */
export const SCORES_REFRESH_MS = 60_000

/** Lifecycle of a score fetch. */
export type SportsStatus = 'idle' | 'loading' | 'ready' | 'error'

/** What the Sports Hub needs to render itself. */
export interface SportsState {
  /** Every match found. */
  matches: SportsMatch[]
  /** The matches that are on right now. */
  live: SportsMatch[]
  /** The matches that have not kicked off. */
  upcoming: SportsMatch[]
  /** The matches that are over. */
  completed: SportsMatch[]
  /** True while the first fetch is in flight. */
  isLoading: boolean
  /** True while a refresh is in flight and matches are already on screen. */
  isRefreshing: boolean
  /** The message from the last failed fetch, or null. */
  error: string | null
  /** The leagues that could not be reached, if any. */
  warnings: string[]
  /** Epoch ms of the last successful fetch. */
  lastUpdatedAt: number | null
  /** Re-fetches the scores now. */
  refresh: () => void
}

/**
 * Loads the live scores and keeps them fresh.
 *
 * The refresh happens on a timer rather than on a render, and it only ever
 * replaces the matches in state — it never touches the video player. A
 * viewer watching a match while the score updates must not have their
 * playback interrupted, and because the scores live in their own piece of
 * state, nothing else in the app re-renders because of them.
 *
 * The tick that drives the countdown is separate from the fetch: the
 * countdown has to move every second, but the *scores* only change when a
 * goal does. Ticking them together would re-render the whole hub once a
 * minute for no reason.
 *
 * @param leagues   The leagues to follow. Defaults to the hub's own list.
 * @param proxyBase The CORS proxy used when the direct fetch is blocked.
 */
export function useSports(leagues = SPORTS_LEAGUES, proxyBase?: string): SportsState {
  /**
   * The cached matches, read once when the hook is created.
   *
   * The cache is what makes a reload bearable: the feed costs twenty-four
   * requests across six leagues and four days, and a visitor who reloads
   * the page should see the cards immediately rather than a spinner.
   */
  const cached = useMemo(() => loadCachedScores<SportsMatch[]>(), [])

  const [matches, setMatches] = useState<SportsMatch[]>(cached ?? [])
  const [status, setStatus] = useState<SportsStatus>(cached ? 'ready' : 'idle')
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null)

  /**
   * The abort controller of the request in flight.
   *
   * It is held in a ref so the timer callback can abort it when the hook
   * unmounts or a refresh supersedes it — a request that lands after the
   * component is gone would set state on a dead component.
   */
  const inFlightRef = useRef<AbortController | null>(null)

  /**
   * Whether the hook has fetched at least once.
   *
   * The refresh timer only starts once there is something to refresh, so a
   * hook that is never looked at does not keep hitting the API.
   */
  const hasFetchedRef = useRef(false)

  /**
   * How many matches are on screen.
   *
   * The count is held in a ref rather than read from state, because the
   * fetch callback needs it to decide whether a failure should clear the
   * view — and a callback that depends on the match count is a callback
   * that changes whenever the matches change. That change re-ran the
   * effect that starts the fetch, so the feed was requested again, and
   * again, and again: a refetch loop that also re-rendered the whole
   * dashboard on every pass.
   */
  const matchCountRef = useRef(matches.length)

  /** Fetches the scores. */
  const load = useCallback(async () => {
    // A refresh that supersedes an in-flight request cancels the old one.
    inFlightRef.current?.abort()
    const controller = new AbortController()
    inFlightRef.current = controller

    // The first load shows a spinner; a later one refreshes in place, so the
    // cards on screen do not flicker.
    setStatus((current) => (hasFetchedRef.current ? current : 'loading'))

    try {
      const feed: SportsFeed = await fetchScores(leagues, controller.signal, proxyBase)

      // The request was superseded or the hook unmounted — the result is
      // not wanted.
      if (controller.signal.aborted) return

      setMatches(feed.matches)
      matchCountRef.current = feed.matches.length
      setWarnings(feed.warnings)
      setError(feed.warnings.length > 0 ? feed.warnings.join(' · ') : null)
      setStatus('ready')
      setLastUpdatedAt(Date.now())
      hasFetchedRef.current = true

      // The scores are cached so the next load of the page starts with
      // them on screen instead of a spinner.
      saveCachedScores(feed.matches)
    } catch {
      if (controller.signal.aborted) return

      // A failed fetch that leaves the cached matches on screen is a much
      // better outcome than an empty hub, so the cache is kept and the
      // error is reported alongside it.
      if (matchCountRef.current === 0) {
        setStatus('error')
        setError('Could not reach the scores feed.')
      } else {
        setError('Could not refresh the scores — showing the last known ones.')
      }
    } finally {
      if (inFlightRef.current === controller) inFlightRef.current = null
    }
  }, [leagues, proxyBase])

  // The first fetch, and any refresh after it.
  useEffect(() => {
    void load()

    return () => {
      inFlightRef.current?.abort()
    }
  }, [load])

  // The sixty-second refresh timer.
  //
  // The timer is only started once the first fetch has produced something:
  // an interval that fires before there is anything to refresh is a request
  // nobody is waiting for.
  useEffect(() => {
    if (status !== 'ready') return

    const timer = window.setInterval(() => {
      void load()
    }, SCORES_REFRESH_MS)

    return () => window.clearInterval(timer)
  }, [status, load])

  /**
   * The grouped matches.
   *
   * The grouping is a pure function of the match list, so it is memoised on
   * the list itself rather than recomputed on every render.
   */
  const grouped = useMemo(() => groupMatches(matches), [matches])

  /** Re-fetches the scores now. */
  const refresh = useCallback(() => {
    // The cache is dropped first, so a refresh really does go to the feed
    // rather than serving what was already stored.
    clearCachedScores()
    void load()
  }, [load])

  return {
    matches,
    live: grouped.live,
    upcoming: grouped.upcoming,
    completed: grouped.completed,
    isLoading: status === 'loading',
    isRefreshing: status === 'loading' && hasFetchedRef.current,
    error,
    warnings,
    lastUpdatedAt,
    refresh,
  }
}
