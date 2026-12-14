/**
 * The one score feed the whole page shares.
 *
 * The dashboard and the Sports Hub are two views of the same thing, and both
 * of them used to own their own copy of the feed. Each mounted its own
 * hook, each started its own sixty-second timer, and each asked the feed
 * for the whole schedule. Switching between the two tabs therefore threw
 * the old work away and started again: three switches in a minute cost
 * seventy-two requests, and the score cards blinked on every one of them.
 *
 * The state now lives here, at module level, rather than inside a React
 * component. There is exactly one copy per page, it survives the view
 * switches, and the timer starts once and keeps running.
 *
 * The store is deliberately free of React so it can be exercised in plain
 * Node — the same precedent `sportsApi.ts` sets. React only enters through
 * `useSyncExternalStore`, which gives tearing-free reads: two components
 * reading the store in the same render always see the same snapshot.
 */

import type { SportsMatch } from '../types/sports'
import { fetchScores, fixtureDates, fixtureDay, liveDates, mergeFeeds } from './sportsApi'
import { feedLeagues } from './competitions'
import { resolveFeed } from './sportsFeedState'
import { loadActiveProxyId, loadProxyEndpoints } from './storage'
import { resolveProxyBase } from './proxy'
import {
  clearCachedScores,
  loadCachedScoresEntry,
  saveCachedScores,
} from './sportsCache'

/**
 * How often the live scores are refreshed.
 *
 * A minute is the right cadence for football: a goal changes the score, and
 * a minute is soon enough to see it without hammering a free public API.
 */
export const SCORES_REFRESH_MS = 60_000

/**
 * How long the store waits before it stops refreshing itself.
 *
 * The two views that show the scores take turns — the viewer switches from
 * the dashboard to the Sports Hub and back — so the store does not shut
 * down the instant the last one leaves. It waits a few seconds, and if
 * somebody comes back in that time the schedule carries on untouched.
 */
export const SHUTDOWN_GRACE_MS = 5_000

/** The snapshot the store publishes. */
export interface FeedSnapshot {
  /** Every match found. */
  matches: SportsMatch[]
  /** The leagues that could not be reached, if any. */
  warnings: string[]
  /** The message from the last failed fetch, or null. */
  error: string | null
  /** Epoch ms of the last successful fetch. */
  lastUpdatedAt: number | null
  /** True while a fetch is in flight. */
  isFetching: boolean
  /** True when there is something on screen and a fetch is in flight. */
  isRefreshing: boolean
  /** True while the very first fetch is in flight. */
  isLoading: boolean
  /** True when the matches on screen are the last known good ones. */
  isStale: boolean
}

/** The empty snapshot — nothing on screen, nothing fetched yet. */
const EMPTY: FeedSnapshot = {
  matches: [],
  warnings: [],
  error: null,
  lastUpdatedAt: null,
  isFetching: false,
  isRefreshing: false,
  isLoading: false,
  isStale: false,
}

/** The store itself. One per page, not one per hook. */
interface FeedStore {
  /** The current snapshot. */
  snapshot: FeedSnapshot
  /** The listeners waiting for the next change. */
  listeners: Set<() => void>
  /** The in-flight fetch, so a second caller joins it rather than starting one. */
  inFlight: Promise<void> | null
  /** The refresh timer. */
  timer: ReturnType<typeof setTimeout> | null
  /** The timer that stops the store once nobody is watching. */
  shutdownTimer: ReturnType<typeof setTimeout> | null
  /** The abort controller of the fetch in flight. */
  controller: AbortController | null
  /** The number of components currently subscribed. */
  subscribers: number
  /** The proxy base the last fetch used. */
  proxyBase?: string
  /**
   * True once a fetch has failed with the proxy in hand.
   *
   * A direct request that fails before the proxy base is known — which is
   * what a viewer on a network that blocks ESPN sees — leaves nothing on
   * screen. The store then knows the next attempt must go through the
   * proxy, so a later change of base is worth another try.
   */
  sawFailure?: boolean
  /**
   * The future window's matches.
   *
   * The future window changes once a day, not once a minute, so its
   * matches are held here and reused until the calendar day turns over.
   */
  fixtures: SportsMatch[]
  /** The day the future window was fetched for. */
  fixtureDay: string
}

/**
 * The proxy the feed falls back to.
 *
 * The store resolves this itself rather than waiting for a React effect to
 * push it in. That is not a matter of taste: the effect runs *after* the
 * first render, so a store that waited for it would begin its first fetch
 * without a proxy — and a viewer whose network blocks the feed directly
 * would get an empty screen with no second attempt, because the fallback
 * only exists on a request that was made with a proxy in hand.
 *
 * The explicit base wins when one has been set (the admin may point the app
 * at a different worker); otherwise the configured endpoint list decides.
 */
