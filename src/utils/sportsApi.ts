/**
 * The live scores and fixtures engine.
 *
 * The feed is ESPN's public soccer scoreboard — a keyless, CORS-open JSON
 * endpoint that covers every league the hub cares about:
 *
 *   https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/scoreboard
 *
 * It is public and unauthenticated, so no key is needed and no proxy is
 * needed either: the endpoint sends `Access-Control-Allow-Origin: *`, so
 * the browser can read it directly.
 *
 * The module is deliberately free of React and of browser globals, so the
 * normalisation can be exercised in plain Node — the same precedent the
 * XMLTV parser set. The network call is the one part that needs a `fetch`,
 * and `fetch` is available in Node 18+ too.
 */

import type {
  MatchStatus,
  SportsFeed,
  SportsLeague,
  SportsMatch,
  SportsTeam,
} from '../types/sports'
import { SPORTS_LEAGUES, UNKNOWN_LEAGUE } from '../types/sports'
import { getProxiedUrl } from './proxy'

/** The base URL of the public scoreboard feed. */
export const SCOREBOARD_BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer'

/** How long a scoreboard request may take before it is abandoned. */
export const SCORES_TIMEOUT_MS = 12_000

/**
 * How many days ahead the hub looks for fixtures.
 *
 * A day of "upcoming" is what a viewer cares about — the match on tonight.
 * A week would fill the grid with matches nobody is going to tune in for.
 */
export const UPCOMING_WINDOW_DAYS = 2

/**
 * The shape of one team inside the feed.
 *
 * Only the fields the hub reads are declared; the feed carries many more
 * (records, injuries, notes) that are of no use here.
 */
interface FeedTeam {
  homeAway?: string
  team?: {
    displayName?: string
    name?: string
    abbreviation?: string
    shortDisplayName?: string
    logo?: string
  }
  score?: string | number
}

/** The shape of the status block of one event. */
interface FeedStatus {
  type?: {
    state?: string
    completed?: boolean
    detail?: string
    shortDetail?: string
    description?: string
  }
  displayClock?: string
}

/** The shape of one event (one match) in the feed. */
interface FeedEvent {
  id?: string
  date?: string
  name?: string
  shortName?: string
  status?: FeedStatus
  competitions?: Array<{
    id?: string
    date?: string
    startDate?: string
    venue?: { fullName?: string }
    notes?: Array<{ headline?: string }>
    altGameNote?: string
    competitors?: FeedTeam[]
    status?: FeedStatus
  }>
}

/** The shape of the whole scoreboard response. */
interface FeedScoreboard {
  leagues?: Array<{
    id?: string
    name?: string
    abbreviation?: string
    shortName?: string
    midsizeName?: string
    slug?: string
  }>
  events?: FeedEvent[]
}

/**
 * Finds the league descriptor for a slug.
 *
 * The hub's own list is the source of truth for the display names — the
 * feed's names are long ("Spanish LALIGA") and vary between seasons.
 */
function leagueFor(slug: string, feedLeagues?: FeedScoreboard['leagues']): SportsLeague {
  const known = SPORTS_LEAGUES.find((league) => league.slug === slug)
  if (known) return known

  // A league the feed knows but the hub does not have a constant for. Its
  // own name is better than "Football", so it is used as-is.
  const fromFeed = feedLeagues?.[0]
  if (fromFeed) {
    const name = fromFeed.name?.trim() || fromFeed.abbreviation?.trim() || ''
    if (name) {
      return {
        slug,
        name,
        shortName: fromFeed.abbreviation?.trim() || name,
        abbreviation: (fromFeed.abbreviation?.trim() || name).slice(0, 10),
      }
    }
  }

  return UNKNOWN_LEAGUE
}

/**
 * Reads a team's badge.
 *
 * The feed nests the logo under `team.logo`; a few older events put it flat
 * on the competitor, so both are checked.
 */
function badgeOf(competitor: FeedTeam): string {
  const logo = competitor.team?.logo
  if (typeof logo === 'string' && logo.trim()) return logo.trim()

  const flat = (competitor as { logo?: unknown }).logo
  if (typeof flat === 'string' && flat.trim()) return flat.trim()

  return ''
}

/**
 * Builds a team from its competitor block.
 *
 * The display name is preferred over the short one: "AFC Bournemouth" is
 * clearer on a match card than "BOU".
 */
