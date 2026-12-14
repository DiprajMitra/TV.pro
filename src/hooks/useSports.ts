import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { SportsMatch } from '../types/sports'
import { groupMatches } from '../utils/sportsApi'
import {
  getFeedSnapshot,
  refreshFeed,
  setFeedProxyBase,
  subscribeFeed,
} from '../utils/sportsFeedStore'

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
  /**
   * True when the scores on screen are older than the cache's lifetime.
   *
   * The feed refreshes once a minute, so this is only ever true when the
   * refresh has failed or the tab has been asleep. It is what the hub uses
   * to warn the viewer that the numbers may not be current.
   */
  isStale: boolean
  /** Re-fetches the scores now. */
  refresh: () => void
}

/**
 * Loads the live scores and keeps them fresh.
 *
 * The scores live in a shared store rather than in this hook, because two
 * views show them — the dashboard and the Sports Hub — and each owning a
 * copy meant that switching between them threw the work away and started a
 * fresh cycle of requests. The store is one per page; this hook is a
 * subscriber to it.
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
 * @param proxyBase The CORS proxy used when the direct fetch is blocked.
 */
export function useSports(proxyBase?: string): SportsState {
  const snapshot = useSyncExternalStore(subscribeFeed, getFeedSnapshot, getFeedSnapshot)

  // The proxy base can change while the app is running — the admin may
  // point it at a different worker — so it is pushed into the store rather
  // than captured by the fetch.
  useEffect(() => {
    setFeedProxyBase(proxyBase)
  }, [proxyBase])

  /**
   * The grouped matches.
   *
   * The grouping is a pure function of the match list, so it is memoised on
   * the list itself rather than recomputed on every render.
   */
  const grouped = useMemo(() => groupMatches(snapshot.matches), [snapshot.matches])

  /** Re-fetches the scores now. */
  const refresh = useCallback(() => {
    refreshFeed()
  }, [])

  return {
    matches: snapshot.matches,
    live: grouped.live,
    upcoming: grouped.upcoming,
    completed: grouped.completed,
    isLoading: snapshot.isLoading,
    isRefreshing: snapshot.isRefreshing,
    error: snapshot.error,
    warnings: snapshot.warnings,
    lastUpdatedAt: snapshot.lastUpdatedAt,
    isStale: snapshot.isStale || isOlderThan(snapshot.lastUpdatedAt, SCORES_STALE_MS),
    refresh,
  }
}

/**
 * How old the scores may be before they are called stale.
 *
 * Three minutes is twice the refresh cadence: long enough that a single
 * slow refresh does not make the hub look broken, short enough that a feed
 * which has genuinely stopped is flagged promptly.
 */
const SCORES_STALE_MS = 3 * 60 * 1000

/**
 * Whether a timestamp is older than a given age.
 *
 * A missing timestamp is not stale — there is nothing to be stale about.
 */
function isOlderThan(timestamp: number | null, age: number): boolean {
  if (timestamp === null) return false
  return Date.now() - timestamp > age
}
