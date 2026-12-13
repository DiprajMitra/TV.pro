/**
 * Domain types for the Sports Hub.
 *
 * The Sports Hub has two halves that must not be confused with one another:
 *
 * 1. **The curated sports content** — which playlists are sports playlists,
 *    which single channels are sports channels, and which stream servers are
 *    attached to which match. The admin owns this; it lives in
 *    `adminStorage.ts` alongside the rest of the curated dataset.
 * 2. **The live scores** — who is playing, what the score is, when the match
 *    kicks off. These come from a public feed and are never stored; they are
 *    fetched, normalised and thrown away.
 *
 * The two meet at one point: a {@link FeaturedMatchLink} names the match it
 * belongs to, and the match's id comes from the score feed.
 */

import type { AdminProxyMode } from './admin'

/**
 * A league the score feed covers.
 *
 * The `slug` is the ESPN competition path segment — `eng.1` for the Premier
 * League — and is what the API request is built from.
 */
export interface SportsLeague {
  /** Stable identifier, also the API path segment. */
  slug: string
  /** The full name, e.g. "English Premier League". */
  name: string
  /** The short name shown on the filter pills, e.g. "Premier League". */
  shortName: string
  /**
   * The pill's even shorter label.
   *
   * "Premier League" is too long for a filter row next to four other
   * leagues, so the pills use an abbreviation instead.
   */
  abbreviation: string
}

/**
 * The leagues the hub follows.
 *
 * These are the competitions with enough coverage to be worth a permanent
 * place in the feed. The list is deliberately short: a dozen tabs is worse
 * than six good ones.
 */
export const SPORTS_LEAGUES: SportsLeague[] = [
  { slug: 'eng.1', name: 'English Premier League', shortName: 'Premier League', abbreviation: 'PL' },
  { slug: 'uefa.champions', name: 'UEFA Champions League', shortName: 'Champions League', abbreviation: 'UCL' },
  { slug: 'esp.1', name: 'Spanish La Liga', shortName: 'La Liga', abbreviation: 'LaLiga' },
  { slug: 'ita.1', name: 'Italian Serie A', shortName: 'Serie A', abbreviation: 'SerieA' },
  { slug: 'ger.1', name: 'German Bundesliga', shortName: 'Bundesliga', abbreviation: 'Bundesliga' },
  { slug: 'uefa.europa', name: 'UEFA Europa League', shortName: 'Europa League', abbreviation: 'UEL' },
]

/** The league used when a feed event names one the hub does not know. */
export const UNKNOWN_LEAGUE: SportsLeague = {
  slug: 'unknown',
  name: 'Football',
  shortName: 'Football',
  abbreviation: 'Football',
}

/** Where a team plays — the half of the pitch, used to lay the card out. */
export type MatchSide = 'home' | 'away'

/** One of the two teams in a match. */
export interface SportsTeam {
  /** The team's display name, e.g. "Arsenal". */
  name: string
  /** The three-letter abbreviation, e.g. "ARS". */
  abbreviation: string
  /** The team crest URL. Empty when the feed has none. */
  badge: string
}

/**
 * How far along a match is.
 *
 * - `LIVE`     — in play right now
 * - `UPCOMING` — has not kicked off yet
 * - `FINISHED` — played and over
 */
export type MatchStatus = 'LIVE' | 'UPCOMING' | 'FINISHED'

/** A single match, normalised out of the feed's own shape. */
export interface SportsMatch {
  /** The feed's event id. Stable across refreshes, so it keys the attached servers. */
  id: string
  /** The league the match belongs to. */
  league: SportsLeague
  /** The home team. */
  homeTeam: SportsTeam
  /** The away team. */
  awayTeam: SportsTeam
  /** The home score. `null` before the match kicks off. */
  homeScore: number | null
  /** The away score. `null` before the match kicks off. */
  awayScore: number | null
  /** Where the match is in its lifecycle. */
  status: MatchStatus
  /**
   * The match clock, as the feed writes it.
   *
   * "67'", "HT", "FT" — the feed's own formatting, kept verbatim, because a
   * half-time break is not a number of minutes and pretending otherwise would
   * be a lie.
   */
  minute: string
  /** The kickoff time, as an ISO 8601 timestamp. */
  kickoffTime: string
  /** The venue's full name, e.g. "Emirates Stadium". */
  venue: string
  /** The head-to-head headline the feed publishes, e.g. "Matchweek 15". */
  note: string
}

