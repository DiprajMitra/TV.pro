import { useMemo } from 'react'
import { ListFilter, Search, Star, X } from 'lucide-react'
import type { Channel } from '../types'
import ChannelListItem from './ChannelListItem'

interface ChannelSidebarProps {
  channels: Channel[]
  totalChannels: number
  activeChannelId: string | null
  favorites: Set<string>
  activeGroup: string
  searchQuery: string
  onSearchChange: (value: string) => void
  onGroupChange: (group: string) => void
  onSelect: (channel: Channel) => void
  onToggleFavorite: (channel: Channel) => void
  onClearFilters: () => void
}

export function ChannelSidebar({
  channels,
  totalChannels,
  activeChannelId,
  favorites,
  activeGroup,
  searchQuery,
  onSearchChange,
  onGroupChange,
  onSelect,
  onToggleFavorite,
  onClearFilters,
}: ChannelSidebarProps) {
  const groups = useMemo(() => {
    const map = new Map<string, number>()
    for (const channel of channels) {
      const group = channel.group.trim()
      if (!group) continue
      map.set(group, (map.get(group) ?? 0) + 1)
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [channels])

  const hasFilters = searchQuery.trim() !== '' || activeGroup !== 'All'

  return (
    <div className="flex h-full flex-col bg-ink-900">
      {/* Search */}
      <div className="border-b border-white/10 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            id="channel-search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search channels…"
            aria-label="Search channels"
            className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 pl-9 pr-9 text-sm text-white placeholder:text-slate-500 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 transition-colors duration-200 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Group filter pills */}
      {groups.length > 0 && (
        <div className="border-b border-white/10 px-3 py-3">
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            <ListFilter className="h-3 w-3" />
            Categories
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onGroupChange('All')}
              className={`pill ${activeGroup === 'All' ? 'pill-active' : ''}`}
            >
              All
              <span className="ml-1.5 text-[10px] opacity-60">{totalChannels}</span>
            </button>
            {groups.map(([group, count]) => (
              <button
                key={group}
                type="button"
                onClick={() => onGroupChange(group)}
                className={`pill ${activeGroup === group ? 'pill-active' : ''}`}
              >
                {group}
                <span className="ml-1.5 text-[10px] opacity-60">{count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results summary */}
      <div className="flex items-center justify-between px-4 py-2.5 text-xs text-slate-500">
        <span>
          {channels.length === totalChannels
            ? `${totalChannels} channels`
            : `${channels.length} of ${totalChannels}`}
        </span>
        {hasFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="font-medium text-accent transition-opacity duration-200 hover:opacity-80"
          >
            Clear
          </button>
        )}
      </div>

      {/* Channel list */}
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {channels.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <Star className="h-8 w-8 text-slate-700" />
            <p className="text-sm text-slate-500">No channels match your filters.</p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {channels.map((channel) => (
              <li key={channel.id}>
                <ChannelListItem
                  channel={channel}
                  isActive={channel.id === activeChannelId}
                  isFavorite={favorites.has(channel.id)}
                  onSelect={onSelect}
                  onToggleFavorite={onToggleFavorite}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export default ChannelSidebar