export function resolveFeedProxyBase(explicit?: string): string | undefined {
  if (explicit) return explicit

  try {
    const endpoints = loadProxyEndpoints()
    return resolveProxyBase(endpoints, loadActiveProxyId(endpoints))
  } catch {
    // Storage is unavailable — a private window, a blocked cookie. The feed
    // still works directly; it just has no fallback.
    return undefined
  }
}

/**
 * The store.
 *
 * It is created lazily rather than at module scope so that a page which
 * never shows the sports views never pays for the cache read or the timer.
 */
let store: FeedStore | null = null

/** The store, created on first use. */
function getStore(): FeedStore {
  if (store) return store

  // The cache is read once, when the store is created. A visitor who
  // reloads the page sees the cards immediately rather than a spinner.
  const cached = loadCachedScoresEntry<SportsMatch[]>()

  store = {
    snapshot: {
      ...EMPTY,
      matches: cached?.value ?? [],
      lastUpdatedAt: cached?.savedAt ?? null,
      isLoading: !cached,
    },
    listeners: new Set(),
    inFlight: null,
    timer: null,
    shutdownTimer: null,
    controller: null,
    subscribers: 0,
    fixtures: [],
    fixtureDay: '',
  }

  return store
}

/** Publishes a new snapshot and wakes the listeners. */
function publish(next: Partial<FeedSnapshot>): void {
  if (!store) return

  store.snapshot = { ...store.snapshot, ...next }

  for (const listener of store.listeners) listener()
}

/** The snapshot the store currently holds. */
export function getFeedSnapshot(): FeedSnapshot {
  return getStore().snapshot
}

/**
 * Subscribes to the store.
 *
 * @param listener Called after every change.
 * @returns The function that unsubscribes.
 */
export function subscribeFeed(listener: () => void): () => void {
  const current = getStore()

  current.listeners.add(listener)
  current.subscribers += 1

  // A subscriber arriving cancels the pending shutdown.
  if (current.shutdownTimer) {
    clearTimeout(current.shutdownTimer)
    current.shutdownTimer = null
  }

  // The first subscriber starts the work: the fetch and the timer.
  if (current.subscribers === 1) start(current)

  return () => {
    current.listeners.delete(listener)
    current.subscribers -= 1

    if (current.subscribers === 0) scheduleShutdown(current)
  }
}

/**
 * Starts the fetch and the refresh timer.
 *
 * The fetch is skipped when the feed is already fresh — switching between
 * the dashboard and the Sports Hub unmounts one and mounts the other, and
 * that must not cost a fresh cycle of requests.
 */
function start(current: FeedStore): void {
  // The previous timer is cleared first. The store can be started more
  // than once — the views take turns mounting and unmounting — and two
  // timers would mean two fetches a minute.
  if (current.timer) {
    clearTimeout(current.timer)
    current.timer = null
  }

  const age = current.snapshot.lastUpdatedAt
    ? Date.now() - current.snapshot.lastUpdatedAt
    : Number.POSITIVE_INFINITY

  if (age > SCORES_REFRESH_MS) void load(current)

  const tick = () => {
    void load(current)
    current.timer = setTimeout(tick, SCORES_REFRESH_MS)
  }

  current.timer = setTimeout(tick, SCORES_REFRESH_MS)
}

/**
 * Schedules the store to shut down.
 *
 * The timer is not stopped the instant the last subscriber leaves,
 * because the two views take turns: the viewer switches from the dashboard
 * to the Sports Hub and back, and a timer that stopped and restarted each
 * time would throw the schedule away on every switch. The store waits a
 * moment first, and only really stops if nobody comes back.
 */
function scheduleShutdown(current: FeedStore): void {
  if (current.shutdownTimer) clearTimeout(current.shutdownTimer)

  current.shutdownTimer = setTimeout(() => {
    current.shutdownTimer = null
    if (current.subscribers === 0) stop(current)
  }, SHUTDOWN_GRACE_MS)
}

/** Stops the refresh timer and cancels any fetch in flight. */
function stop(current: FeedStore): void {
  if (current.timer) {
    clearTimeout(current.timer)
    current.timer = null
  }

  if (current.shutdownTimer) {
    clearTimeout(current.shutdownTimer)
    current.shutdownTimer = null
  }

  current.controller?.abort()
  current.controller = null
}

/**
 * Fetches the scores.
 *
 * A fetch that is already in flight is joined rather than duplicated, so
 * two components mounting at the same moment — which is what happens when
 * the dashboard and the hub both want the feed — cost one cycle, not two.
 *
 * The two windows are fetched on their own cadences. The live window
 * (yesterday and today) is fetched every cycle, because that is where the
 * score changes. The fixture window (tomorrow and the day after) is
 * fetched once and then reused until the calendar day turns over, because
 * a fixture only moves when a club reschedules it.
 */
