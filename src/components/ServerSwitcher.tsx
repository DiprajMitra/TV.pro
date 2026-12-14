import { Radio, Server } from 'lucide-react'
import type { Channel, StreamSource } from '../types'
import { sourcesOf } from '../utils/m3uParser'

interface ServerSwitcherProps {
  /** The channel whose servers are offered. */
  channel: Channel | null
  /** Which server is playing. */
  activeIndex: number
  /** Called when the viewer picks a server. */
  onSelect: (index: number) => void
}

/**
 * The server picker.
 *
 * A channel can be published on more than one server — an HD rendition, an SD
 * fallback, a second CDN. The first server is the one the provider listed
 * first and is the one that plays by default; the others are there for when
 * it refuses.
 *
 * The picker only appears when there is a real choice to make. A channel with
 * a single server shows nothing, because a row of one button is a control
 * that does nothing.
 */
export function ServerSwitcher({ channel, activeIndex, onSelect }: ServerSwitcherProps) {
  if (!channel) return null

  const sources = sourcesOf(channel)

  // One server is not a choice.
  if (sources.length < 2) return null

  return (
    <div
      data-testid="server-switcher"
      className="flex flex-wrap items-center gap-1.5"
      role="group"
      aria-label={`Servers for ${channel.name}`}
    >
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        <Server className="h-3 w-3" />
        Servers
      </span>

      {sources.map((source, index) => (
        <ServerPill
          key={`${source.url}-${index}`}
          source={source}
          index={index}
          isActive={index === activeIndex}
          onSelect={onSelect}
        />
      ))}
    </div>
  )
}

interface ServerPillProps {
  source: StreamSource
  index: number
  isActive: boolean
  onSelect: (index: number) => void
}

function ServerPill({ source, index, isActive, onSelect }: ServerPillProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(index)}
      aria-pressed={isActive}
      data-testid="server-pill"
      data-server-index={index}
      title={source.url}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors duration-200 ${
        isActive
          ? 'bg-accent/20 text-accent-soft ring-1 ring-inset ring-accent/40'
          : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white'
      }`}
    >
      <Radio
        className={`h-3 w-3 ${isActive ? 'text-accent' : 'text-slate-500'}`}
        aria-hidden="true"
      />
      {source.label || `Server ${index + 1}`}
    </button>
  )
}

export default ServerSwitcher
