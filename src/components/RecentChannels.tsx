import { History } from 'lucide-react'
import type { Channel } from '../types'
import ChannelLogo from './ChannelLogo'

interface RecentChannelsProps {
  /** The recently watched channels, newest first. */
  channels: Channel[]
  /** The id of the channel currently playing. */
  activeChannelId: string | null
  /** Called when a channel is picked. */
  onSelect: (channel: Channel) => void
}

/**
 * The recently watched channels.
 *
 * A playlist holds thousands of channels, and the one the viewer wants back is
 * usually the one they watched five minutes ago — a match, a news channel,
 * the stream they were following. Without this rail, finding it again means
 * either scrolling or searching for it, and both are friction on something
 * the app already knows the answer to.
 *
 * The rail is hidden while a search or a category filter is active: in those
 * modes the viewer is looking for something specific, and a rail of channels
 * they did not ask for is noise.
 */
export function RecentChannels({
  channels,
  activeChannelId,
  onSelect,
}: RecentChannelsProps) {
  if (channels.length === 0) return null

  return (
    <section className="border-b border-white/10 px-3 py-3" aria-label="Recently watched">
      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
        <History className="h-3 w-3" />
        Recent
      </div>

      <ul className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
        {channels.map((channel) => {
          const isActive = channel.id === activeChannelId

          return (
            <li key={channel.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(channel)}
                data-testid="recent-channel"
                data-active={isActive ? 'true' : 'false'}
                aria-label={`Watch ${channel.name}`}
                aria-pressed={isActive}
                title={channel.name}
                className={`flex w-[88px] flex-col items-center gap-1.5 rounded-xl border p-2 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                  isActive
                    ? 'border-accent/50 bg-accent/10'
                    : 'border-white/10 bg-ink-900/50 hover:border-white/20 hover:bg-ink-900'
                }`}
              >
                <ChannelLogo src={channel.logo} name={channel.name} className="h-9 w-9 rounded-full" />
                <span className="w-full truncate text-center text-[10px] font-medium leading-tight text-slate-300">
                  {channel.name}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default RecentChannels
