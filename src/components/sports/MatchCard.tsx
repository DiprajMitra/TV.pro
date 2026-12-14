import { useEffect, useState } from 'react'
import { CalendarClock, MapPin, Play, Radio, Tv } from 'lucide-react'
import type { SportsMatch } from '../../types/sports'
import {
  countdownFor,
  effectiveStatus,
  formatKickoff,
  formatKickoffLong,
  formatScore,
} from '../../utils/sportsFormat'

interface MatchCardProps {
  match: SportsMatch
  /** How many stream servers are attached to this match. */
  serverCount: number
  /** Called when the card is clicked. */
  onSelect: (match: SportsMatch) => void
}

/**
 * A single match card.
 *
 * The card is the Sportzfy/Cricfy shape: two teams and their crests, the
 * score in the middle, and the state of the match underneath — a live badge
 * with the minute, a countdown, or the final score.
 *
 * The countdown ticks on its own rather than being driven by the parent's
 * clock, so a card that is off screen does not re-render the whole hub every
 * second.
 */
export function MatchCard({ match, serverCount, onSelect }: MatchCardProps) {
  // A tick that forces a re-render once a second, so the countdown moves.
  const [, setTick] = useState(0)

  /*
    The status the card shows, judged by the clock as well as by the feed.
    A fixture whose kickoff has passed is shown as finished even when the
    feed still calls it upcoming — the feed's status lags, and a countdown
    reading "Started" for a match that started an hour ago is a lie in the
    one place the viewer is about to make a decision from.
  */
  const status = effectiveStatus(match)

  useEffect(() => {
    // Only an upcoming match has a countdown worth ticking for.
    if (status !== 'UPCOMING') return

    const timer = window.setInterval(() => setTick((tick) => tick + 1), 1000)
    return () => window.clearInterval(timer)
  }, [status])

  const countdown = countdownFor(match)
  const score = formatScore(match)
  const isLive = status === 'LIVE'
  const isFinished = status === 'FINISHED'

  return (
    <button
      type="button"
      onClick={() => onSelect(match)}
      data-testid="match-card"
      data-match-id={match.id}
      data-match-status={status}
      aria-label={`${match.homeTeam.name} versus ${match.awayTeam.name}${
        isLive ? ', live now' : ''
      }`}
      className="group flex w-full flex-col rounded-2xl border border-white/10 bg-ink-900/60 p-3.5 text-left transition-all duration-200 hover:border-accent/40 hover:bg-ink-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      {/* League + state */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          {match.league.shortName}
        </span>

        {isLive ? (
          <span
            data-testid="match-live-badge"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-400 ring-1 ring-inset ring-rose-500/30"
          >
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-75" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-rose-500" />
            </span>
            Live
            {match.minute && <span className="font-mono text-rose-300">{match.minute}</span>}
          </span>
        ) : isFinished ? (
          <span className="shrink-0 rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Full time
          </span>
        ) : (
          <span
            data-testid="match-countdown"
            className="shrink-0 rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-soft ring-1 ring-inset ring-accent/20"
          >
            {countdown.label}
          </span>
        )}
      </div>

      {/* Teams */}
      <div className="flex items-center gap-2">
        <TeamBadge team={match.homeTeam} />
        <TeamName name={match.homeTeam.name} />

        <div className="flex shrink-0 flex-col items-center px-1">
          {score ? (
            <span
              data-testid="match-score"
              className={`font-display text-lg leading-none tracking-wide ${
                isLive ? 'text-white' : 'text-slate-400'
              }`}
            >
              {score}
            </span>
          ) : (
            <span className="font-display text-sm leading-none text-slate-600">vs</span>
          )}
        </div>

        <TeamName name={match.awayTeam.name} align="right" />
        <TeamBadge team={match.awayTeam} />
      </div>

      {/* Footer */}
      <div className="mt-3 flex items-center gap-3 border-t border-white/5 pt-2.5 text-[11px] text-slate-500">
        {!isLive && !isFinished && (
          <span className="inline-flex items-center gap-1" title={formatKickoffLong(match.kickoffTime)}>
            <CalendarClock className="h-3 w-3" />
            {formatKickoff(match.kickoffTime)}
          </span>
        )}

        {match.venue && (
          <span className="inline-flex min-w-0 items-center gap-1 truncate">
            <MapPin className="h-3 w-3 shrink-0" />
            <span className="truncate">{match.venue}</span>
          </span>
        )}

        <span className="ml-auto inline-flex shrink-0 items-center gap-1 font-medium text-accent-soft">
          {serverCount > 0 ? (
            <>
              <Radio className="h-3 w-3" />
              {serverCount} server{serverCount === 1 ? '' : 's'}
            </>
          ) : (
            <>
              <Tv className="h-3 w-3" />
              Channels
            </>
          )}
          <Play className="h-3 w-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
        </span>
      </div>
    </button>
  )
}

interface TeamBadgeProps {
  team: SportsMatch['homeTeam']
}

function TeamBadge({ team }: TeamBadgeProps) {
  if (!team.badge) {
    return (
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-ink-700 to-ink-800 text-[10px] font-bold uppercase text-slate-400 ring-1 ring-inset ring-white/10"
      >
        {team.abbreviation.slice(0, 3) || '—'}
      </span>
    )
  }

  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/5 ring-1 ring-inset ring-white/10">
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

interface TeamNameProps {
  name: string
  align?: 'left' | 'right'
}

function TeamName({ name, align = 'left' }: TeamNameProps) {
  return (
    <span
      className={`min-w-0 flex-1 truncate text-[13px] font-medium leading-tight text-white ${
        align === 'right' ? 'text-right' : ''
      }`}
      title={name}
    >
      {name}
    </span>
  )
}

export default MatchCard
