/**
 * A cache for the two network feeds the app reads on every visit.
 *
 * Neither feed is precious. The scores change every minute and the
 * catalogue changes every few days, so a stale copy is far better than no
 * copy — and a visitor who opens the app on a phone should not wait for
 * twenty-four scoreboard requests and a playlist download before they see
 * anything.
 *
 * The cache lives in `localStorage` rather than in memory so that it survives
 * a reload, which is the case that actually costs the visitor: a page load
 * is where the twenty-four requests happen.
 */

/** The storage key for the cached scores. */
const SCORES_KEY = 'tvpro.sports.scores.v1'

/** The storage key for the cached sports catalogue. */
const CATALOGUE_KEY = 'tvpro.sports.catalogue.v1'

/**
 * How long the scores stay usable.
 *
 * The feed refreshes every minute anyway, so a cache that is only a couple
 * of minutes old is barely noticeable — but it covers the reload, which is
 * the expensive case.
 */
export const SCORES_TTL_MS = 3 * 60 * 1000

/**
 * How long the catalogue stays usable.
 *
 * The iptv-org catalogue changes rarely, and it is the larger download of
 * the two, so it is kept for far longer. A day is short enough that a
 * provider that has fixed its stream is picked up the next day.
 */
export const CATALOGUE_TTL_MS = 24 * 60 * 60 * 1000

/** A cached value and when it was written. */
interface CacheEntry<T> {
  /** The value that was cached. */
  value: T
  /** Epoch ms of the write. */
  savedAt: number
}

/** Reads a cache entry, or null when there is none or it has expired. */
function readEntry<T>(key: string, ttl: number): CacheEntry<T> | null {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null

    const entry = JSON.parse(raw) as CacheEntry<T>
    if (!entry || typeof entry.savedAt !== 'number') return null

    if (Date.now() - entry.savedAt > ttl) return null

    return entry
  } catch {
    return null
  }
}

/** Writes a cache entry. */
function writeEntry<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.setItem(key, JSON.stringify({ value, savedAt: Date.now() }))
  } catch {
    // Storage can be unavailable (private mode / quota). The cache is a
    // convenience, so failing to write it is not an error worth surfacing.
  }
}

/**
 * The cached scores, when they are still fresh enough to show.
 *
 * @returns The cached matches, or null when there is no usable cache.
 */
export function loadCachedScores<T>(): T | null {
  return readEntry<T>(SCORES_KEY, SCORES_TTL_MS)?.value ?? null
}

/**
 * The cached scores together with the moment they were written.
 *
 * The timestamp matters: a visitor who opens the app onto a warm cache is
 * looking at scores that were current when they were written, and the
 * interface has to be able to say how old they are rather than presenting
 * them as live.
 *
 * @returns The cached matches and when they were saved, or null.
 */
export function loadCachedScoresEntry<T>(): { value: T; savedAt: number } | null {
  const entry = readEntry<T>(SCORES_KEY, SCORES_TTL_MS)
  if (!entry) return null
  return { value: entry.value, savedAt: entry.savedAt }
}

/**
 * Caches the scores.
 */
export function saveCachedScores<T>(matches: T): void {
  writeEntry(SCORES_KEY, matches)
}

/**
 * The cached catalogue, when it is still fresh enough to show.
 *
 * @returns The cached channels, or null when there is no usable cache.
 */
export function loadCachedCatalogue<T>(): T | null {
  return readEntry<T>(CATALOGUE_KEY, CATALOGUE_TTL_MS)?.value ?? null
}

/**
 * Caches the catalogue.
 */
export function saveCachedCatalogue<T>(channels: T): void {
  writeEntry(CATALOGUE_KEY, channels)
}

/**
 * Forgets the cached scores.
 *
 * Called when the viewer asks for a refresh, so the next fetch really is a
 * fresh one.
 */
export function clearCachedScores(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(SCORES_KEY)
  } catch {
    // Nothing to do — the cache is a convenience.
  }
}
