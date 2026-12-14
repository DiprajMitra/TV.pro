import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Radio } from 'lucide-react'
import type { SportsMatch } from '../../types/sports'
import { countdownFor, effectiveStatus, formatKickoff, formatScore } from '../../utils/sportsFormat'

interface LiveMatchCarouselProps {
  /** The matches to show, live ones first. */
  matches: SportsMatch[]
  /** Called when a match is picked. */
  onSelect: (match: SportsMatch) => void
  /**
   * True while the feed is loading and there is nothing to show yet.
   *
   * An empty strip reads as "there is nothing on" when it actually means
   * "the feed has not answered". A skeleton says which one it is.
   */
  loading?: boolean
}

/**
 * The featured match strip at the top of the dashboard.
 *
 * This is the first thing the viewer sees, so it holds the matches that are
 * on right now: the live ones, then the ones about to kick off. A grid of
 * twelve equal cards makes the one match that matters indistinguishable
 * from the eleven that do not; a strip of five, with the live ones first and
 * the score in large type, does not.
 *
 * The strip scrolls horizontally rather than paginating, so a touch of the
 * wheel or a flick of the finger moves through the fixtures. The arrows are
 * there for a mouse.
 */
export function LiveMatchCarousel({
  matches,
  onSelect,
  loading = false,
}: LiveMatchCarouselProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  /** Recomputes whether the arrows have anywhere to go. */
  const updateArrows = useCallback(() => {
    const track = trackRef.current
    if (!track) return
    setCanScrollLeft(track.scrollLeft > 4)
    setCanScrollRight(track.scrollLeft + track.clientWidth < track.scrollWidth - 4)
  }, [])

  useEffect(() => {
    updateArrows()
    const track = trackRef.current
    if (!track) return

    track.addEventListener('scroll', updateArrows, { passive: true })
    window.addEventListener('resize', updateArrows)
    return () => {
      track.removeEventListener('scroll', updateArrows)
      window.removeEventListener('resize', updateArrows)
    }
  }, [matches.length, updateArrows])

  /** Scrolls the strip by one card's worth, in the given direction. */
  const scrollBy = useCallback((direction: -1 | 1) => {
    const track = trackRef.current
    if (!track) return
    const card = track.querySelector<HTMLElement>('[data-carousel-card]')
    const step = card ? card.offsetWidth + 12 : track.clientWidth * 0.8
    track.scrollBy({ left: direction * step, behavior: 'smooth' })
  }, [])

  if (matches.length === 0) {
    // Nothing to show yet. While the feed is loading, a skeleton holds the
    // space the cards will take — an empty strip reads as "there is
    // nothing on", which is a different thing entirely.
    if (!loading) return null

    return (
      <section
        data-testid="live-match-carousel-loading"
        aria-label="Featured matches"
        aria-busy="true"
        className="relative"
      >
        <div className="mb-2.5 flex items-center gap-2">
          <Radio className="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 className="font-display text-sm uppercase tracking-wider text-white">
            Featured matches
          </h2>
        </div>

        <div className="flex gap-3 overflow-hidden">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              aria-hidden="true"
              className="h-28 w-64 shrink-0 animate-pulse rounded-xl border border-white/10 bg-white/[0.04]"
            />
          ))}
        </div>
      </section>
    )
  }

  return (
    <section
      data-testid="live-match-carousel"
      aria-label="Featured matches"
      className="relative"
    >
      <div className="mb-2.5 flex items-center gap-2">
        <Radio className="h-4 w-4 text-accent" aria-hidden="true" />
        <h2 className="font-display text-sm uppercase tracking-wider text-white">
          Featured matches
        </h2>
        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
          {matches.length}
        </span>
      </div>

      <div className="relative">
        {/* The left arrow, shown only when there is something to the left. */}
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollBy(-1)}
            aria-label="Scroll the matches left"
            className="absolute -left-3 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/80 text-white backdrop-blur transition-colors duration-200 hover:bg-black sm:flex"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {/* The track */}
        <div
          ref={trackRef}
          data-testid="live-match-track"
          className="flex gap-3 overflow-x-auto scroll-smooth pb-1"
          style={{ scrollbarWidth: 'none' }}
        >
          {matches.map((match) => (
            <CarouselCard key={match.id} match={match} onSelect={onSelect} />
          ))}
        </div>

        {/* The right arrow. */}
        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollBy(1)}
            aria-label="Scroll the matches right"
            className="absolute -right-3 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/80 text-white backdrop-blur transition-colors duration-200 hover:bg-black sm:flex"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </section>
  )
}