/** The outcome of a score fetch. */
export interface SportsFeed {
  /** Every match found, across every league. */
  matches: SportsMatch[]
  /** The leagues that answered. */
  leagues: SportsLeague[]
  /** Non-fatal problems — a league that did not answer, mostly. */
  warnings: string[]
}

/**
 * A sports playlist: an M3U the admin has designated as sports content.
 *
 * It is separate from {@link AdminPlaylist} because a playlist can be both:
 * the general list may also carry the sports channels. The sports section
 * adds the sports-only meaning on top.
 */
export interface SportsPlaylist {
  /** Stable identifier. */
  id: string
  /** The name the admin gives it, e.g. "Football M3U". */
  name: string
  /** The absolute URL of the `.m3u` file. */
  url: string
  /** How this playlist's streams are routed. */
  proxyMode: AdminProxyMode
  /**
   * Whether the playlist is used by the Sports Hub.
   *
   * A hidden sports playlist stays configured but is not published — the way
   * to park a provider that is down for the weekend.
   */
  active: boolean
  /** Position in the list. Lower comes first. */
  order: number
  /** How many channels the last parse check found. */
  lastChannelCount?: number
}

/** A single sports channel — one stream, tagged with its sport and league. */
export interface SportsChannel {
  /** Stable identifier. */
  id: string
  /** The display title, e.g. "Sky Sports Main Event". */
  title: string
  /** The absolute URL of the `.m3u8` stream. */
  url: string
  /** The artwork URL. Optional — a lettered placeholder is used without it. */
  logo: string
  /** The sport, e.g. "Football" or "Cricket". */
  sport: string
  /** The league or competition, e.g. "Premier League". */
  league: string
  /** How this stream is routed. */
  proxyMode: AdminProxyMode
  /** Whether the channel appears in the Sports Hub. */
  active: boolean
  /** Position in the list. Lower comes first. */
  order: number
}

/**
 * A stream server attached to a specific match.
 *
 * This is the Sportzfy/Cricfy pattern: one match, several servers, and the
 * viewer picks the one that works from their own connection.
 */
export interface FeaturedMatchLink {
  /** Stable identifier. */
  id: string
  /**
   * The feed's event id this server belongs to.
   *
   * The admin types it, or picks it from the live feed list in the
   * dashboard — the dashboard shows the matches on offer, so the id rarely
   * has to be typed by hand.
   */
  matchId: string
  /** The server's label, e.g. "Server 1 - HD". */
  label: string
  /** The absolute URL of the `.m3u8` stream. */
  url: string
  /** How this stream is routed. */
  proxyMode: AdminProxyMode
  /** Position in the match's server list. Lower comes first. */
  order: number
}

/**
 * The whole sports configuration, as published to the player.
 *
 * It is stored alongside the rest of the curated dataset, in the same
 * `AdminState`, so one publish carries both.
 */
export interface SportsConfig {
  /** The M3U playlists designated as sports content. */
  playlists: SportsPlaylist[]
  /** The hand-added sports channels. */
  channels: SportsChannel[]
  /** The stream servers attached to matches. */
  matchLinks: FeaturedMatchLink[]
  /**
   * Whether a match card falls back to listing every sports channel.
   *
   * When the admin has attached no servers to a match, the card offers the
   * whole sports lineup instead of nothing — the viewer still gets to tune
   * something rather than being told the match is unavailable.
   */
  showAllChannelsOnMatchCards: boolean
}

/** The empty sports configuration — what a fresh install holds. */
export function emptySportsConfig(): SportsConfig {
  return {
    playlists: [],
    channels: [],
    matchLinks: [],
    showAllChannelsOnMatchCards: false,
  }
}
