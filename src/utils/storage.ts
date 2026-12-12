import type { PlaylistSource, ProxyMode } from '../types'

const PLAYLIST_KEY = 'tvpro.playlists.v1'
const FAVORITES_KEY = 'tvpro.favorites.v1'
const LAST_CHANNEL_KEY = 'tvpro.lastChannel.v1'
const PROXY_MODE_KEY = 'tvpro.proxyMode.v1'
const HIDE_OFFLINE_KEY = 'tvpro.hideOffline.v1'
const THEATER_MODE_KEY = 'tvpro.theaterMode.v1'

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be unavailable (private mode / quota). Failing silently is correct here:
    // the feature is a convenience, not a correctness requirement.
  }
}

/** Recently used playlist sources, newest first. */
export function loadPlaylists(): PlaylistSource[] {
  const playlists = readJson<PlaylistSource[]>(PLAYLIST_KEY, [])
  return Array.isArray(playlists) ? playlists : []
}

export function savePlaylists(playlists: PlaylistSource[]): void {
  writeJson(PLAYLIST_KEY, playlists)
}

/** Add or update a playlist source, keeping the list capped and unique by URL. */
export function upsertPlaylist(
  playlists: PlaylistSource[],
  source: Omit<PlaylistSource, 'addedAt'> & { addedAt?: number },
): PlaylistSource[] {
  const existing = playlists.find((p) => p.url === source.url)
  const entry: PlaylistSource = {
    id: source.id || `pl-${source.url}`,
    label: source.label,
    url: source.url,
    addedAt: existing?.addedAt ?? source.addedAt ?? Date.now(),
  }

  const rest = playlists.filter((p) => p.url !== source.url)
  return [entry, ...rest].slice(0, 10)
}

export function removePlaylist(playlists: PlaylistSource[], id: string): PlaylistSource[] {
  return playlists.filter((p) => p.id !== id)
}

/** Channel ids marked as favourites. */
export function loadFavorites(): string[] {
  const favorites = readJson<string[]>(FAVORITES_KEY, [])
  return Array.isArray(favorites) ? favorites : []
}

export function saveFavorites(favorites: string[]): void {
  writeJson(FAVORITES_KEY, favorites)
}

export function loadLastChannel(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(LAST_CHANNEL_KEY)
  } catch {
    return null
  }
}

export function saveLastChannel(channelId: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LAST_CHANNEL_KEY, channelId)
  } catch {
    // ignore
  }
}

/** The user's proxy routing preference. Defaults to `auto`. */
export function loadProxyMode(): ProxyMode {
  const stored = readJson<string>(PROXY_MODE_KEY, 'auto')
  return stored === 'auto' || stored === 'proxy' || stored === 'direct' ? stored : 'auto'
}

export function saveProxyMode(mode: ProxyMode): void {
  writeJson(PROXY_MODE_KEY, mode)
}

/**
 * Whether the sidebar hides channels that failed their last status check.
 *
 * The verdicts themselves are deliberately not persisted — live stream status
 * changes constantly, so a cached verdict from hours ago is misleading. Only
 * this preference, which is a durable choice, is remembered.
 */
export function loadHideOffline(): boolean {
  return readJson<boolean>(HIDE_OFFLINE_KEY, false) === true
}

/** Persists the "hide offline channels" preference. */
export function saveHideOffline(hidden: boolean): void {
  writeJson(HIDE_OFFLINE_KEY, hidden)
}

/**
 * Whether the player starts in theater mode.
 *
 * Theater mode is a layout preference rather than a transient state, so it
 * survives a reload — unlike the mini-player, which is anchored to whatever
 * the viewer is doing right now.
 */
export function loadTheaterMode(): boolean {
  return readJson<boolean>(THEATER_MODE_KEY, false) === true
}

/** Persists the theater mode preference. */
export function saveTheaterMode(enabled: boolean): void {
  writeJson(THEATER_MODE_KEY, enabled)
}
