import type { PlaylistSource, ProxyEndpoint, ProxyMode, ProxySettings } from '../types'

const PLAYLIST_KEY = 'tvpro.playlists.v1'
const ACTIVE_PLAYLIST_KEY = 'tvpro.activePlaylistId.v1'
const FAVORITES_KEY = 'tvpro.favorites.v1'
const LAST_CHANNEL_KEY = 'tvpro.lastChannel.v1'
const PROXY_MODE_KEY = 'tvpro.proxyMode.v1'
const HIDE_OFFLINE_KEY = 'tvpro.hideOffline.v1'
const THEATER_MODE_KEY = 'tvpro.theaterMode.v1'
const PROXY_ENDPOINTS_KEY = 'tvpro.proxyEndpoints.v1'
const ACTIVE_PROXY_KEY = 'tvpro.activeProxyId.v1'
const RECENT_CHANNELS_KEY = 'tvpro.recentChannels.v1'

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

/**
 * How many saved playlists the app keeps.
 *
 * The list is a manager of several named playlists, so the cap is generous
 * enough that the oldest is rarely dropped by surprise. At roughly 260 bytes
 * an entry, the whole list is about 7 KB — far inside the storage quota.
 */
export const MAX_SAVED_PLAYLISTS = 25

/**
 * A readable default name for a playlist URL.
 *
 * The hostname is what the user sees before they name the playlist themselves.
 * A `file://` URL carries the file's name instead, and a URL that cannot be
 * parsed is shown as it was written.
 */
function defaultLabelFor(url: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'file:') return parsed.pathname.split('/').pop() || url
    return parsed.hostname || url
  } catch {
    return url
  }
}

/**
 * The recently used playlist sources, newest first.
 *
 * Entries written by an older build are missing the fields added later
 * (`epgUrl`, `lastLoadedAt`). They are normalised here rather than at every
 * use site, so the rest of the app can rely on the shape.
 */
export function loadPlaylists(): PlaylistSource[] {
  const stored = readJson<unknown>(PLAYLIST_KEY, [])
  if (!Array.isArray(stored)) return []

  const valid = stored.filter(
    (entry): entry is PlaylistSource =>
      typeof entry?.id === 'string' &&
      typeof entry.url === 'string' &&
      typeof entry.label === 'string',
  )

  return valid.map((entry) => ({
    ...entry,
    // A playlist saved before the guide existed simply has no guide.
    epgUrl:
      typeof entry.epgUrl === 'string' && entry.epgUrl.trim() ? entry.epgUrl.trim() : undefined,
    lastLoadedAt:
      typeof entry.lastLoadedAt === 'number' ? entry.lastLoadedAt : entry.addedAt,
    proxyId: typeof entry.proxyId === 'string' ? entry.proxyId : null,
  }))
}

export function savePlaylists(playlists: PlaylistSource[]): void {
  writeJson(PLAYLIST_KEY, playlists)
}

/**
 * Add or update a playlist source, keeping the list capped and unique by URL.
 *
 * The label is preserved when the caller does not supply one, so re-loading a
 * playlist from the URL field never silently renames it back to a hostname —
 * the name the user chose is theirs, and only the rename control changes it.
 *
 * The id of an existing entry is preserved too, so the "currently loaded"
 * association survives a re-load of the same URL.
 */
export function upsertPlaylist(
  playlists: PlaylistSource[],
  source: Omit<PlaylistSource, 'addedAt' | 'proxyId' | 'label'> & {
    addedAt?: number
    proxyId?: string | null
    /**
     * The name to save the playlist under.
     *
     * Optional: an empty name falls back to the name the playlist is already
     * saved under, and failing that to the hostname.
     */
    label?: string
  },
): PlaylistSource[] {
  const existing = playlists.find((p) => p.url === source.url)
  const entry: PlaylistSource = {
    id: existing?.id || source.id || `pl-${source.url}`,
    label: source.label?.trim() || existing?.label || defaultLabelFor(source.url),
    url: source.url,
    addedAt: existing?.addedAt ?? source.addedAt ?? Date.now(),
    // A playlist keeps the proxy it was assigned, so re-adding it does not
    // silently move it back to the global selection.
    proxyId: source.proxyId !== undefined ? source.proxyId : (existing?.proxyId ?? null),
    // The guide is a property of the playlist, so it survives a re-load.
    epgUrl: source.epgUrl !== undefined ? source.epgUrl : existing?.epgUrl,
    lastLoadedAt: source.addedAt ?? existing?.lastLoadedAt,
  }

  const rest = playlists.filter((p) => p.url !== source.url)
  return [entry, ...rest].slice(0, MAX_SAVED_PLAYLISTS)
}

export function removePlaylist(playlists: PlaylistSource[], id: string): PlaylistSource[] {
  return playlists.filter((p) => p.id !== id)
}

/**
 * Renames a saved playlist.
 *
 * The list is returned unchanged when the label is empty or the id is unknown,
 * so a stale row can never wipe the list.
 */
export function renamePlaylist(
  playlists: PlaylistSource[],
  id: string,
  label: string,
): PlaylistSource[] {
  const trimmed = label.trim()
  if (!trimmed) return playlists

  return playlists.map((playlist) =>
    playlist.id === id ? { ...playlist, label: trimmed } : playlist,
  )
}

/**
 * Sets (or clears) the XMLTV guide URL of a saved playlist.
 *
 * An empty string clears the guide — the guide is optional, and clearing it is
 * how the user says "this playlist has no guide".
 */
