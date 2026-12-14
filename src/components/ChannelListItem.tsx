import { memo } from 'react'
import { Star } from 'lucide-react'
import type { Channel, ChannelStatus } from '../types'
import ChannelLogo from './ChannelLogo'

interface ChannelListItemProps {
  channel: Channel
  isActive: boolean
  isFavorite: boolean
  /** Current stream status for this channel. */
  status?: ChannelStatus
  /**
   * The row's position in the list, starting at 1.
   *
   * Announced by a screen reader, so a viewer knows where they are in a list
   * of two thousand channels.
   */
  position?: number
  /** How many channels the list holds. */
  total?: number
  /**
   * Whether the row is an option of a listbox.
   *
   * The mobile page renders the channel list twice — once in the drawer and
   * once inline — and only one of them may be the listbox. A row outside it
   * stays a plain button, so a screen reader does not announce every channel
   * twice.
   */
  asOption?: boolean
  onSelect: (channel: Channel) => void
  onToggleFavorite: (channel: Channel) => void
}

function ChannelListItemComponent({
  channel,
  isActive,
  isFavorite,
  status = 'unknown',
  position,
  total,
  asOption = false,
  onSelect,
  onToggleFavorite,
}: ChannelListItemProps) {
  return (
    <div
      className={`group flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors duration-200 ${
        isActive ? 'bg-accent/15 ring-1 ring-inset ring-accent/40' : 'hover:bg-white/5'
      }`}
    >
      <button
        type="button"
        role={asOption ? 'option' : undefined}
        id={asOption ? `channel-option-${channel.id}` : undefined}
        aria-selected={asOption ? isActive : undefined}
        aria-current={!asOption && isActive ? 'true' : undefined}
        onClick={() => onSelect(channel)}
        data-testid="channel-item"
        data-active={isActive ? 'true' : 'false'}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span className="relative">
          <ChannelLogo src={channel.logo} name={channel.name} className="h-9 w-9" />

          {/* Active-channel indicator — top-left of the logo */}
          {isActive && (
            <span
              className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full bg-accent shadow-glow"
              aria-hidden="true"
            />
          )}

          {/* Stream status indicator — top-right, clear of the active dot */}
          {status === 'online' && (
            <span
              className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-ink-900"
              aria-hidden="true"
            />
          )}
          {status === 'offline' && (
            <span
              className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-ink-900"
              aria-hidden="true"
            />
          )}
          {status === 'checking' && (
            <span
              className="absolute -right-1 -top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-slate-400 ring-2 ring-ink-900"
              aria-hidden="true"
            />
          )}
        </span>

        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-sm font-medium transition-colors duration-200 ${
              isActive ? 'text-white' : 'text-slate-200 group-hover:text-white'
            }`}
          >
            {channel.name}
          </span>
          {channel.group && (
            <span className="mt-0.5 inline-flex max-w-full items-center truncate rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400">
              {channel.group}
            </span>
          )}

          {/* The status dot is decorative, so the state is also announced in text. */}
          {status !== 'unknown' && (
            <span className="sr-only">
              {status === 'checking' ? ' — checking' : ` — ${status}`}
            </span>
          )}

          {/* The position in the list, so a viewer knows where they are in a
              list of two thousand channels. */}
          {position !== undefined && total !== undefined && (
            <span className="sr-only">{`, ${position} of ${total}`}</span>
          )}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onToggleFavorite(channel)}
        aria-label={isFavorite ? `Remove ${channel.name} from favorites` : `Add ${channel.name} to favorites`}
        aria-pressed={isFavorite}
        className="icon-btn h-8 w-8 opacity-0 transition-opacity duration-200 focus-visible:opacity-100 group-hover:opacity-100"
      >
        <Star
          className={`h-4 w-4 transition-colors duration-200 ${
            isFavorite ? 'fill-accent text-accent' : 'text-slate-500 hover:text-slate-300'
          }`}
        />
      </button>
    </div>
  )
}

/**
 * Re-renders a row only when something visible changed.
 *
 * `status` is compared by value and `channel` by reference, so a single
 * probe result re-renders exactly one row out of the whole list.
 */
function areEqual(previous: ChannelListItemProps, next: ChannelListItemProps): boolean {
  return (
    previous.channel === next.channel &&
    previous.isActive === next.isActive &&
    previous.isFavorite === next.isFavorite &&
    previous.status === next.status &&
    previous.position === next.position &&
    previous.total === next.total &&
    previous.asOption === next.asOption &&
    previous.onSelect === next.onSelect &&
    previous.onToggleFavorite === next.onToggleFavorite
  )
}

export const ChannelListItem = memo(ChannelListItemComponent, areEqual)
export default ChannelListItem
