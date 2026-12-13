import { useEffect, useState } from 'react'
import { Clock, Radio } from 'lucide-react'
import type { Channel, EpgNowNext } from '../types'
import { formatEpgTimestamp } from '../utils/xmltvParser'

interface EpgPanelProps {
  /** The channel the viewer is watching. */
  channel: Channel | null
  /** What is on now, and what follows. */
  nowNext: EpgNowNext
  /** True while the guide is being fetched. */
  isLoading: boolean
  /** Why the guide failed to load, when it did. */
  error: string | null
  /** True when the player is docked in the corner. */
  hidden: boolean
}

/** How often the panel re-reads the clock, in milliseconds. */
const TICK_INTERVAL_MS = 60_000

/**
 * The programme guide strip under the player.
 *
 * It shows what is on the selected channel right now and what comes next.
 * The times are the guide's own wall-clock times — a guide is published for a
 * region, and converting it to the viewer's zone would show a programme an
 * hour early or late.
 *
 * The panel is not rendered at all when there is nothing to say: no guide
 * configured, no channel selected, or the player docked in the corner where a
 * "Now Playing" strip would read as belonging to nothing.
 */
export function EpgPanel({ channel, nowNext, isLoading, error, hidden }: EpgPanelProps) {
  // Re-render once a minute so "Now Playing" stays honest when the tab is
  // left open: the hook reads the clock at call time, so a render is what
  // makes the answer current.
  const [, setTick] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), TICK_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [])

  if (hidden) return null
  if (!channel) return null

  const { now, next, isGap } = nowNext
  const hasNothing = !now && !next

  return (
    <div
      data-testid="epg-panel"
      className="mt-3 rounded-xl border border-white/10 bg-ink-900/60 px-4 py-3"
    >
      {error ? (
        <p data-testid="epg-error" className="text-xs text-amber-400">
          {error}
        </p>
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2" data-testid="epg-loading">
          <div className="animate-pulse space-y-2">
            <div className="h-3 w-20 rounded bg-white/10" />
            <div className="h-4 w-40 rounded bg-white/10" />
          </div>
          <div className="animate-pulse space-y-2">
            <div className="h-3 w-16 rounded bg-white/10" />
            <div className="h-4 w-32 rounded bg-white/10" />
          </div>
        </div>
      ) : hasNothing ? (
        <p data-testid="epg-empty" className="text-xs text-slate-500">
          No programme information
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <Radio className="h-3 w-3 text-accent" aria-hidden="true" />
              {isGap ? 'Coming up' : 'Now Playing'}
            </span>
            <p
              data-testid="epg-now-title"
              className="mt-1 truncate text-sm font-medium text-white"
            >
              {now?.title ?? 'No programme information'}
            </p>
            {now && (
              <p data-testid="epg-now-time" className="mt-0.5 text-xs text-slate-500">
                {formatEpgTimestamp(now.startRaw)} – {formatEpgTimestamp(now.stopRaw)}
              </p>
            )}
          </div>

          <div className="min-w-0">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Up Next
            </span>
            <p
              data-testid="epg-next-title"
              className="mt-1 truncate text-sm font-medium text-slate-200"
            >
              {next?.title ?? 'Nothing scheduled'}
            </p>
            {next && (
              <p data-testid="epg-next-time" className="mt-0.5 text-xs text-slate-500">
                {formatEpgTimestamp(next.startRaw)} – {formatEpgTimestamp(next.stopRaw)}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default EpgPanel
