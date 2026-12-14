/**
 * Formatting helpers for the Sports Hub.
 *
 * These are pure functions with no React and no browser globals, so the
 * countdown can be exercised in plain Node.
 */

import type { Channel } from '../types'
import type { MatchStatus, SportsMatch } from '../types/sports'
import { competitionForEspnSlug } from './competitions'
import { channelCompetition } from './channelSort'
import { curatedCompetitions } from './competitionOverrides'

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

/**
 * The competition a match belongs to, as the canonical key.
 *
 * @param match The match.
 * @returns The competition key, or an empty string when the feed covers a
 *          competition the app does not track.
 */
export function matchCompetition(match: SportsMatch): string {
  return competitionForEspnSlug(match.league.slug)
}

/**
 * The channels that carry a match's competition.
 *
 * A match is "the Premier League at 15:00", and the channels that carry it
 * are the Premier League channels. This is the bridge between the two
 * halves of the app: the feed says which competition a match belongs to, and
 * the channel list says which competition each channel carries.
 *
 * A broadcaster does not give one competition to one slot. The Premier
 * League in the Arab world is on beIN Sports 1, 2, 4 and 5 at once, because
 * the rights package covers all 380 matches and four channels carry them
 * between them. So a channel is offered for a match when the competition is
 * anywhere in the channel's list — its own competition, or one of the others
 * it carries alongside.
 *
 * The channels that carry nothing are left out — a channel that says nothing
 * about its competition is not evidence that it carries this one.
 *
 * The channels whose *own* competition is this one come first. A channel
 * that merely carries the competition alongside another one is a second
 * choice, and a viewer picking a shortcut for a Premier League fixture
 * should see the Premier League channel at the top rather than whichever
 * one the playlist happened to list first.
 *
 * @param match    The match.
 * @param channels Every channel the viewer can watch.
 * @returns The channels that carry the match's competition.
 */
export function channelsForMatch(match: SportsMatch, channels: Channel[]): Channel[] {
  const competition = matchCompetition(match)
  if (!competition) return []

  const carrying = channels.filter((channel) => channelCarries(channel, competition))

  return carrying.sort((a, b) => {
    const aOwn = channelCompetition(a) === competition ? 0 : 1
    const bOwn = channelCompetition(b) === competition ? 0 : 1

    if (aOwn !== bOwn) return aOwn - bOwn
    return a.name.localeCompare(b.name)
  })
}

/**
 * Whether a channel carries a competition.
 *
 * The channel's own competition is the first thing checked, and the
 * competition is then looked for among the others the channel carries. The
 * admin's own tag counts for the channel's own competition only, because a
 * tag says what the channel is *for*, not what else it might show.
 *
 * @param channel     The channel.
 * @param competition The canonical competition key.
 * @returns True when the channel carries the competition.
 */
export function channelCarries(channel: Channel, competition: string): boolean {
  if (!competition) return false

  const own = channelCompetition(channel)
  if (own === competition) return true

  return curatedCompetitions(channel.name).includes(competition)
}

/**
 * The next match that has not kicked off yet.
 *
 * "Next" means the one that kicks off soonest, which is not necessarily
 * the first in the feed: the feed arrives in no particular order, and a
 * match listed first may kick off last.
 *
 * @param matches The matches.
 * @returns The soonest upcoming match, or undefined when there is none.
 */
export function nextUpcoming(matches: SportsMatch[]): SportsMatch | undefined {
  const upcoming = matches.filter((match) => match.status === 'UPCOMING')

  return upcoming.reduce<SportsMatch | undefined>((soonest, match) => {
    if (!soonest) return match

    const matchKickoff = Date.parse(match.kickoffTime)
    const soonestKickoff = Date.parse(soonest.kickoffTime)

    // A match with no kickoff time is not comparable, so it never displaces
    // one that has a real time.
    if (!Number.isFinite(matchKickoff)) return soonest
    if (!Number.isFinite(soonestKickoff)) return match

    return matchKickoff < soonestKickoff ? match : soonest
  }, undefined)
}
