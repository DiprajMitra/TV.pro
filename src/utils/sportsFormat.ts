/**
 * Formatting helpers for the Sports Hub.
 *
 * These are pure functions with no React and no browser globals, so the
 * countdown can be exercised in plain Node.
 */

import type { MatchStatus, SportsMatch } from '../types/sports'

/** How a countdown reads once the match has started. */
export interface Countdown {
  /** The text shown on the card, e.g. "01h 24m" or "Starts now". */
  label: string
  /** Whole days remaining. Zero when it is under a day away. */
  days: number
  /** Whole hours remaining. */
  hours: number
  /** Whole minutes remaining. */
  minutes: number
  /** True once the kickoff time has passed. */
  hasStarted: boolean
}

/**
 * Builds the countdown for a match.
 *
 * The countdown is only meaningful for an upcoming match: once the match has
 * kicked off, the clock on the card is the match minute, not a timer to it.
 *
 * @param match The match to count down to.
 * @param now   The instant to count down from. Defaults to the current time.
 */
export function countdownFor(match: SportsMatch, now: number = Date.now()): Countdown {
  const kickoff = match.kickoffTime ? Date.parse(match.kickoffTime) : Number.NaN

  if (!Number.isFinite(kickoff)) {
    return { label: 'Time to be confirmed', days: 0, hours: 0, minutes: 0, hasStarted: false }
  }

  const remaining = kickoff - now

  if (remaining <= 0) {
    // Under a minute to go reads better as "Starts now" than as "00h 00m".
    const soon = remaining > -60_000
    return {
      label: soon ? 'Starts now' : 'Started',
      days: 0,
      hours: 0,
      minutes: 0,
      hasStarted: true,
    }
  }

  const totalMinutes = Math.floor(remaining / 60_000)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60

  let label: string
  if (days > 0) {
    label = `${days}d ${String(hours).padStart(2, '0')}h`
  } else if (hours > 0) {
    label = `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`
  } else {
    label = `${String(minutes).padStart(2, '0')}m`
  }

  return { label, days, hours, minutes, hasStarted: false }
}

/**
 * Formats the local kickoff time.
 *
 * The time is shown in the viewer's own timezone — a kickoff at 15:00 UTC
 * is 20:00 in Berlin and 10:00 in New York, and the viewer's device knows
 * which of those they are in.
 */
export function formatKickoff(kickoffTime: string): string {
  const kickoff = kickoffTime ? Date.parse(kickoffTime) : Number.NaN
  if (!Number.isFinite(kickoff)) return 'Time to be confirmed'

  return new Date(kickoff).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Formats the kickoff as a full local date and time.
 *
 * Used as the tooltip on the card, where there is room for the day.
 */
export function formatKickoffLong(kickoffTime: string): string {
  const kickoff = kickoffTime ? Date.parse(kickoffTime) : Number.NaN
  if (!Number.isFinite(kickoff)) return 'Time to be confirmed'

  return new Date(kickoff).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * The score as it is written on a card.
 *
 * A match that has not kicked off has no score, so nothing is shown rather
 * than "0 - 0" — which would be a claim about a game that has not been
 * played.
 */
export function formatScore(match: SportsMatch): string {
  if (match.homeScore === null || match.awayScore === null) return ''

  if (match.status === 'FINISHED') {
    return `${match.homeScore} - ${match.awayScore}`
  }

  return `${match.homeScore} - ${match.awayScore}`
}

/**
 * The short status label shown on a card's badge.
 */
export function statusLabel(status: MatchStatus): string {
  if (status === 'LIVE') return 'LIVE'
  if (status === 'UPCOMING') return 'UPCOMING'
  return 'FULL TIME'
}

/**
 * The headline of a match card — "Arsenal vs Chelsea".
 */
export function matchTitle(match: SportsMatch): string {
  return `${match.homeTeam.name} vs ${match.awayTeam.name}`
}

/**
 * The leagues the hub offers as filter pills.
 *
 * Only the leagues that actually have a match in the feed are offered — an
 * empty pill is a dead end for the viewer.
 */
export function leaguesWithMatches(matches: SportsMatch[]): {
  slug: string
  shortName: string
  count: number
}[] {
  const counts = new Map<string, { shortName: string; count: number }>()

  for (const match of matches) {
    const existing = counts.get(match.league.slug)
    if (existing) {
      existing.count += 1
    } else {
      counts.set(match.league.slug, { shortName: match.league.shortName, count: 1 })
    }
  }

  return [...counts.entries()]
    .map(([slug, entry]) => ({ slug, ...entry }))
    .sort((a, b) => b.count - a.count || a.shortName.localeCompare(b.shortName))
}
