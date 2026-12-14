import { useEffect, useMemo, useRef } from 'react'
import { Activity, AlertTriangle, EyeOff, ListFilter, Loader2, Search, Star, X } from 'lucide-react'
import type { Channel, ChannelStatus } from '../types'
import { FEATURED_GROUP } from '../types/admin'
import { splitGroups } from '../utils/channelSort'
import ChannelListItem from './ChannelListItem'
import RecentChannels from './RecentChannels'

interface ChannelSidebarProps {
  channels: Channel[]
  totalChannels: number
  activeChannelId: string | null
  favorites: Set<string>
  activeGroup: string
  searchQuery: string
  /** Stream status per channel id. */
  statuses: Record<string, ChannelStatus>
  /** Number of channels that have a settled verdict. */
  checkedCount: number
  /** True while a status check is running. */
  isChecking: boolean
  /** Progress of the running check, or null when idle. */
  progress: { completed: number; total: number; online: number; offline: number } | null
  /** Whether channels known to be offline are hidden. */
  hideOffline: boolean
  /**
   * Why a published playlist could not be loaded, if one could not.
   *
   * Shown when the list is empty, because "no channels" and "a provider is
   * down" look identical otherwise.
   */
  loadError?: string | null
  /**
   * True while the channel catalogue is being fetched.
   *
   * Without it the empty list reads as "there are no channels" — which is
   * what the viewer sees for the second or two the catalogue takes to
   * arrive. Saying so is the difference between a page that looks broken
   * and a page that looks busy.
   */
  isLoading?: boolean
  /** The recently watched channels, newest first. */
  recentChannels: Channel[]
  /**
   * Whether this list carries the listbox semantics.
   *
   * Only one list on the page may be the listbox — the mobile page also
   * renders an inline copy of the channel list, and two listboxes holding
   * the same options would have a screen reader announce every channel
   * twice. The sidebar owns the semantics; the inline list is a plain list.
   *
   * But exactly one list must carry it, not zero: when the inline copy is
   * not on the page — the dashboard and the sports hub do not render one —
   * the sidebar keeps the role, so the arrow keys still move the selection
   * and a screen reader still says "3 of 240".
   */
  asListbox?: boolean
  onSearchChange: (value: string) => void
  onGroupChange: (group: string) => void
  onSelect: (channel: Channel) => void
  onToggleFavorite: (channel: Channel) => void
  onClearFilters: () => void
  onToggleHideOffline: () => void
  onCheckStatus: () => void
  onCancelCheck: () => void
}

