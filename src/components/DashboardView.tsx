import { useMemo, useState } from 'react'
import { ArrowUpDown, Loader2, RefreshCw } from 'lucide-react'
import type { Channel, ChannelStatus } from '../types'
import type { FeaturedMatchLink, SportsMatch } from '../types/sports'
import { useSports } from '../hooks/useSports'
import LiveMatchCarousel from './sports/LiveMatchCarousel'
import UpcomingMatches from './sports/UpcomingMatches'
import CategoryPills from './CategoryPills'
import ChannelCardGrid from './ChannelCardGrid'
import MatchStreamDrawer from './sports/MatchStreamDrawer'
import {
  CHANNEL_SORT_LABELS,
  categoryCounts,
  categoryPills,
  channelIsInCategory,
  sortChannels,
} from '../utils/channelSort'
import { competitionForEspnSlug } from '../utils/competitions'
import { channelCarries } from '../utils/sportsFormat'
import { hasKickoffPassed, leaguesWithMatches } from '../utils/sportsFormat'
import type { ChannelSort } from '../utils/channelSort'

interface DashboardViewProps {
  /** Every channel the viewer can watch. */
  channels: Channel[]
  /** The id of the channel currently playing. */
  activeChannelId: string | null
  /** The channels the viewer has favourited. */
  favorites: Set<string>
  /** The stream status per channel id. */
  statuses: Record<string, ChannelStatus>
  /** The servers the admin attached to each match. */
  serversByMatch: Map<string, FeaturedMatchLink[]>
  /** Whether a match card falls back to listing every sports channel. */
  showAllChannelsOnMatchCards: boolean
  /** The proxy base used when the score feed is blocked directly. */
  proxyBase?: string
  /** Called when the viewer picks a channel. */
  onSelectChannel: (channel: Channel) => void
  /** Called when the favourite star is pressed. */
  onToggleFavorite: (channel: Channel) => void
  /** Called when the viewer picks a match's server. */
  onSelectServer: (server: FeaturedMatchLink) => void
}

/**
 * The sports-first dashboard.
 *
 * This is what a visitor sees when they open the app: the matches that are on
 * right now across the top, the categories under them, and the channels in a
 * dense grid below. The player sits above all of it, so picking anything
 * plays without leaving the page.
 *
 * The scores come from a public feed and are never stored — they are fetched,
 * shown, and thrown away. The channels come from the playlists.
 */
