import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, ChevronRight, Tv } from 'lucide-react'
import type { Channel } from '../../types'
import type { SportsMatch } from '../../types/sports'
import {
  channelsForMatch,
  countdownFor,
  formatKickoff,
  formatKickoffLong,
  hasKickoffPassed,
} from '../../utils/sportsFormat'
import { matchCompetition } from '../../utils/sportsFormat'
import { competitionByKey } from '../../utils/competitions'

interface UpcomingMatchesProps {
  /** The matches that have not kicked off yet. */
  matches: SportsMatch[]
  /** Every channel the viewer can watch. */
  channels: Channel[]
  /** How many fixtures to show. */
  limit?: number
  /** Called when a fixture is picked. */
  onSelect: (match: SportsMatch) => void
  /** Called when a channel that carries the fixture is picked. */
  onSelectChannel: (channel: Channel) => void
}

/**
 * The upcoming fixtures.
 *
 * The dashboard's carousel leads with whatever is on *now*, which is the
 * right lead for a viewer who wants to watch something. But a viewer who
 * opens a sports app on a Tuesday afternoon wants to know what is on this
 * weekend — so the fixtures are also listed by kickoff time, soonest first.
 *
 * Each fixture carries the channels that already carry its competition, so
 * the viewer can go from "La Liga on Saturday" straight to the channel that
 * shows it without hunting through the grid.
 */
export function UpcomingMatches({
  matches,
  channels,
  limit = 8,
  onSelect,
  onSelectChannel,
}: UpcomingMatchesProps) {
  /**
   * The fixtures, soonest first.
   *
   * The feed arrives in no particular order, so the list is sorted by
   * kickoff rather than taken as it comes. A fixture with no kickoff time
   * cannot be placed and goes last.
   *
   * A fixture whose kickoff time has passed is dropped even when the feed
   * still calls it "upcoming": the feed's status lags, and a countdown
   * reading "Started" for a match that kicked off an hour ago is a lie in
   * the one place the viewer is about to make a decision from.
   */
  const ordered = useMemo(() => {
    return [...matches]
      .filter((match) => match.status === 'UPCOMING' && !hasKickoffPassed(match))
      .sort((a, b) => {
        const aKickoff = Date.parse(a.kickoffTime)
        const bKickoff = Date.parse(b.kickoffTime)

        if (!Number.isFinite(aKickoff)) return 1
        if (!Number.isFinite(bKickoff)) return -1

        return aKickoff - bKickoff
      })
      .slice(0, limit)
  }, [matches, limit])

  if (ordered.length === 0) return null

  return (
    <section data-testid="upcoming-matches" className="mt-6">
      <header className="mb-3 flex items-center gap-2">
        <CalendarClock className="h-4 w-4 text-accent" aria-hidden="true" />
        <h2 className="font-display text-sm uppercase tracking-wider text-white">
          Upcoming fixtures
        </h2>
        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
          {ordered.length}
        </span>
      </header>

      <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {ordered.map((match) => (
          <UpcomingRow
            key={match.id}
            match={match}
            channels={channels}
            onSelect={onSelect}
            onSelectChannel={onSelectChannel}
          />
        ))}
      </ul>
    </section>
  )
}

interface UpcomingRowProps {
  match: SportsMatch
  channels: Channel[]
  onSelect: (match: SportsMatch) => void
  onSelectChannel: (channel: Channel) => void
}

/**
 * One fixture in the upcoming list.
 *
 * It is a row rather than a card: the upcoming list is a long one, and a
 * row holds the same information in a third of the height. The fixture is
 * one button, and the channels that carry it are shortcuts beside it.
 */
