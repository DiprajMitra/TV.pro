import { Maximize2, Radio } from 'lucide-react'
import type { Channel } from '../types'
import ChannelLogo from './ChannelLogo'

interface MiniPlayerProps {
  /** The channel currently playing. */
  channel: Channel | null
  /** True when the playing stream is a live stream. */
  isLive: boolean
  /**
   * True when the player is on the compact (Home) view.
   *
   * The compact player is capped in height, so the placeholder has to be
   * capped the same way. A placeholder that is taller than the player it
   * replaces makes the page grow when the player docks, which moves the
   * content below it, which moves the marker the dock decision is made
   * from — and the player flickers in and out of the corner.
   */
  compact?: boolean
  /** Called when the viewer wants the full player back. */
  onExpand: () => void
}

/**
 * The placeholder that stands in for the player while it is docked in the
 * corner.
 *
 * The video itself is not duplicated — the player element moves to the
 * corner and this card takes its place in the flow, so the viewer can still
 * see which channel is playing while browsing the list.
 */
export function MiniPlayer({ channel, isLive, compact = false, onExpand }: MiniPlayerProps) {
  return (
    <div
      data-testid="mini-player-placeholder"
      className={`flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-white/10 bg-ink-900/60 p-4 text-center ${
        // The same cap the compact player carries, so the space this
        // placeholder holds is exactly the space the player held.
        compact ? 'mx-auto max-h-[42vh]' : ''
      }`}
    >
      {channel ? (
        <>
          <ChannelLogo src={channel.logo} name={channel.name} className="h-10 w-10" />
          <p className="line-clamp-2 font-display text-sm text-white">{channel.name}</p>
          <div className="flex items-center gap-2">
            {channel.group && (
              <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                {channel.group}
              </span>
            )}
            {isLive && (
              <span className="inline-flex items-center gap-1 rounded-full border border-accent/50 bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-white">
                <Radio className="h-2.5 w-2.5 text-accent" aria-hidden="true" />
                LIVE
              </span>
            )}
          </div>
        </>
      ) : (
        <p className="text-sm text-slate-500">Select a channel to start watching</p>
      )}

      <button
        type="button"
        onClick={onExpand}
        className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors duration-200 hover:bg-white/15 hover:text-white"
      >
        <Maximize2 className="h-3.5 w-3.5" />
        Return to player
      </button>
    </div>
  )
}

export default MiniPlayer
