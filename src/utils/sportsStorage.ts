/**
 * The sports configuration's data layer.
 *
 * The Sports Hub's curated content — which playlists are sports playlists,
 * which channels are sports channels, and which stream servers are attached
 * to which match — lives in the same dataset as the rest of the admin's
 * content, so one publish carries both and one export backs both up.
 *
 * This module holds the mutators for that part of the dataset. It is
 * deliberately free of React, so it can be imported by plain Node scripts.
 */

import type {
  FeaturedMatchLink,
  SportsChannel,
  SportsConfig,
  SportsPlaylist,
} from '../types/sports'
import { emptySportsConfig } from '../types/sports'
import type { AdminProxyMode, AdminState } from '../types/admin'

/**
 * A stable identifier for a new sports entry.
 *
 * The timestamp keeps two entries added in the same millisecond apart, and
 * the random suffix keeps them apart across two devices that add at once.
 */
function newId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8)
  return `${prefix}-${Date.now().toString(36)}-${random}`
}

/**
 * Normalises a raw proxy mode.
 *
 * An unknown value falls back to `auto` rather than being rejected, so a
 * hand-edited backup file still loads.
 */
export function normalizeSportsProxyMode(value: unknown): AdminProxyMode {
  return value === 'proxy' || value === 'direct' || value === 'auto' ? value : 'auto'
}

/**
 * Normalises one sports playlist entry.
 *
 * The id, name and url are required — an entry without them cannot be
 * published — so it is dropped when it lacks any of them.
 */
function normalizeSportsPlaylist(entry: unknown): SportsPlaylist | null {
  if (typeof entry !== 'object' || entry === null) return null

  const candidate = entry as Partial<SportsPlaylist>
  if (typeof candidate.id !== 'string' || !candidate.id) return null
  if (typeof candidate.url !== 'string' || !candidate.url.trim()) return null

  return {
    id: candidate.id,
    name:
      typeof candidate.name === 'string' && candidate.name.trim()
        ? candidate.name.trim()
        : candidate.url,
    url: candidate.url.trim(),
    proxyMode: normalizeSportsProxyMode(candidate.proxyMode),
    active: candidate.active !== false,
    order: typeof candidate.order === 'number' ? candidate.order : 0,
    lastChannelCount:
      typeof candidate.lastChannelCount === 'number' ? candidate.lastChannelCount : undefined,
  }
}

/**
 * Normalises one sports channel entry.
 *
 * The id, title and url are required for the same reason as the playlist's.
 */
function normalizeSportsChannel(entry: unknown): SportsChannel | null {
  if (typeof entry !== 'object' || entry === null) return null

  const candidate = entry as Partial<SportsChannel>
  if (typeof candidate.id !== 'string' || !candidate.id) return null
  if (typeof candidate.url !== 'string' || !candidate.url.trim()) return null

  return {
    id: candidate.id,
    title:
      typeof candidate.title === 'string' && candidate.title.trim()
        ? candidate.title.trim()
        : candidate.url,
    url: candidate.url.trim(),
    logo: typeof candidate.logo === 'string' ? candidate.logo.trim() : '',
    sport: typeof candidate.sport === 'string' ? candidate.sport.trim() : '',
    league: typeof candidate.league === 'string' ? candidate.league.trim() : '',
    proxyMode: normalizeSportsProxyMode(candidate.proxyMode),
    active: candidate.active !== false,
    order: typeof candidate.order === 'number' ? candidate.order : 0,
  }
}

/**
 * Normalises one attached match server.
 *
 * The id, match id, label and url are all required: a server without a match
 * to belong to has nowhere to be shown.
 */
function normalizeMatchLink(entry: unknown): FeaturedMatchLink | null {
  if (typeof entry !== 'object' || entry === null) return null

  const candidate = entry as Partial<FeaturedMatchLink>
  if (typeof candidate.id !== 'string' || !candidate.id) return null
  if (typeof candidate.matchId !== 'string' || !candidate.matchId.trim()) return null
  if (typeof candidate.url !== 'string' || !candidate.url.trim()) return null

  return {
    id: candidate.id,
    matchId: candidate.matchId.trim(),
    label:
      typeof candidate.label === 'string' && candidate.label.trim()
        ? candidate.label.trim()
        : 'Server',
    url: candidate.url.trim(),
    proxyMode: normalizeSportsProxyMode(candidate.proxyMode),
    order: typeof candidate.order === 'number' ? candidate.order : 0,
  }
}

