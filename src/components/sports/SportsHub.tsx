import { useMemo, useState } from 'react'
import { Activity, CalendarClock, Loader2, RefreshCw, Trophy } from 'lucide-react'
import type { Channel } from '../../types'
import type { FeaturedMatchLink, SportsMatch } from '../../types/sports'
import { hasKickoffPassed, leaguesWithMatches } from '../../utils/sportsFormat'
import { useSports } from '../../hooks/useSports'
import MatchCard from './MatchCard'
import SportsChannelStrip from './SportsChannelStrip'
import MatchStreamDrawer from './MatchStreamDrawer'

interface SportsHubProps {
  /** The sports channels the admin published, as channels. */
  sportsChannels: Channel[]
  /** The servers the admin attached to each match, keyed by match id. */
  serversByMatch: Map<string, FeaturedMatchLink[]>
  /** Whether a match card falls back to listing every sports channel. */
  showAllChannelsOnMatchCards: boolean
  /** The id of the channel currently playing. */
  activeChannelId: string | null
  /** The proxy base used when the score feed is blocked directly. */
  proxyBase?: string
  /** Called when the viewer picks a sports channel. */
  onSelectChannel: (channel: Channel) => void
  /** Called when the viewer picks a match's server. */
  onSelectServer: (server: FeaturedMatchLink) => void
}

/**
 * The Sports Hub.
 *
 * It is a view inside the player rather than a separate site: the scores are
 * one tab of the app, next to the channel list, so a viewer who has the
 * Sports tab open can still tune a channel without leaving the page.
 */