export function ChannelSidebar({
  channels,
  totalChannels,
  activeChannelId,
  favorites,
  activeGroup,
  searchQuery,
  statuses,
  checkedCount,
  isChecking,
  progress,
  hideOffline,
  loadError,
  isLoading,
  recentChannels,
  asListbox = true,
  onSearchChange,
  onGroupChange,
  onSelect,
  onToggleFavorite,
  onClearFilters,
  onToggleHideOffline,
  onCheckStatus,
  onCancelCheck,
}: ChannelSidebarProps) {
  const groups = useMemo(() => {
    const map = new Map<string, number>()
    for (const channel of channels) {
      // A provider's group can name several categories at once, so the
      // group is split into them and the channel is counted under each.
      for (const group of splitGroups(channel.group)) {
        map.set(group, (map.get(group) ?? 0) + 1)
      }
    }

    // The featured group is pinned to the top of the filter list, whatever
    // its size — it holds the curated live matches, and those are what the
    // viewer came for.
    return [...map.entries()].sort((a, b) => {
      if (a[0] === FEATURED_GROUP) return -1
      if (b[0] === FEATURED_GROUP) return 1
      return b[1] - a[1]
    })
  }, [channels])

  const hasFilters = searchQuery.trim() !== '' || activeGroup !== 'All'

  /** The scrolling list, used to bring the playing channel into view. */
  const listRef = useRef<HTMLDivElement>(null)

  /**
   * Brings the channel that is playing into view.
   *
   * The arrow keys move the selection through a list of two thousand
   * channels, and without this the selection walks off the bottom of the
   * visible area and the viewer loses track of where they are. The scroll
   * only happens when the row is actually out of sight, so it does not
   * jump about while the viewer is scrolling themselves.
   */
  useEffect(() => {
    if (!activeChannelId) return

    const list = listRef.current
    const active = list?.querySelector<HTMLElement>('[data-active="true"]')
    if (!list || !active) return

    const listBox = list.getBoundingClientRect()
    const activeBox = active.getBoundingClientRect()

    if (activeBox.top < listBox.top || activeBox.bottom > listBox.bottom) {
      active.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [activeChannelId, channels])

  // Tally of the settled verdicts, shown next to the channel count.
  const { onlineCount, offlineCount } = useMemo(() => {
    let online = 0
    let offline = 0
    for (const value of Object.values(statuses)) {
      if (value === 'online') online += 1
      else if (value === 'offline') offline += 1
    }
    return { onlineCount: online, offlineCount: offline }
  }, [statuses])

  return (
    <div className="flex h-full flex-col bg-ink-900">
      {/* Search + stream status controls */}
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

        {/* Status controls — switch on the left, action button on the right */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={hideOffline}
            onClick={onToggleHideOffline}
            disabled={checkedCount === 0}
            title={
              checkedCount === 0
                ? 'Run a status check first'
                : 'Hide channels that failed their last status check'
            }
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-300 transition-colors duration-200 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span
              aria-hidden="true"
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
                hideOffline ? 'bg-accent' : 'bg-white/15'
              }`}
            >
              <span
                className={`h-4 w-4 rounded-full bg-white shadow transition-transform duration-200 ${
                  hideOffline ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span className="inline-flex items-center gap-1.5">
              <EyeOff className="h-3.5 w-3.5" />
              Hide offline
            </span>
          </button>

          <button
            type="button"
            onClick={isChecking ? onCancelCheck : onCheckStatus}
            disabled={totalChannels === 0}
            title={isChecking ? 'Cancel status check' : 'Check the status of every channel'}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
              isChecking
                ? 'border border-accent/50 bg-accent/15 text-white'
                : 'bg-white/5 text-slate-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            {isChecking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Activity className="h-3.5 w-3.5" />
            )}
            {isChecking ? 'Cancel' : 'Check status'}
          </button>
        </div>

        {/* Progress bar */}
        {progress && (
          <div className="mt-2.5">
            <div
              role="progressbar"
              aria-label="Stream status check progress"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.completed}
              className="h-1 w-full overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-200"
                style={{
                  width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%`,
                }}
              />
            </div>
            <p role="status" className="mt-1.5 text-[11px] text-slate-500">
              Checking {progress.completed} of {progress.total} — {progress.online} online,{' '}
              {progress.offline} offline
            </p>
          </div>
        )}
      </div>

      {/* The recently watched channels. Hidden while a search or a category
          filter is active — in those modes the viewer is looking for
          something specific, and a rail of channels they did not ask for is
          just noise. */}
      {!hasFilters && (
        <RecentChannels
          channels={recentChannels}
          activeChannelId={activeChannelId}
          onSelect={onSelect}
        />
      )}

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
          {checkedCount > 0 && (
            <span className="ml-2 text-slate-600">
              {onlineCount} online · {offlineCount} offline
            </span>
          )}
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

      {/*
        The list is a listbox: the channel being watched is the selected
        option, and the arrow keys move that selection. A screen reader
        announces "3 of 240" for the selected row, which a plain list of
        buttons cannot offer — and with two thousand channels, knowing where
        you are is the whole point.
      */}
      <div ref={listRef} className="flex-1 overflow-y-auto px-2 pb-4">
        {channels.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            {loadError ? (
              <>
                <AlertTriangle className="h-8 w-8 text-amber-500/70" />
                <p className="text-sm text-slate-400">A published playlist failed to load.</p>
                <p className="text-xs text-slate-600">{loadError}</p>
              </>
            ) : hasFilters ? (
              <>
                <Star className="h-8 w-8 text-slate-700" />
                <p className="text-sm text-slate-500">No channels match your filters.</p>
              </>
            ) : isLoading ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-accent" />
                <p className="text-sm text-slate-400">Loading the sports catalogue…</p>
                <p className="text-xs text-slate-600">
                  Five hundred channels on their way.
                </p>
              </>
            ) : (
              <>
                <Star className="h-8 w-8 text-slate-700" />
                <p className="text-sm text-slate-500">No channels yet.</p>
                <p className="text-xs text-slate-600">
                  Load a playlist to get started.
                </p>
              </>
            )}
          </div>
        ) : (
          <ul
            role={asListbox ? 'listbox' : undefined}
            aria-label={asListbox ? 'Channels' : undefined}
            aria-activedescendant={
              asListbox && activeChannelId ? `channel-option-${activeChannelId}` : undefined
            }
            className="space-y-0.5"
          >
            {channels.map((channel, index) => (
              <li key={channel.id} role={asListbox ? 'presentation' : undefined}>
                <ChannelListItem
                  channel={channel}
                  isActive={channel.id === activeChannelId}
                  isFavorite={favorites.has(channel.id)}
                  status={statuses[channel.id] ?? 'unknown'}
                  position={asListbox ? index + 1 : undefined}
                  total={asListbox ? channels.length : undefined}
                  asOption={asListbox}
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