export function DashboardView({
  channels,
  activeChannelId,
  favorites,
  statuses,
  serversByMatch,
  showAllChannelsOnMatchCards,
  proxyBase,
  onSelectChannel,
  onToggleFavorite,
  onSelectServer,
}: DashboardViewProps) {
  const sports = useSports(proxyBase)

  /** The league the viewer has filtered to. Empty means "all of them". */
  const [leagueFilter, setLeagueFilter] = useState('')
  /** The category the viewer has filtered to. Empty means "all of them". */
  const [category, setCategory] = useState('')
  /** Whether the grid shows only the favourites. */
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  /** How the channels are ordered. */
  const [sort, setSort] = useState<ChannelSort>('featured')
  /** The match whose stream selector is open. */
  const [openMatch, setOpenMatch] = useState<SportsMatch | null>(null)

  /**
   * The matches in the strip.
   *
   * The live ones come first, then the ones about to kick off, then the
   * finished ones — a strip that leads with the finished matches would open
   * on games that are already over.
   *
   * A fixture whose kickoff time has passed is treated as finished even
   * when the feed still calls it upcoming, for the same reason the Sports
   * Hub does it: the clock is a better judge than a status that lags.
   *
   * The three groups are mutually exclusive. A live match's kickoff is
   * always in the past, so a clock-based test alone would file every live
   * match under "finished" as well — and the strip would show each of them
   * twice.
   */
  const featuredMatches = useMemo(() => {
    const live: SportsMatch[] = []
    const upcoming: SportsMatch[] = []
    const finished: SportsMatch[] = []

    for (const match of sports.matches) {
      if (match.status === 'LIVE') live.push(match)
      else if (match.status === 'UPCOMING' && !hasKickoffPassed(match)) upcoming.push(match)
      else finished.push(match)
    }

    return [...live, ...upcoming, ...finished]
  }, [sports.matches])

  /** The channels the grid shows, before the category and favourites filters. */
  const sortedChannels = useMemo(
    () => sortChannels(channels, sort),
    [channels, sort],
  )

  /**
   * The leagues offered as filter pills.
   *
   * Only the leagues with matches are offered — a pill that leads to an
   * empty grid is a dead end.
   */
  const leagues = useMemo(() => leaguesWithMatches(sports.matches), [sports.matches])

  /** The categories offered as pills, with their counts. */
  const { categories, counts } = useMemo(
    () => ({ categories: categoryPills(channels), counts: categoryCounts(channels) }),
    [channels],
  )

  /** The channels the grid shows, after every filter. */
  const visibleChannels = useMemo(() => {
    let result = sortedChannels

    if (leagueFilter) {
      // The league pills narrow the grid to the channels that carry that
      // competition. The comparison is on the canonical competition key, so
      // a channel the admin tagged "Premier League" and a match the feed
      // calls "English Premier League" are the same competition.
      //
      // A channel that carries the competition *alongside* another one is
      // kept too, because it shows the league as well — the same rule the
      // fixture shortcuts use, so a viewer who taps a Premier League
      // fixture and then the Premier League pill lands on the same
      // channels either way.
      const competition = competitionForEspnSlug(leagueFilter)
      result = result.filter((channel) => channelCarries(channel, competition))
    }

    if (category) {
      // A provider's group may name several categories at once, so the
      // category is matched against the split groups rather than the whole
      // string.
      result = result.filter((channel) => channelIsInCategory(channel, category))
    }

    if (favoritesOnly) {
      result = result.filter((channel) => favorites.has(channel.id))
    }

    return result
  }, [sortedChannels, leagueFilter, category, favoritesOnly, favorites])

  /** The servers attached to the match whose drawer is open. */
  const openServers = useMemo(
    () => (openMatch ? serversByMatch.get(openMatch.id) ?? [] : []),
    [openMatch, serversByMatch],
  )

  /** The sports channels, for the match card fallback. */
  const sportsChannels = useMemo(
    () => channels.filter((channel) => channel.group === 'Sports'),
    [channels],
  )

  return (
    <div data-testid="dashboard-view" className="mx-auto w-full max-w-7xl">
      {/*
        The scores' own controls. The Sports Hub has a refresh button and a
        timestamp; the dashboard shows the same scores, so it needs the same
        controls — otherwise a viewer who only ever visits the dashboard has
        no way of telling how old the numbers are, and no way of asking for
        newer ones.
      */}
      {(sports.matches.length > 0 || sports.lastUpdatedAt) && (
        <div className="mb-3 flex items-center justify-end gap-3">
          {sports.lastUpdatedAt && (
            <span className="hidden text-[11px] text-slate-600 sm:inline">
              Updated{' '}
              {new Date(sports.lastUpdatedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
          {sports.isStale && (
            <span
              data-testid="dashboard-stale-badge"
              className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300"
            >
              Scores may be out of date
            </span>
          )}
          <button
            type="button"
            onClick={sports.refresh}
            disabled={sports.isRefreshing}
            data-testid="dashboard-refresh"
            aria-label="Refresh the scores"
            title="Refresh the scores"
            className="icon-btn"
          >
            <RefreshCw className={`h-4 w-4 ${sports.isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      )}

      {/* The featured matches */}
      <LiveMatchCarousel
        matches={featuredMatches.slice(0, 12)}
        onSelect={setOpenMatch}
        loading={sports.isLoading && sports.matches.length === 0}
      />

      {/* The fixtures that have not kicked off yet, soonest first. */}
      <UpcomingMatches
        matches={sports.matches}
        channels={channels}
        onSelect={setOpenMatch}
        onSelectChannel={onSelectChannel}
      />

      {/* The league filter, when the feed has matches. */}
      {leagues.length > 0 && (
        <div
          className="mt-5 flex flex-wrap items-center gap-1.5"
          data-testid="dashboard-league-filters"
        >
          <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            League
          </span>
          <button
            type="button"
            onClick={() => setLeagueFilter('')}
            aria-pressed={leagueFilter === ''}
            className={`pill ${leagueFilter === '' ? 'pill-active' : ''}`}
          >
            All
          </button>
          {leagues.map((league) => (
            <button
              key={league.slug}
              type="button"
              onClick={() => setLeagueFilter(league.slug)}
              aria-pressed={leagueFilter === league.slug}
              className={`pill ${leagueFilter === league.slug ? 'pill-active' : ''}`}
            >
              {league.shortName}
              <span className="ml-1.5 text-[10px] opacity-60">{league.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* The category strip */}
      <div className="mt-5">
        <CategoryPills
          categories={categories}
          active={category}
          counts={counts}
          showFavoritesOnly={favoritesOnly}
          favoriteCount={favorites.size}
          onSelect={setCategory}
          onToggleFavorites={() => setFavoritesOnly((value) => !value)}
          onClear={() => {
            setCategory('')
            setFavoritesOnly(false)
          }}
        />
      </div>

      {/* The sort control and the count */}
      <div className="mb-3 mt-4 flex items-center justify-between gap-3">
        <h2 className="font-display text-sm uppercase tracking-wider text-white">
          Channels
          <span className="ml-2 text-xs font-normal text-slate-500">
            {visibleChannels.length === channels.length
              ? `${channels.length}`
              : `${visibleChannels.length} of ${channels.length}`}
          </span>
        </h2>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
          <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Sort</span>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as ChannelSort)}
            data-testid="channel-sort"
            aria-label="Sort the channels"
            className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-200 focus:border-accent/60 focus:outline-none"
          >
            {(Object.keys(CHANNEL_SORT_LABELS) as ChannelSort[]).map((option) => (
              <option key={option} value={option}>
                {CHANNEL_SORT_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* The channel grid */}
      {sports.isLoading && channels.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-20 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin text-accent" />
          <p className="text-sm">Loading the sports catalogue…</p>
        </div>
      ) : (
        <ChannelCardGrid
          channels={visibleChannels}
          activeChannelId={activeChannelId}
          favorites={favorites}
          statuses={statuses}
          onSelect={onSelectChannel}
          onToggleFavorite={onToggleFavorite}
        />
      )}

      {/* The stream selector */}
      <MatchStreamDrawer
        match={openMatch}
        servers={openServers}
        fallbackChannels={sportsChannels}
        showAllChannels={showAllChannelsOnMatchCards || openServers.length === 0}
        activeChannelId={activeChannelId}
        onSelectServer={(server) => {
          onSelectServer(server)
          setOpenMatch(null)
        }}
        onSelectChannel={(channel) => {
          onSelectChannel(channel)
          setOpenMatch(null)
        }}
        onClose={() => setOpenMatch(null)}
      />
    </div>
  )
}

export default DashboardView