export function SportsHub({
  sportsChannels,
  serversByMatch,
  showAllChannelsOnMatchCards,
  activeChannelId,
  proxyBase,
  onSelectChannel,
  onSelectServer,
}: SportsHubProps) {
  const sports = useSports(proxyBase)

  /** The league the viewer has filtered to. Empty means "all of them". */
  const [leagueFilter, setLeagueFilter] = useState('')

  /** The match whose stream selector is open. */
  const [openMatch, setOpenMatch] = useState<SportsMatch | null>(null)

  /**
   * The leagues offered as filter pills.
   *
   * Only the leagues with matches are offered — a pill that leads to an
   * empty grid is a dead end.
   */
  const leagues = useMemo(() => leaguesWithMatches(sports.matches), [sports.matches])

  /**
   * The matches after the league filter.
   *
   * The filter is applied to the flat list rather than to each group, and
   * the grouping happens afterwards, so a filter never empties a section
   * that still has matches.
   */
  const filtered = useMemo(() => {
    if (!leagueFilter) return sports.matches
    return sports.matches.filter((match) => match.league.slug === leagueFilter)
  }, [sports.matches, leagueFilter])

  /**
   * The filtered matches, split into the three groups the hub shows.
   *
   * A match whose kickoff time has passed but whose feed status still says
   * "upcoming" is moved to the completed group rather than dropped: the
   * viewer still needs to know that the fixture exists, and the clock is a
   * better judge of whether it has started than a status that lags.
   */
  const grouped = useMemo(() => {
    const live: SportsMatch[] = []
    const upcoming: SportsMatch[] = []
    const completed: SportsMatch[] = []

    for (const match of filtered) {
      if (match.status === 'LIVE') live.push(match)
      else if (match.status === 'UPCOMING' && !hasKickoffPassed(match)) upcoming.push(match)
      else completed.push(match)
    }

    return { live, upcoming, completed }
  }, [filtered])

  /** The servers attached to the match whose drawer is open. */
  const openServers = useMemo(
    () => (openMatch ? serversByMatch.get(openMatch.id) ?? [] : []),
    [openMatch, serversByMatch],
  )

  return (
    <div data-testid="sports-hub" className="mx-auto w-full max-w-6xl">
      {/* The channel strip — one-click tuning to the sports channels */}
      <SportsChannelStrip
        channels={sportsChannels}
        activeChannelId={activeChannelId}
        onSelect={onSelectChannel}
      />

      {/* Heading */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-5 w-5 text-accent" />
          <h1 className="font-display text-xl tracking-wide text-white">Sports Hub</h1>
          {sports.live.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-rose-400 ring-1 ring-inset ring-rose-500/30">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500" />
              {sports.live.length} live
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {sports.lastUpdatedAt && (
            <span className="hidden text-[11px] text-slate-600 sm:inline">
              Updated{' '}
              {new Date(sports.lastUpdatedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
          {/*
            The timestamp is hidden on a small screen, so without this the
            viewer has no way of telling that the scores on screen are from
            ten minutes ago. The badge says it in words.
          */}
          {sports.isStale && (
            <span
              data-testid="sports-stale-badge"
              className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300"
            >
              Scores may be out of date
            </span>
          )}
          <button
            type="button"
            onClick={sports.refresh}
            disabled={sports.isRefreshing}
            data-testid="sports-refresh"
            aria-label="Refresh the scores"
            title="Refresh the scores"
            className="icon-btn"
          >
            <RefreshCw className={`h-4 w-4 ${sports.isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Filter pills */}
      {leagues.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-1.5" data-testid="sports-league-filters">
          <button
            type="button"
            onClick={() => setLeagueFilter('')}
            aria-pressed={leagueFilter === ''}
            className={`pill ${leagueFilter === '' ? 'pill-active' : ''}`}
          >
            All
            <span className="ml-1.5 text-[10px] opacity-60">{sports.matches.length}</span>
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

      {/* The feed's complaint */}
      {sports.error && (
        <p
          role="status"
          data-testid="sports-feed-error"
          className="mb-4 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200"
        >
          <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Some leagues did not load — {sports.error}</span>
        </p>
      )}

      {/* The first load */}
      {sports.isLoading && sports.matches.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-20 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin text-accent" />
          <p className="text-sm">Loading scores…</p>
        </div>
      ) : sports.matches.length === 0 ? (
        /*
          "Nothing on" and "the feed did not answer" are different things,
          and the viewer needs to be able to tell them apart: one means
          there is nothing to watch, the other means the app cannot tell
          them whether there is anything to watch.
        */
        sports.error ? (
          <div className="flex flex-col items-center gap-3 py-20 text-center">
            <Activity className="h-8 w-8 text-amber-500/70" />
            <p className="text-sm text-slate-300">The scores feed did not answer.</p>
            <p className="max-w-sm text-xs text-slate-500">
              The schedule could not be loaded, so the app cannot tell you what is on.
            </p>
            <button
              type="button"
              onClick={sports.refresh}
              disabled={sports.isRefreshing}
              className="mt-1 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors duration-200 hover:bg-accent-hover active:scale-95"
            >
              <RefreshCw className={`h-4 w-4 ${sports.isRefreshing ? 'animate-spin' : ''}`} />
              Try again
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-20 text-center">
            <Trophy className="h-8 w-8 text-slate-700" />
            <p className="text-sm text-slate-500">
              No matches are scheduled right now. The scores refresh every minute.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-7">
          <MatchGroup
            title="Live Now"
            icon={<span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />}
            matches={grouped.live}
            serversByMatch={serversByMatch}
            onSelect={setOpenMatch}
            alwaysShow
            emptyLabel="Nothing is on right now."
          />

          <MatchGroup
            title="Upcoming"
            icon={<CalendarClock className="h-3.5 w-3.5" />}
            matches={grouped.upcoming}
            serversByMatch={serversByMatch}
            onSelect={setOpenMatch}
            emptyLabel="No upcoming fixtures."
          />

          <MatchGroup
            title="Completed"
            icon={<Activity className="h-3.5 w-3.5" />}
            matches={grouped.completed}
            serversByMatch={serversByMatch}
            onSelect={setOpenMatch}
            emptyLabel="No finished matches."
          />
        </div>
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

interface MatchGroupProps {
  title: string
  icon: React.ReactNode
  matches: SportsMatch[]
  serversByMatch: Map<string, FeaturedMatchLink[]>
  onSelect: (match: SportsMatch) => void
  /**
   * Whether the section is rendered when it has no matches.
   *
   * The default is to hide it: a heading with "nothing here" under it takes
   * up more room than it earns. The one exception is the section that
   * carries the hub's promise — the live matches — which says so plainly
   * when nothing is on, so the viewer is not left wondering whether the
   * feed is broken.
   */
  alwaysShow?: boolean
  emptyLabel?: string
}

/**
 * One section of the match grid.
 */
function MatchGroup({
  title,
  icon,
  matches,
  serversByMatch,
  onSelect,
  alwaysShow = false,
  emptyLabel,
}: MatchGroupProps) {
  if (matches.length === 0 && !alwaysShow) return null

  return (
    <section data-testid={`sports-group-${title.toLowerCase().replace(/\s+/g, '-')}`}>
      <header className="mb-3 flex items-center gap-2">
        {icon}
        <h2 className="font-display text-base tracking-wide text-white">{title}</h2>
        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
          {matches.length}
        </span>
      </header>

      {matches.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm text-slate-500">
          {emptyLabel}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {matches.map((match) => (
            <MatchCard
              key={match.id}
              match={match}
              serverCount={serversByMatch.get(match.id)?.length ?? 0}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </section>
  )
}

export default SportsHub
