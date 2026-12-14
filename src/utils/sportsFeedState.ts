/**
 * What the sports feed's answer means for what is on screen.
 *
 * The feed cannot fail loudly. `fetchScores` folds every error into its
 * warnings and always resolves, so a total network failure arrives at the
 * hook as an *empty list of matches* — indistinguishable from a genuinely
 * quiet schedule. Left alone, that empties the hub: cards on screen, a
 * minute later, all gone.
 *
 * So the decision of what to do with an answer is kept here, as a pure
 * function of the answer and the state that is already on screen. It is
 * the one place that knows the difference between "there is nothing on" and
 * "the feed did not answer", and it can be exercised without a browser.
 */

import type { SportsFeed, SportsMatch } from '../types/sports'

/** What the hub should show after a fetch. */
export interface FeedResolution {
  /** The matches to show. The old ones when the feed lost everything. */
  matches: SportsMatch[]
  /** The message to show, or null. */
  error: string | null
  /** The leagues that did not answer. */
  warnings: string[]
  /** Whether the matches on screen are the last known good ones. */
  stale: boolean
  /**
   * Whether the feed answered with nothing and there was nothing before.
   *
   * This is the genuinely quiet schedule — no matches are on and none were
   * there before, so there is no failure to report.
   */
  quiet: boolean
}

/**
 * Decides what a feed answer means.
 *
 * @param feed     The answer the feed gave.
 * @param previous The matches already on screen. Zero when there are none.
 * @returns What the hub should now show.
 */
export function resolveFeed(feed: SportsFeed, previous: number): FeedResolution {
  const warnings = feed.warnings ?? []
  const hasMatches = feed.matches.length > 0

  // The feed answered with something. Everything is fine, and the warnings
  // are the leagues that did not answer alongside it.
  if (hasMatches) {
    return {
      matches: feed.matches,
      error: warnings.length > 0 ? warnings.join(' · ') : null,
      warnings,
      stale: false,
      quiet: false,
    }
  }

  // The feed answered with nothing, and there was nothing before either:
  // there is simply nothing on. A league that failed is still worth
  // reporting — the viewer should know the schedule is empty *and* that
  // one competition could not be reached.
  if (previous === 0) {
    return {
      matches: [],
      error: warnings.length > 0 ? warnings.join(' · ') : null,
      warnings,
      stale: false,
      quiet: true,
    }
  }

  // The feed answered with nothing and there *was* something before. The
  // matches on screen are kept — they are the last known good ones — and the
  // failure is reported beside them rather than being allowed to wipe them.
  return {
    matches: [],
    error: 'Could not refresh the scores — showing the last known ones.',
    warnings,
    stale: true,
    quiet: false,
  }
}