/**
 * Normalises a whole sports configuration.
 *
 * Used for everything that comes from outside this module — `localStorage`,
 * an imported backup file, and the shared store — so a malformed payload can
 * never crash the player.
 */
export function normalizeSportsConfig(value: unknown): SportsConfig {
  if (typeof value !== 'object' || value === null) return emptySportsConfig()

  const candidate = value as Partial<SportsConfig>
  const playlists = Array.isArray(candidate.playlists)
    ? candidate.playlists
        .map(normalizeSportsPlaylist)
        .filter((entry): entry is SportsPlaylist => entry !== null)
    : []
  const channels = Array.isArray(candidate.channels)
    ? candidate.channels
        .map(normalizeSportsChannel)
        .filter((entry): entry is SportsChannel => entry !== null)
    : []
  const matchLinks = Array.isArray(candidate.matchLinks)
    ? candidate.matchLinks
        .map(normalizeMatchLink)
        .filter((entry): entry is FeaturedMatchLink => entry !== null)
    : []

  return {
    playlists: playlists.sort((a, b) => a.order - b.order),
    channels: channels.sort((a, b) => a.order - b.order),
    matchLinks: matchLinks.sort((a, b) => a.order - b.order),
    showAllChannelsOnMatchCards: candidate.showAllChannelsOnMatchCards === true,
  }
}

/**
 * Reads the sports configuration out of a whole dataset.
 *
 * A dataset written before the sports section existed has no sports key at
 * all; that is an empty configuration, not an error.
 */
export function sportsConfigOf(state: AdminState): SportsConfig {
  return normalizeSportsConfig(state.sports)
}

/** Writes the sports configuration back into a whole dataset. */
export function withSportsConfig(state: AdminState, sports: SportsConfig): AdminState {
  return { ...state, sports, updatedAt: Date.now() }
}

/**
 * Adds a sports playlist.
 *
 * The new entry goes to the end of the list, so the admin's ordering is not
 * disturbed by an addition.
 */
export function addSportsPlaylist(
  config: SportsConfig,
  playlist: Omit<SportsPlaylist, 'id' | 'order'>,
): SportsConfig {
  const order = config.playlists.reduce((max, entry) => Math.max(max, entry.order), -1) + 1

  return {
    ...config,
    playlists: [...config.playlists, { ...playlist, id: newId('spl'), order }],
  }
}

/** Replaces one sports playlist with an edited copy. */
export function updateSportsPlaylist(
  config: SportsConfig,
  id: string,
  changes: Partial<Omit<SportsPlaylist, 'id'>>,
): SportsConfig {
  return {
    ...config,
    playlists: config.playlists.map((playlist) =>
      playlist.id === id ? { ...playlist, ...changes } : playlist,
    ),
  }
}

/** Removes one sports playlist. */
export function removeSportsPlaylist(config: SportsConfig, id: string): SportsConfig {
  return { ...config, playlists: config.playlists.filter((playlist) => playlist.id !== id) }
}

/**
 * Moves a sports playlist by `offset` places in the list.
 *
 * The whole array is rebuilt with the moved entry's `order` rewritten, so the
 * order stays a dense 0..n-1 sequence rather than drifting.
 */
export function moveSportsPlaylist(config: SportsConfig, id: string, offset: number): SportsConfig {
  const index = config.playlists.findIndex((playlist) => playlist.id === id)
  if (index === -1) return config

  const target = index + offset
  if (target < 0 || target >= config.playlists.length) return config

  const next = [...config.playlists]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)

  return {
    ...config,
    playlists: next.map((playlist, position) => ({ ...playlist, order: position })),
  }
}

/** Adds a hand-entered sports channel. */
export function addSportsChannel(
  config: SportsConfig,
  channel: Omit<SportsChannel, 'id' | 'order'>,
): SportsConfig {
  const order = config.channels.reduce((max, entry) => Math.max(max, entry.order), -1) + 1

  return {
    ...config,
    channels: [...config.channels, { ...channel, id: newId('sch'), order }],
  }
}