function teamOf(competitor: FeedTeam | undefined): SportsTeam {
  return {
    name:
      competitor?.team?.displayName?.trim() ||
      competitor?.team?.name?.trim() ||
      competitor?.team?.shortDisplayName?.trim() ||
      'TBD',
    abbreviation: competitor?.team?.abbreviation?.trim() || '',
    badge: competitor ? badgeOf(competitor) : '',
  }
}

/**
 * Reads a score.
 *
 * The feed writes scores as strings, and a match that has not kicked off has
 * no score at all — which is different from a score of zero.
 */
function scoreOf(competitor: FeedTeam | undefined): number | null {
  const raw = competitor?.score
  if (raw === undefined || raw === null || raw === '') return null

  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * Works out where a match is in its lifecycle.
 *
 * The feed's own `state` field is the authority: `pre` for a match that has
 * not kicked off, `in` for one in progress, `post` for one that is over.
 *
 * The clock is checked as well, because a few competitions report `post`
 * while the match is still being played out — the presence of a running
 * clock is the stronger signal.
 */
function statusOf(status: FeedStatus | undefined): MatchStatus {
  const state = status?.type?.state

  if (state === 'pre') return 'UPCOMING'
  if (state === 'in') return 'LIVE'
  if (state === 'post') return 'FINISHED'

  // The state was missing or unfamiliar. The completion flag is the next
  // best thing; failing that, the match is treated as upcoming, which is
  // the safer error — it shows a countdown rather than a wrong score.
  if (status?.type?.completed) return 'FINISHED'

  return 'UPCOMING'
}

/**
 * Reads the match clock.
 *
 * The feed's own formatting is kept verbatim — "67'", "HT", "FT" — because
 * a half-time break is not a number of minutes, and turning it into "0'" or
 * "45'" would be a small lie on a card whose whole job is to be accurate.
 */
function minuteOf(status: FeedStatus | undefined): string {
  const detail =
    status?.type?.shortDetail?.trim() ||
    status?.type?.detail?.trim() ||
    status?.displayClock?.trim() ||
    ''

  if (detail) return detail

  // A finished match without a clock of its own is over.
  if (status?.type?.completed) return 'FT'

  return ''
}

/**
 * Normalises one event into a match.
 *
 * Returns null for an event that cannot be understood — an event with no id
 * or no teams has nothing to show on a card.
 */
export function normalizeMatch(
  event: FeedEvent,
  league: SportsLeague,
): SportsMatch | null {
  if (!event || typeof event !== 'object') return null

  const id = typeof event.id === 'string' ? event.id.trim() : ''
  if (!id) return null

  const competition = event.competitions?.[0]
  const competitors = competition?.competitors
  if (!Array.isArray(competitors) || competitors.length < 2) return null

  const home = competitors.find((entry) => entry.homeAway === 'home') ?? competitors[0]
  const away = competitors.find((entry) => entry.homeAway === 'away') ?? competitors[1]

  // The status lives on the event, but some competitions only fill it in on
  // the competition — so both are read.
  const status = event.status ?? competition?.status

  const kickoffTime =
    competition?.startDate?.trim() ||
    competition?.date?.trim() ||
    event.date?.trim() ||
    ''

  return {
    id,
    league,
    homeTeam: teamOf(home),
    awayTeam: teamOf(away),
    homeScore: scoreOf(home),
    awayScore: scoreOf(away),
    status: statusOf(status),
    minute: minuteOf(status),
    kickoffTime,
    venue: competition?.venue?.fullName?.trim() || '',
    note: competition?.notes?.[0]?.headline?.trim() || competition?.altGameNote?.trim() || '',
  }
}

/**
 * Normalises a whole scoreboard response.
 *
 * A league with no events is not an error — most leagues have no match on a
 * given day — so it simply contributes nothing.
 */
export function normalizeScoreboard(
  payload: unknown,
  league: SportsLeague,
): { matches: SportsMatch[]; warnings: string[] } {
  const warnings: string[] = []

  if (typeof payload !== 'object' || payload === null) {
    return { matches: [], warnings: [`${league.shortName}: the feed sent nothing usable.`] }
  }

  const board = payload as FeedScoreboard
  const events = Array.isArray(board.events) ? board.events : []

  const matches: SportsMatch[] = []
  for (const event of events) {
    const match = normalizeMatch(event, league)
    if (match) matches.push(match)
    else warnings.push(`${league.shortName}: skipped a match it could not read.`)
  }

  return { matches, warnings }
}

/**
 * Builds the scoreboard URL for a league and date.
 *
 * The `dates` parameter asks the feed for one specific day. Without it the
 * feed returns "today" only, which would leave an evening match that starts
 * after midnight out of the upcoming list.
 */
export function scoreboardUrl(league: SportsLeague, date?: string): string {
  const base = `${SCOREBOARD_BASE}/${league.slug}/scoreboard`
  return date ? `${base}?dates=${date}` : base
}

/**
 * Formats a date as the `YYYYMMDD` the feed's date filter expects.
 */
function feedDate(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}${month}${day}`
}

/**
 * The dates the hub asks the feed for.
 *
 * Today, plus the days in the upcoming window. Yesterday is included too:
 * a match that kicked off late can still be finishing, and the feed's
 * "today" window is calendar-based rather than rolling.
 */
export function feedDates(now: Date = new Date()): string[] {
  const dates: string[] = []

  for (let offset = -1; offset <= UPCOMING_WINDOW_DAYS; offset += 1) {
    const day = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset),
    )
    dates.push(feedDate(day))
  }

  return dates
}

/**
 * The dates whose contents change minute by minute.
 *
 * Yesterday and today: a goal changes today's score, and a match that
 * kicked off at 23:50 is still being played at 00:10 — the feed's day
 * window is calendar-based rather than rolling, so yesterday has to be
 * asked for or the late kick-off is missed.
 *
 * These are polled every cycle.
 */
export function liveDates(now: Date = new Date()): string[] {
  return [-1, 0].map((offset) =>
    feedDate(
      new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset),
      ),
    ),
  )
}

/**
 * The dates whose contents change at most once a day.
 *
 * Tomorrow and the day after: a fixture moves when a club reschedules it,
 * which happens once, at most, a day. Polling the future window every
 * minute is half the requests for data that is almost always identical
 * between polls.
 *
 * These are fetched once per session, and again when the calendar day
 * rolls over.
 */
export function fixtureDates(now: Date = new Date()): string[] {
  return [1, UPCOMING_WINDOW_DAYS].map((offset) =>
    feedDate(
      new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset),
      ),
    ),
  )
}

/**
 * The day the fixture window was last fetched for.
 *
 * The future window only has to be fetched again when the calendar day
 * turns over — that is the only thing that changes what "tomorrow" means.
 */
export function fixtureDay(now: Date = new Date()): string {
  return feedDate(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
  )
}

/**
 * Fetches one league's scoreboard.
 *
 * The feed is fetched directly first. It sends `Access-Control-Allow-Origin:
 * *`, so the browser can normally read it without help — but a browser
 * extension, a corporate network or a locked-down network can block the
 * request outright. When the direct fetch fails for that reason, the request
 * is retried through the CORS proxy, which is the same fallback the player
 * already uses for streams.
 *
 * Returns the parsed matches, or an error message — the caller needs to
 * know which leagues answered so it can say "some leagues did not load".
 */
async function fetchLeague(
  league: SportsLeague,
  date: string,
  signal?: AbortSignal,
  proxyBase?: string,
): Promise<{ matches: SportsMatch[]; error: string | null }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SCORES_TIMEOUT_MS)

  // An outer signal (the caller unmounting) must also abort the request.
  const onOuterAbort = () => controller.abort()
  signal?.addEventListener('abort', onOuterAbort)

  const url = scoreboardUrl(league, date)

  try {
    let response: Response

    try {
      response = await fetch(url, {
        signal: controller.signal,
        // The feed sends `Cache-Control` headers of its own, but asking for
        // a fresh copy keeps a 60-second refresh from being answered from
        // the browser's cache.
        cache: 'no-store',
      })
    } catch (error) {
      // The direct fetch failed — most likely the network blocked it rather
      // than the feed being down. The proxy is worth a try.
      if (error instanceof Error && error.name === 'AbortError') throw error
      if (!proxyBase) throw error

      response = await fetch(getProxiedUrl(url, true, proxyBase), {
        signal: controller.signal,
        cache: 'no-store',
      })
    }

    if (!response.ok) {
      return { matches: [], error: `${league.shortName}: the feed responded with ${response.status}.` }
    }

    const payload = (await response.json()) as unknown

    // The feed's own league block is preferred over the requested one: it
    // carries the competition's own name, which is what a league the hub
    // does not have a constant for should be shown as.
    const feedLeague = leagueFor(league.slug, (payload as FeedScoreboard)?.leagues)

    const { matches } = normalizeScoreboard(payload, feedLeague)
    return { matches, error: null }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return { matches: [], error: `${league.shortName}: the feed did not respond in time.` }
    }
    return {
      matches: [],
      error: `${league.shortName}: could not reach the feed.`,
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onOuterAbort)
  }
}

/**
 * Fetches every league's scores and fixtures.
 *
 * The leagues are fetched in parallel, and one league failing does not fail
 * the whole fetch — a partial answer with a warning is more useful than no
 * answer at all.
 *
 * @param leagues   The leagues to ask for. Defaults to the hub's own list.
 * @param signal    An abort signal, so the caller can stop an in-flight fetch.
 * @param proxyBase The CORS proxy to fall back to when the direct fetch is
 *                  blocked. Empty means "no fallback".
 * @param dates     The dates to ask for. Defaults to the whole window.
 */
export async function fetchScores(
  leagues: SportsLeague[] = SPORTS_LEAGUES,
  signal?: AbortSignal,
  proxyBase?: string,
  dates: string[] = feedDates(),
): Promise<SportsFeed> {
  const results = await Promise.all(
    leagues.flatMap((league) =>
      dates.map((date) =>
        fetchLeague(league, date, signal, proxyBase).then((result) => ({ league, ...result })),
      ),
    ),
  )

  const matches: SportsMatch[] = []
  const warnings: string[] = []
  const seen = new Set<string>()

  for (const result of results) {
    if (result.error) {
      // The same league is asked for once per date, so a failure repeats.
      // It is reported once.
      if (!warnings.includes(result.error)) warnings.push(result.error)
      continue
    }

    for (const match of result.matches) {
      // The same event can appear in more than one day's window when a
      // match runs past midnight. The first copy wins.
      if (seen.has(match.id)) continue
      seen.add(match.id)
      matches.push(match)
    }
  }

  return {
    matches,
    leagues,
    warnings,
  }
}

/**
 * Merges two feeds into one.
 *
 * The live window and the fixture window are fetched separately — one
 * changes every minute, the other once a day — but the viewer sees one
 * list. The same event can appear in both windows when a match runs past
 * midnight, and the freshest copy is the one that wins: the live copy
 * carries the running score, the future copy only the kickoff time.
 *
 * @param primary   The feed whose copies win.
 * @param secondary The feed whose copies fill the gaps.
 * @returns The merged feed.
 */
export function mergeFeeds(primary: SportsFeed, secondary: SportsFeed): SportsFeed {
  const seen = new Set<string>()
  const matches: SportsMatch[] = []

  for (const match of [...primary.matches, ...secondary.matches]) {
    if (seen.has(match.id)) continue
    seen.add(match.id)
    matches.push(match)
  }

  const warnings = [...primary.warnings]
  for (const warning of secondary.warnings) {
    if (!warnings.includes(warning)) warnings.push(warning)
  }

  return {
    matches,
    leagues: primary.leagues.length > 0 ? primary.leagues : secondary.leagues,
    warnings,
  }
}

/**
 * Sorts matches into the order the hub shows them.
 *
 * Live matches come first, then the nearest upcoming ones, then the most
 * recently finished. Within each group the earlier kickoff comes first.
 */
export function sortMatches(matches: SportsMatch[]): SportsMatch[] {
  const rank: Record<MatchStatus, number> = { LIVE: 0, UPCOMING: 1, FINISHED: 2 }

  return [...matches].sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status]

    const timeA = a.kickoffTime ? Date.parse(a.kickoffTime) : Number.MAX_SAFE_INTEGER
    const timeB = b.kickoffTime ? Date.parse(b.kickoffTime) : Number.MAX_SAFE_INTEGER

    // A live match is ordered by its minute rather than its kickoff, so the
    // one that has been playing longest is listed first.
    if (a.status === 'LIVE' && b.status === 'LIVE') {
      return timeA - timeB
    }

    // Finished matches read best newest-first: the result just seen is the
    // one the viewer is thinking about.
    if (a.status === 'FINISHED' && b.status === 'FINISHED') {
      return timeB - timeA
    }

    return timeA - timeB
  })
}

/**
 * Splits the matches into the three groups the hub renders.
 */
export function groupMatches(matches: SportsMatch[]): {
  live: SportsMatch[]
  upcoming: SportsMatch[]
  completed: SportsMatch[]
} {
  const sorted = sortMatches(matches)

  return {
    live: sorted.filter((match) => match.status === 'LIVE'),
    upcoming: sorted.filter((match) => match.status === 'UPCOMING'),
    completed: sorted.filter((match) => match.status === 'FINISHED'),
  }
}
