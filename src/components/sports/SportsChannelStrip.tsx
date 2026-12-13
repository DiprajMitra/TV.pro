import { useEffect, useRef } from 'react'
import { Play } from 'lucide-react'
import type { Channel } from '../../types'
import ChannelLogo from '../ChannelLogo'

interface SportsChannelStripProps {
  /** The sports channels the admin published. */
  channels: Channel[]
  /** The id of the channel currently playing, if it is one of these. */
  activeChannelId: string | null
  /** Called when a channel is picked. */
  onSelect: (channel: Channel) => void
}

/**
 * The horizontal strip of sports channels.
 *
 * It sits at the top of the Sports view and gives one-click tuning to the
 * channels the admin has tagged as sports — the quickest route from "I want
 * to watch the match" to "the match is playing", without opening the full
 * channel list.
 *
 * The strip scrolls sideways on its own rather than wrapping, so it never
 * pushes the match cards down the page.
 */
export function SportsChannelStrip({
  channels,
  activeChannelId,
  onSelect,
}: SportsChannelStripProps) {
  /** The strip's own scroll container, used to scroll the active channel into view. */
  const stripRef = useRef<HTMLUListElement>(null)

  // Bring the channel that is playing into view, so the viewer knows where
  // they are in a strip they have to scroll.
  useEffect(() => {
    if (!activeChannelId) return

    const strip = stripRef.current
    const active = strip?.querySelector<HTMLElement>('[data-active="true"]')
    if (!strip || !active) return

    const stripBox = strip.getBoundingClientRect()
    const activeBox = active.getBoundingClientRect()

    // Only scroll when the channel is out of sight — scrolling on every
    // change makes the strip jump about.
    if (activeBox.left < stripBox.left || activeBox.right > stripBox.right) {
      active.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    }
  }, [activeChannelId])

  if (channels.length === 0) return null

  return (
    <section className="mb-5" aria-label="Sports channels">
      <header className="mb-2.5 flex items-center gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
          Sports channels
        </h2>
        <span className="text-[11px] text-slate-600">{channels.length}</span>
      </header>

      <ul
        ref={stripRef}
        data-testid="sports-channel-strip"
        className="flex gap-3 overflow-x-auto pb-2 [scrollbar-width:thin]"
      >
        {channels.map((channel) => {
          const isActive = channel.id === activeChannelId

          return (
            <li key={channel.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(channel)}
                data-testid="sports-channel-button"
                data-active={isActive ? 'true' : 'false'}
                aria-label={`Watch ${channel.name}`}
                aria-pressed={isActive}
                title={channel.name}
                className={`flex w-[92px] flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                  isActive
                    ? 'border-accent/50 bg-accent/10'
                    : 'border-white/10 bg-ink-900/50 hover:border-white/20 hover:bg-ink-900'
                }`}
              >
                <span className="relative">
                  <ChannelLogo src={channel.logo} name={channel.name} className="h-11 w-11 rounded-full" />
                  {isActive && (
                    <span
                      className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-white shadow-glow ring-2 ring-ink-950"
                      aria-hidden="true"
                    >
                      <Play className="h-2 w-2 fill-current" />
                    </span>
                  )}
                </span>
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

export default SportsChannelStrip