export function setPlaylistEpgUrl(
  playlists: PlaylistSource[],
  id: string,
  epgUrl: string,
): PlaylistSource[] {
  const trimmed = epgUrl.trim()

  return playlists.map((playlist) =>
    playlist.id === id
      ? { ...playlist, epgUrl: trimmed.length > 0 ? trimmed : undefined }
      : playlist,
  )
}

/** Pins a saved playlist to a proxy endpoint, or clears the pin with null. */
export function setPlaylistProxy(
  playlists: PlaylistSource[],
  id: string,
  proxyId: string | null,
): PlaylistSource[] {
  return playlists.map((playlist) =>
    playlist.id === id ? { ...playlist, proxyId } : playlist,
  )
}

/**
 * The id of the saved playlist that was last loaded.
 *
 * An id rather than a URL: the label and the guide URL may be edited, and a
 * playlist loaded from a local file has no URL to match on at all.
 */
export function loadActivePlaylistId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(ACTIVE_PLAYLIST_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as unknown
    return typeof value === 'string' && value ? value : null
  } catch {
    return null
  }
}

/** Persists the id of the saved playlist that is loaded. */
export function saveActivePlaylistId(id: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (id === null) window.localStorage.removeItem(ACTIVE_PLAYLIST_KEY)
    else window.localStorage.setItem(ACTIVE_PLAYLIST_KEY, JSON.stringify(id))
  } catch {
    // ignore
  }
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

/**
 * The proxy endpoints the app ships with.
 *
 * These are the defaults rather than the only options — the settings modal
 * lets the user add, edit and remove endpoints on top of them.
 */
export const DEFAULT_PROXY_ENDPOINTS: ProxyEndpoint[] = [
  {
    id: 'cloud',
    label: 'Cloud Proxy',
    url: 'https://tv-pro.dipraj-mitra123.workers.dev',
    description: 'Deployed Cloudflare Worker — proxy and shared store.',
  },
  {
    id: 'local',
    label: 'Local Proxy',
    url: 'http://localhost:8080/proxy',
    description: 'Node.js proxy running on this machine.',
  },
]

/** The endpoint selected when the user has not picked one. */
export const DEFAULT_ACTIVE_PROXY_ID = 'cloud'

/**
 * Reads the configured proxy endpoints.
 *
 * A malformed or empty stored list falls back to the defaults, so the app
 * always has at least one endpoint to route through.
 */
export function loadProxyEndpoints(): ProxyEndpoint[] {
  const stored = readJson<ProxyEndpoint[]>(PROXY_ENDPOINTS_KEY, [])

  if (!Array.isArray(stored)) return DEFAULT_PROXY_ENDPOINTS

  const valid = stored.filter(
    (endpoint): endpoint is ProxyEndpoint =>
      typeof endpoint?.id === 'string' &&
      typeof endpoint.label === 'string' &&
      typeof endpoint.url === 'string' &&
      endpoint.url.trim().length > 0,
  )

  return valid.length > 0 ? valid : DEFAULT_PROXY_ENDPOINTS
}

/** Persists the configured proxy endpoints. */
export function saveProxyEndpoints(endpoints: ProxyEndpoint[]): void {
  writeJson(PROXY_ENDPOINTS_KEY, endpoints)
}

/**
 * The id of the globally selected proxy endpoint.
 *
 * Falls back to the default when the stored id no longer matches a
 * configured endpoint — which happens as soon as the user removes it.
 */
export function loadActiveProxyId(endpoints: ProxyEndpoint[]): string {
  const stored = readJson<string>(ACTIVE_PROXY_KEY, DEFAULT_ACTIVE_PROXY_ID)
  return endpoints.some((endpoint) => endpoint.id === stored)
    ? stored
    : (endpoints[0]?.id ?? DEFAULT_ACTIVE_PROXY_ID)
}

/** Persists the globally selected proxy endpoint. */
export function saveActiveProxyId(id: string): void {
  writeJson(ACTIVE_PROXY_KEY, id)
}

/** Reads the whole proxy configuration in one go. */
export function loadProxySettings(): ProxySettings {
  const endpoints = loadProxyEndpoints()
  return { endpoints, activeId: loadActiveProxyId(endpoints) }
}

/**
 * How many recently watched channels are remembered.
 *
 * Enough to cover "the match I was watching an hour ago" without turning the
 * sidebar into a second channel list.
 */
export const MAX_RECENT_CHANNELS = 12

/**
 * The recently watched channel ids, newest first.
 *
 * Only the ids are stored, not the channels themselves. A channel belongs to a
 * playlist, and a playlist can change between sessions — an id that no longer
 * resolves is simply dropped when the list is read back.
 */
export function loadRecentChannels(): string[] {
  const stored = readJson<unknown>(RECENT_CHANNELS_KEY, [])
  if (!Array.isArray(stored)) return []

  return stored
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .slice(0, MAX_RECENT_CHANNELS)
}

/**
 * Records a channel as recently watched.
 *
 * The channel moves to the front of the list, and the list is capped — a
 * viewer who watches thirty channels does not end up with a history that
 * pushes everything else out of the sidebar.
 */
export function rememberRecentChannel(channelId: string): void {
  if (!channelId) return

  const next = [channelId, ...loadRecentChannels().filter((id) => id !== channelId)].slice(
    0,
    MAX_RECENT_CHANNELS,
  )
  writeJson(RECENT_CHANNELS_KEY, next)
}

/** Forgets the recently watched channels. */
export function clearRecentChannels(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(RECENT_CHANNELS_KEY)
  } catch {
    // ignore
  }
}