async function load(current: FeedStore, options: { force?: boolean } = {}): Promise<void> {
  if (current.inFlight) {
    await current.inFlight
    return
  }

  const controller = new AbortController()
  current.controller = controller

  publish({ isFetching: true, isRefreshing: current.snapshot.matches.length > 0 })

  const leagues = feedLeagues()

  // The proxy base is resolved here, at the moment of the fetch, rather
  // than being whatever the last React effect happened to push into the
  // store. A viewer whose network blocks ESPN gets the proxied attempt on
  // the very first fetch instead of an empty screen.
  const proxyBase = resolveFeedProxyBase(current.proxyBase)
  current.proxyBase = proxyBase

  // The future window is only fetched when it is empty, when the day has
  // turned over, or when the viewer asked for a refresh — a forced refresh
  // means "give me everything now", so it re-asks for the fixtures too.
  const today = fixtureDay()
  const needsFixtures =
    options.force === true || current.fixtureDay !== today || current.fixtures.length === 0

  const request = Promise.all([
    fetchScores(leagues, controller.signal, proxyBase, liveDates()),
    needsFixtures
      ? fetchScores(leagues, controller.signal, proxyBase, fixtureDates())
      : Promise.resolve(null),
  ])
    .then(([live, fixtures]) => {
      if (controller.signal.aborted) return

      if (fixtures) {
        current.fixtures = fixtures.matches
        current.fixtureDay = today
      }

      const feed = mergeFeeds(live, {
        matches: current.fixtures,
        leagues: live.leagues,
        warnings: [],
      })

      const resolution = resolveFeed(feed, current.snapshot.matches.length)

      // A fetch that produced nothing at all, with warnings to say why,
      // is a failure. It is remembered so that a later change of proxy
      // base is worth another attempt: the first fetch may have gone out
      // before the base was known.
      current.sawFailure = resolution.matches.length === 0 && resolution.warnings.length > 0

      if (resolution.stale) {
        // The feed lost everything. The matches on screen are the last
        // known good ones and they stay; the failure is reported beside
        // them.
        publish({
          warnings: resolution.warnings,
          error: resolution.error,
          isFetching: false,
          isRefreshing: false,
          isLoading: false,
          isStale: true,
        })
        return
      }

      publish({
        matches: resolution.matches,
        warnings: resolution.warnings,
        error: resolution.error,
        lastUpdatedAt: Date.now(),
        isFetching: false,
        isRefreshing: false,
        isLoading: false,
        isStale: false,
      })

      saveCachedScores(resolution.matches)
    })
    .catch(() => {
      if (controller.signal.aborted) return

      publish({
        error:
          current.snapshot.matches.length > 0
            ? 'Could not refresh the scores — showing the last known ones.'
            : 'Could not reach the scores feed.',
        isFetching: false,
        isRefreshing: false,
        isLoading: false,
      })
    })
    .finally(() => {
      if (current.inFlight === request) current.inFlight = null
      if (current.controller === controller) current.controller = null
    })

  current.inFlight = request
  await request
}

/**
 * Re-fetches the scores now.
 *
 * The cache is dropped first, so a refresh really does go to the feed
 * rather than serving what was already stored.
 */
export function refreshFeed(): void {
  const current = getStore()
  clearCachedScores()
  void load(current, { force: true })
}

/**
 * Sets the proxy base the feed falls back to.
 *
 * The proxy is only used when the direct fetch is blocked, and it can
 * change while the app is running — the admin may point it at a different
 * worker — so it is held on the store rather than captured by the fetch.
 */
export function setFeedProxyBase(base: string | undefined): void {
  const current = getStore()
  if (current.proxyBase === base) return

  current.proxyBase = base

  // The proxy is only the *fallback* for a blocked direct request, so
  // changing it does not by itself make the feed stale. The fetch is
  // repeated when there is nothing fresh to show.
  const age = current.snapshot.lastUpdatedAt
    ? Date.now() - current.snapshot.lastUpdatedAt
    : Number.POSITIVE_INFINITY

  if (age > SCORES_REFRESH_MS) {
    void load(current)
    return
  }

  // The first fetch may have gone out before the base was known, and it
  // failed for that reason alone. A base that arrives afterwards is worth
  // one more attempt: the screen is empty, and the previous attempt never
  // had the proxy to fall back to.
  if (current.sawFailure && current.snapshot.matches.length === 0) {
    void load(current, { force: true })
  }
}

/**
 * Forgets the shared feed.
 *
 * Used by the verification scripts, which need a store that starts empty.
 */
export function resetFeedStore(): void {
  if (!store) return

  stop(store)
  store = null
}
