import { Play, Server, Star } from 'lucide-react'
import type { Channel, ChannelStatus } from '../types'
import ChannelLogo from './ChannelLogo'

interface ChannelCardGridProps {
  /** The channels to show. */
  channels: Channel[]
  /** The id of the channel currently playing. */
  activeChannelId: string | null
  /** The channels the viewer has favourited. */
  favorites: Set<string>
  /** The stream status per channel id. */
  statuses: Record<string, ChannelStatus>
  /** Called when a channel is picked. */
  onSelect: (channel: Channel) => void
  /** Called when the favourite star is pressed. */
  onToggleFavorite: (channel: Channel) => void
}

/**
 * The channel grid.
 *
 * A dense grid of artwork rather than a list of rows, because a phone's
 * channel list is a wall of logos the viewer scans rather than a list they
 * read. The name is still there — a grid without a name is a guessing game —
 * but it is one line, small, and under the artwork.
 */
export function ChannelCardGrid({
  channels,
  activeChannelId,
  favorites,
  statuses,
  onSelect,
  onToggleFavorite,
}: ChannelCardGridProps) {
  if (channels.length === 0) {
    return (
      <p className="px-1 py-10 text-center text-sm text-slate-500">
        No channels match your filters.
      </p>
    )
  }

  return (
    <ul
      data-testid="channel-grid"
      className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8"
    >
      {channels.map((channel) => {
        const isActive = channel.id === activeChannelId
        const isFavorite = favorites.has(channel.id)
        const status = statuses[channel.id] ?? 'unknown'
        const serverCount = channel.sources?.length ?? 1

        return (
          <li key={channel.id}>
            <div
              className={`group relative overflow-hidden rounded-xl border transition-all duration-200 ${
                isActive
                  ? 'border-accent/60 bg-accent/10 ring-1 ring-inset ring-accent/30'
                  : 'border-white/10 bg-ink-900/50 hover:border-white/25 hover:bg-ink-900'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(channel)}
                data-testid="channel-card"
                data-active={isActive ? 'true' : 'false'}
                aria-label={`Watch ${channel.name}`}
                aria-current={isActive ? 'true' : undefined}
                className="flex w-full flex-col items-center gap-1.5 p-2 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                {/* The artwork */}
                <span className="relative block w-full">
                  <span className="block aspect-square w-full overflow-hidden rounded-lg bg-white/5">
                    <ChannelLogo
                      src={channel.logo}
                      name={channel.name}
                      className="h-full w-full"
                    />
                  </span>

                  {/* The live dot, in the corner of the artwork. */}
                  {status === 'online' && (
                    <span
                      aria-label="online"
                      className="absolute left-1 top-1 h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                    />
                  )}
                  {status === 'offline' && (
                    <span
                      aria-label="offline"
                      className="absolute left-1 top-1 h-2 w-2 rounded-full bg-rose-500"
                    />
                  )}

                  {/* The server count, when there is more than one. */}
                  {serverCount > 1 && (
                    <span
                      data-testid="channel-server-count"
                      className="absolute bottom-1 right-1 inline-flex items-center gap-0.5 rounded bg-black/75 px-1 py-0.5 text-[9px] font-semibold text-slate-300 backdrop-blur"
                    >
                      <Server className="h-2.5 w-2.5" />
                      {serverCount}
                    </span>
                  )}
                </span>

                {/* The name */}
                <span className="line-clamp-2 w-full text-[10px] font-medium leading-tight text-slate-300 transition-colors duration-200 group-hover:text-white">
                  {channel.name}
                </span>
              </button>

              {/* The favourite star, over the artwork's corner. */}
              <button
                type="button"
                onClick={() => onToggleFavorite(channel)}
                aria-label={
                  isFavorite
                    ? `Remove ${channel.name} from favorites`
                    : `Add ${channel.name} to favorites`
                }
                aria-pressed={isFavorite}
                className="absolute right-1 top-1 rounded p-1 opacity-0 transition-opacity duration-200 focus-visible:opacity-100 group-hover:opacity-100"
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    isFavorite ? 'fill-accent text-accent' : 'text-slate-400'
                  }`}
                />
              </button>

              {/* The playing badge, over the artwork. */}
              {isActive && (
                <span
                  data-testid="channel-playing-badge"
                  className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 rounded bg-accent/90 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white"
                >
                  <Play className="h-2 w-2 fill-current" />
                  On
                </span>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export default ChannelCardGrid
