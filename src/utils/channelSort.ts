import type { Channel } from '../types'
import {
  competitionOf,
  competitionOfClub,
  competitionRank,
} from './competitions'
import { channelCompetitionFromRules } from './competitionOverrides'

/**
 * How the channel list is ordered.
 *
 * - `featured`  — the curated streams first, then everything else by name
 * - `league`    — the big competitions first, then by name
 * - `name`      — alphabetical
 * - `servers`   — the channels with the most backup servers first
 */
export type ChannelSort = 'featured' | 'league' | 'name' | 'servers'

/** The label shown on each sort option. */
export const CHANNEL_SORT_LABELS: Record<ChannelSort, string> = {
  featured: 'Featured',
  league: 'By league',
  name: 'A – Z',
  servers: 'Most servers',
}

/**
 * The competition a channel belongs to.
 *
 * The channel is asked in the order of how reliable each answer is:
 *
 * 1. The admin's own `sports-league` tag — the only deliberate statement
 *    about the channel, so it always wins.
 * 2. The channel's group — a provider that files a channel under
 *    "La Liga" is telling us what it carries.
 * 3. The channel's name — "Sky Sports Premier League", "beIN Sports 2 La
 *    Liga" and "Eurosport Bundesliga" all name the competition.
 * 4. The club the channel is named after — "Bayern TV" stands for the
 *    Bundesliga.
 * 5. The curated regional map — a numbered slot such as "Eurosport 2 UK"
 *    says nothing on its own, but the brand and the country together say
 *    exactly one competition.
 *
 * @returns The canonical competition key, or an empty string when the
 *          channel says nothing about what it carries.
 */
export function channelCompetition(channel: Channel): string {
  const tagged = channel.attributes['sports-league'] ?? ''
  if (tagged) {
    // The tag is written by hand in the admin, so it may be spelled any way
    // the admin spelled it — "Premier League", "premier-league", "EPL".
    const fromTag = competitionOf(tagged)
    if (fromTag) return fromTag
    // An unrecognised tag is still the admin's statement, so it is kept as
    // a lowercased key rather than thrown away.
    return tagged.toLowerCase().trim()
  }

  const fromGroup = competitionOf(channel.group)
  if (fromGroup) return fromGroup

  const fromName = competitionOf(channel.name)
  if (fromName) return fromName

  const fromClub = competitionOfClub(channel.name)
  if (fromClub) return fromClub

  return channelCompetitionFromRules(channel)
}

/**
 * The position of a channel's competition in the viewer's order.
 *
 * A competition that is not in the registry comes after every one that is,
 * and the ones that are not in the registry are ordered among themselves by
 * name.
 */
function leagueRank(channel: Channel): number {
  return competitionRank(channelCompetition(channel))
}

/** Whether a channel is one of the curated streams the admin pinned. */
function isFeatured(channel: Channel): boolean {
  return (
    channel.attributes['admin-featured'] === 'true' ||
    channel.attributes['sports-match-id'] !== undefined
  )
}

/** How many servers a channel has. */
function serverCount(channel: Channel): number {
  return channel.sources?.length ?? 1
}

/**
 * Orders a channel list.
 *
 * The sort is stable in the ways that matter: channels in the same league
 * keep their relative order, so the provider's own ordering survives.
 *
 * The copy is made rather than the list sorted in place, because the caller
 * may be holding a list it still needs in its original order — the sidebar
 * and the grid show the same channels.
 */
export function sortChannels(channels: Channel[], sort: ChannelSort): Channel[] {
  const copy = [...channels]

  switch (sort) {
    case 'league':
      return copy.sort((a, b) => {
        const rank = leagueRank(a) - leagueRank(b)
        if (rank !== 0) return rank
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      })

    case 'name':
      return copy.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
      )

    case 'servers':
      return copy.sort((a, b) => {
        const difference = serverCount(b) - serverCount(a)
        if (difference !== 0) return difference
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      })

    case 'featured':
    default:
      return copy.sort((a, b) => {
        // The curated streams come first — a live match that is on right now
        // is worth more than two thousand catalogue entries.
        const featured = Number(isFeatured(b)) - Number(isFeatured(a))
        if (featured !== 0) return featured

        // Then the big competitions.
        const rank = leagueRank(a) - leagueRank(b)
        if (rank !== 0) return rank

        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      })
  }
}

/**
 * The categories offered as filter pills.
 *
 * A provider's group can name several categories at once — iptv-org writes
 * "Culture;Entertainment;Sports;Travel" for a channel that fits all four.
 * Offering that whole string as a pill of its own would put a dozen
 * near-identical, unreadable pills on the strip, and each one would hold a
 * handful of channels.
 *
 * So the categories are the individual names, split on the separator, and a
 * channel is filed under each of them. A viewer looking for "Sports" gets
 * every sports channel, whether the provider filed it under "Sports" alone
 * or under four categories at once.
 *
 * The list is ordered by size, so the categories with the most channels come
 * first. The featured group is pinned to the top whatever its size, because
 * that is where the live matches are.
 */
export function categoryPills(channels: Channel[]): string[] {
  const counts = new Map<string, number>()

  for (const channel of channels) {
    for (const group of splitGroups(channel.group)) {
      counts.set(group, (counts.get(group) ?? 0) + 1)
    }
  }

  return [...counts.entries()]
    .sort((a, b) => {
      if (a[0] === 'Featured / Live Matches') return -1
      if (b[0] === 'Featured / Live Matches') return 1
      return b[1] - a[1]
    })
    .map(([group]) => group)
}

/**
 * The individual categories a channel belongs to.
 *
 * A group that names several categories is split into them, so a channel
 * filed under "News;Sports" is in both the News and the Sports category.
 */
export function splitGroups(group: string): string[] {
  const trimmed = group.trim()
  if (!trimmed) return []

  return trimmed
    .split(/[;,]/)
    .map((part) => part.trim())
    .filter(Boolean)
}

/**
 * Whether a channel belongs to a category.
 *
 * The category is matched against the channel's whole group string, so a
 * category named "Sports" matches a channel whose group is "News;Sports" —
 * which is the whole point of splitting the groups in the first place.
 */
export function channelIsInCategory(channel: Channel, category: string): boolean {
  if (!category) return true
  return splitGroups(channel.group).includes(category)
}

/**
 * The count of channels in each category.
 */
export function categoryCounts(channels: Channel[]): Map<string, number> {
  const counts = new Map<string, number>()

  for (const channel of channels) {
    for (const group of splitGroups(channel.group)) {
      counts.set(group, (counts.get(group) ?? 0) + 1)
    }
  }

  return counts
}