/** Replaces one sports channel with an edited copy. */
export function updateSportsChannel(
  config: SportsConfig,
  id: string,
  changes: Partial<Omit<SportsChannel, 'id'>>,
): SportsConfig {
  return {
    ...config,
    channels: config.channels.map((channel) =>
      channel.id === id ? { ...channel, ...changes } : channel,
    ),
  }
}

/** Removes one sports channel. */
export function removeSportsChannel(config: SportsConfig, id: string): SportsConfig {
  return { ...config, channels: config.channels.filter((channel) => channel.id !== id) }
}

/** Moves a sports channel by `offset` places in the list. */
export function moveSportsChannel(config: SportsConfig, id: string, offset: number): SportsConfig {
  const index = config.channels.findIndex((channel) => channel.id === id)
  if (index === -1) return config

  const target = index + offset
  if (target < 0 || target >= config.channels.length) return config

  const next = [...config.channels]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)

  return {
    ...config,
    channels: next.map((channel, position) => ({ ...channel, order: position })),
  }
}

/**
 * Adds a stream server to a match.
 *
 * The server is appended to the end of the match's own list rather than the
 * whole list, so two matches' servers keep their relative order.
 */
export function addMatchLink(
  config: SportsConfig,
  link: Omit<FeaturedMatchLink, 'id' | 'order'>,
): SportsConfig {
  const order = config.matchLinks
    .filter((entry) => entry.matchId === link.matchId)
    .reduce((max, entry) => Math.max(max, entry.order), -1) + 1

  return {
    ...config,
    matchLinks: [...config.matchLinks, { ...link, id: newId('sml'), order }],
  }
}

/** Replaces one attached server with an edited copy. */
export function updateMatchLink(
  config: SportsConfig,
  id: string,
  changes: Partial<Omit<FeaturedMatchLink, 'id'>>,
): SportsConfig {
  return {
    ...config,
    matchLinks: config.matchLinks.map((link) =>
      link.id === id ? { ...link, ...changes } : link,
    ),
  }
}

/** Removes one attached server. */
export function removeMatchLink(config: SportsConfig, id: string): SportsConfig {
  return { ...config, matchLinks: config.matchLinks.filter((link) => link.id !== id) }
}

/**
 * Moves an attached server by `offset` places within its match.
 *
 * The offset is counted within the match's own servers, so a server cannot
 * be dragged into another match's list by accident.
 */
export function moveMatchLink(config: SportsConfig, id: string, offset: number): SportsConfig {
  const link = config.matchLinks.find((entry) => entry.id === id)
  if (!link) return config

  const siblings = config.matchLinks.filter((entry) => entry.matchId === link.matchId)
  const index = siblings.findIndex((entry) => entry.id === id)

  const target = index + offset
  if (target < 0 || target >= siblings.length) return config

  const reordered = [...siblings]
  const [moved] = reordered.splice(index, 1)
  reordered.splice(target, 0, moved)

  // The new order is written back onto the match's own servers only; the
  // other matches' servers keep the positions they had.
  const positions = new Map(reordered.map((entry, position) => [entry.id, position]))

  return {
    ...config,
    matchLinks: config.matchLinks.map((entry) =>
      positions.has(entry.id) ? { ...entry, order: positions.get(entry.id) as number } : entry,
    ),
  }
}

/**
 * The servers attached to one match, in display order.
 */
export function matchLinksFor(config: SportsConfig, matchId: string): FeaturedMatchLink[] {
  return config.matchLinks
    .filter((link) => link.matchId === matchId)
    .sort((a, b) => a.order - b.order)
}

/**
 * The sports playlists that are published.
 *
 * Hidden playlists are excluded — that is what the toggle means.
 */
export function activeSportsPlaylists(config: SportsConfig): SportsPlaylist[] {
  return config.playlists.filter((playlist) => playlist.active)
}

/**
 * The sports channels that are published.
 */
export function activeSportsChannels(config: SportsConfig): SportsChannel[] {
  return config.channels.filter((channel) => channel.active)
}