function UpcomingRow({ match, channels, onSelect, onSelectChannel }: UpcomingRowProps) {
  const competition = competitionByKey(matchCompetition(match))

  /**
   * The channels that carry this fixture's competition.
   *
   * Only the first three are offered: the row is a shortcut, not the whole
   * lineup, and the grid below holds the rest.
   */
  const carrying = useMemo(
    () => channelsForMatch(match, channels).slice(0, 3),
    [match, channels],
  )

  return (
    <li
      data-testid="upcoming-match"
      data-match-id={match.id}
      className="group flex items-center gap-3 rounded-xl border border-white/10 bg-ink-900/60 p-2.5 transition-colors duration-200 hover:border-accent/40"
    >
      {/* The fixture itself */}
      <button
        type="button"
        onClick={() => onSelect(match)}
        aria-label={`${match.homeTeam.name} versus ${match.awayTeam.name}, ${formatKickoffLong(match.kickoffTime)}`}
        className="min-w-0 flex-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-accent-soft">
            {competition?.abbreviation ?? match.league.abbreviation}
          </span>
          <Countdown match={match} />
        </span>

        <span className="mt-1 flex items-center gap-1.5">
          <TeamCrest team={match.homeTeam} />
          <span className="min-w-0 truncate text-xs font-medium text-white">
            {match.homeTeam.name}
          </span>
          <span className="shrink-0 text-[10px] text-slate-600">v</span>
          <span className="min-w-0 truncate text-xs font-medium text-white">
            {match.awayTeam.name}
          </span>
          <TeamCrest team={match.awayTeam} />
        </span>

        <span className="mt-1 block text-[10px] text-slate-500">
          {formatKickoff(match.kickoffTime)}
          {match.venue ? ` · ${match.venue}` : ''}
        </span>
      </button>

      {/* The channels that carry it */}
      {carrying.length > 0 && (
        <div className="flex shrink-0 flex-col items-end gap-1">
          {carrying.map((channel) => (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelectChannel(channel)}
              data-testid="upcoming-channel"
              title={`Watch ${channel.name}`}
              aria-label={`Watch ${channel.name}`}
              className="inline-flex max-w-[7.5rem] items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-1 text-[10px] text-slate-300 transition-colors duration-200 hover:border-accent/50 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Tv className="h-2.5 w-2.5 shrink-0 text-accent-soft" aria-hidden="true" />
              <span className="truncate">{channel.name}</span>
            </button>
          ))}
        </div>
      )}
    </li>
  )
}

interface CountdownProps {
  match: SportsMatch
}

/**
 * The time left before a fixture kicks off.
 *
 * The countdown owns its own tick rather than sharing one with the list.
 * A shared tick meant every fixture re-rendered — and with it the league
 * pills and the channel grid beside them — once a second, which was both
 * wasteful and enough movement to make the page feel unsteady. Only the
 * badge moves now.
 *
 * The tick is a second, but the label only changes once a minute, so the
 * badge is re-rendered only when the text it shows actually changes.
 */
function Countdown({ match }: CountdownProps) {
  // The label is the state: it changes only when the text changes, so the
  // badge re-renders about once a minute rather than once a second.
  const [label, setLabel] = useState(() => countdownFor(match).label)

  useEffect(() => {
    // The fixture may have changed underneath — a new kickoff time — so the
    // label is refreshed straight away rather than waiting for the tick.
    setLabel(countdownFor(match).label)

    const timer = window.setInterval(() => {
      const next = countdownFor(match).label
      setLabel((current) => (current === next ? current : next))
    }, 1000)

    return () => window.clearInterval(timer)
  }, [match])

  return (
    <span
      data-testid="upcoming-countdown"
      className="shrink-0 rounded-full bg-accent/10 px-1.5 py-0.5 text-[9px] font-bold tabular-nums tracking-wide text-accent-soft ring-1 ring-inset ring-accent/20"
    >
      {label}
    </span>
  )
}

interface TeamCrestProps {
  team: SportsMatch['homeTeam']
}

/**
 * A team's crest.
 *
 * A lettered placeholder is used when the feed has no badge, so the row
 * keeps its shape whether or not the picture loads.
 */
function TeamCrest({ team }: TeamCrestProps) {
  if (!team.badge) {
    return (
      <span
        aria-hidden="true"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ink-700 text-[8px] font-bold uppercase text-slate-400 ring-1 ring-inset ring-white/10"
      >
        {team.abbreviation.slice(0, 2) || '—'}
      </span>
    )
  }

  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/5 ring-1 ring-inset ring-white/10">
      <img
        src={team.badge}
        alt=""
        loading="lazy"
        decoding="async"
        className="h-full w-full object-contain p-0.5"
      />
    </span>
  )
}

/**
 * The arrow that links a fixture to its channels.
 *
 * It is decorative — the row's buttons carry the actions — so it is hidden
 * from assistive technology.
 */
export function FixtureArrow() {
  return <ChevronRight className="h-4 w-4" aria-hidden="true" />
}

export default UpcomingMatches
