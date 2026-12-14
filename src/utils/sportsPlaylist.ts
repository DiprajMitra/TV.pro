import type { Channel } from '../types'
import { parseM3U } from './m3uParser'

/**
 * The iptv-org sports playlist.
 *
 * iptv-org publishes a per-category playlist as well as the whole
 * catalogue, and both are worth having:
 *
 * - `categories/sports.m3u` holds the sports channels on their own, at
 *   around 127 KB. The sports channels in it are exactly the sports
 *   channels in the aggregate catalogue — the same 513 of them — so it is
 *   the cheap way to load the sports lineup.
 * - `index.m3u` is the whole catalogue: around 2.6 MB, and it holds every
 *   category the app can filter by. The sports channels are found in it by
 *   their `group-title`, because most sports channels are filed under a
 *   single "Sports" group.
 *
 * The category file is the default, because this is a sports-first app and
 * the sports file is a twentieth of the size for exactly the same channels.
 * The aggregate file is the fallback, and it is also offered on its own for
 * a viewer who wants the other categories — news, entertainment and the
 * rest — in the grid.
 */
export const IPTV_ORG_SPORTS_URL = 'https://iptv-org.github.io/iptv/categories/sports.m3u'

/**
 * The whole iptv-org catalogue.
 *
 * The fallback for the auto-loaded sports catalogue, and the default for a
 * viewer who wants every category rather than only the sport.
 */
export const IPTV_ORG_INDEX_URL = 'https://iptv-org.github.io/iptv/index.m3u'

/** The label shown for the iptv-org sports playlist. */
export const IPTV_ORG_SPORTS_LABEL = 'IPTV-org Sports'

/**
 * The group names that mean "this channel is sports".
 *
 * iptv-org writes a single group for most channels, but a channel that spans
 * two categories gets a semicolon-separated list — "News;Sports", for
 * instance. A channel is kept when *any* of its groups is a sports group,
 * because a channel filed under both News and Sports is still a sports
 * channel the viewer came for.
 */
const SPORTS_GROUPS = new Set([
  'sports',
  'football',
  'soccer',
  'cricket',
  'basketball',
  'tennis',
  'golf',
  'rugby',
  'hockey',
  'motorsport',
  'racing',
  'boxing',
  'ufc',
  'mma',
  'wrestling',
  'american football',
  'baseball',
  'volleyball',
  'badminton',
  'athletics',
  'swimming',
  'cycling',
  'snooker',
  'darts',
  'esports',
  'f1',
  'formula 1',
])

/**
 * Whether a channel's group means "sports".
 *
 * The comparison is case-insensitive and ignores the punctuation and extra
 * words a provider may add, so "Sports", "sports" and "SPORTS HD" are all
 * recognised.
 */
export function isSportsGroup(group: string): boolean {
  if (!group) return false

  return group
    .split(/[;,]/)
    .map((part) => part.trim().toLowerCase())
    .some((part) => {
      if (!part) return false
      // A group may carry decoration, e.g. "Sports (HD)". The bare word is
      // what decides.
      const bare = part.replace(/\([^)]*\)/g, '').trim()
      if (SPORTS_GROUPS.has(bare)) return true
      // "Football Channel" and "Sports TV" still count.
      return part.split(/[\s-]+/).some((word) => SPORTS_GROUPS.has(word))
    })
}

/**
 * Whether a channel's URL is one the browser can actually play.
 *
 * The aggregate iptv-org playlist carries the occasional entry that is not
 * an HTTP stream at all — an `srt://` feed, for instance, which is a
 * subtitle protocol rather than a video one. A card offering a stream the
 * player cannot open is worse than no card, so those entries are dropped.
 */
export function isPlayableUrl(url: string): boolean {
  if (!url) return false
  return /^https?:\/\//i.test(url.trim())
}

/**
 * The channels in a playlist that are sports channels.
 *
 * The whole playlist is parsed and then filtered, because the group is
 * written on the `#EXTINF` line and is not known until the entry is read.
 * The channels that are kept keep their original group, so the sidebar still
 * shows which category the provider filed them under.
 */
export function filterSportsChannels(channels: Channel[]): Channel[] {
  return channels.filter(
    (channel) => isSportsGroup(channel.group) && isPlayableUrl(channel.url),
  )
}

/**
 * Parses a playlist and keeps only its sports channels.
 *
 * Returns the channels and the number of entries the whole playlist held, so
 * the viewer can be told that the list has been narrowed.
 */
export function parseSportsPlaylist(text: string, source?: string): {
  channels: Channel[]
  totalEntries: number
  warnings: string[]
} {
  const parsed = parseM3U(text, source)
  return {
    channels: filterSportsChannels(parsed.channels),
    totalEntries: parsed.totalEntries,
    warnings: parsed.warnings,
  }
}