interface CarouselCardProps {
  match: SportsMatch
  onSelect: (match: SportsMatch) => void
}

/**
 * One match in the strip.
 *
 * The card is wide and short: the teams and the score are what the viewer
 * reads at a glance, so they take the width, and everything else is a line
 * of small text beneath.
 */
function CarouselCard({ match, onSelect }: CarouselCardProps) {
  // The status the card shows, judged by the clock as well as by the feed:
  // a fixture whose kickoff has passed is finished even when the feed has
  // not caught up.
  const status = effectiveStatus(match)
  const isLive = status === 'LIVE'
  const isFinished = status === 'FINISHED'
  const countdown = countdownFor(match)

  /**
   * The score, when there is one worth showing.
   *
   * An upcoming match's feed carries a 0 - 0 placeholder. Showing it would
   * be a lie — the match has not been played. Only a live or a finished
   * match has a real score.
   */
  const score = isLive || isFinished ? formatScore(match) : ''

  return (
    <button
      type="button"
      onClick={() => onSelect(match)}
      data-testid="live-match-card"
      data-match-id={match.id}
      data-match-status={status}
      aria-label={`${match.homeTeam.name} versus ${match.awayTeam.name}${
        isLive ? ', live now' : ''
      }`}
      className={`group flex w-[260px] shrink-0 flex-col rounded-xl border p-3 text-left transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
        isLive
          ? 'border-accent/40 bg-gradient-to-br from-accent/15 via-ink-900 to-ink-900 hover:border-accent/70'
          : 'border-white/10 bg-ink-900/60 hover:border-white/25 hover:bg-ink-900'
      }`}
    >
      {/* League + state */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          {match.league.abbreviation}
        </span>

        {isLive ? (
          <span
            data-testid="carousel-live-badge"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-rose-300"
          >
            <span className="h-1 w-1 animate-pulse rounded-full bg-rose-400" />
            {match.minute || 'Live'}
          </span>
        ) : status === 'UPCOMING' ? (
          <span className="shrink-0 rounded-full bg-white/5 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
            {countdown.label}
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-white/5 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">
            FT
          </span>
        )}
      </div>

      {/*
        The teams and the score.

        The two teams stack rather than sit side by side: the card is not
        wide enough for two names, a score and two crests in one row, and a
        name truncated to "Totte…" is no name at all. Stacked, each name gets
        the full width of the card.
      */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <TeamBadge url={match.homeTeam.badge} name={match.homeTeam.name} />
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-white">
            {match.homeTeam.name}
          </span>
          {score && (
            <span
              className={`shrink-0 font-display text-sm leading-none tracking-wide ${
                isLive ? 'text-white' : 'text-slate-400'
              }`}
            >
              {score}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <TeamBadge url={match.awayTeam.badge} name={match.awayTeam.name} />
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-white">
            {match.awayTeam.name}
          </span>
          {!score && (
            <span className="shrink-0 font-display text-sm leading-none text-slate-500">
              vs
            </span>
          )}
        </div>
      </div>

      {/* The kickoff, for the matches that have not started. */}
      {!isLive && status === 'UPCOMING' && (
        <p className="mt-2 truncate border-t border-white/5 pt-1.5 text-[10px] text-slate-500">
          {formatKickoff(match.kickoffTime)}
        </p>
      )}
    </button>
  )
}

/** A team's crest, or their initials when the feed has no crest. */
function TeamBadge({ url, name }: { url: string; name: string }) {
  if (!url) {
    const initials = name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] ?? '')
      .join('')
      .toUpperCase()

    return (
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-ink-700 to-ink-800 text-[9px] font-bold uppercase text-slate-400 ring-1 ring-inset ring-white/10"
      >
        {initials || '—'}
      </span>
    )
  }

  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/5 ring-1 ring-inset ring-white/10">
      <img
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        className="h-full w-full object-contain p-0.5"
      />
    </span>
  )
}

export default LiveMatchCarousel
