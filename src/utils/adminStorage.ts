/**
 * The admin data layer.
 *
 * Two stores sit behind one interface:
 *
 * 1. **Local** (`localStorage`) — the default. It works out of the box, needs
 *    no server, and is what a single-device setup uses.
 * 2. **Shared** (a Cloudflare Worker backed by KV) — optional. When a sync
 *    endpoint and token are configured, the dashboard publishes its dataset to
 *    the worker and every visitor of the player reads it from there, so a
 *    curated list reaches any device.
 *
 * The player never needs the token: the published dataset is readable without
 * one, and only writing requires it. That is what lets `/` work for everyone
 * while `/admin` stays closed.
 *
 * The module is deliberately free of React so it can be imported by plain
 * Node scripts (the verification suite does exactly that).
 */

import type {
  AdminChannel,
  AdminPlaylist,
  AdminProxyMode,
  AdminState,
  AdminSyncConfig,
  SyncSnapshot,
} from '../types/admin'
import { emptyAdminState } from '../types/admin'
import type { SportsConfig } from '../types/sports'
import { emptySportsConfig } from '../types/sports'
import { normalizeSportsConfig } from './sportsStorage'

/** The localStorage key holding the curated dataset. */
const ADMIN_STATE_KEY = 'tvpro.admin.state.v1'

/**
 * The localStorage key holding the sync endpoint URL.
 *
 * The endpoint is not a secret — only the token is — so it lives in
 * `localStorage` rather than `sessionStorage`: the player has to be able to
 * find the shared store, and a build with no environment variable set gets
 * its endpoint from here.
 */
const ADMIN_SYNC_ENDPOINT_KEY = 'tvpro.admin.syncEndpoint.v1'

/** The sessionStorage key holding the sync bearer token. */
const ADMIN_SYNC_TOKEN_KEY = 'tvpro.admin.syncToken.v1'

/** How long a network request to the sync endpoint may take. */
const SYNC_TIMEOUT_MS = 15_000

/**
 * A stable identifier for a new entry.
 *
 * The timestamp keeps two entries added in the same millisecond apart, and
 * the random suffix keeps them apart across two devices that add at once.
 */
function newId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8)
  return `${prefix}-${Date.now().toString(36)}-${random}`
}

/**
 * Reads a JSON value from `localStorage`.
 *
 * Storage can be unavailable (private mode, a full quota), so every read
 * degrades to the fallback rather than throwing.
 */
function readLocal<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** Writes a JSON value to `localStorage`, ignoring quota and privacy errors. */
function writeLocal(key: string, value: unknown): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage is a convenience here, not a correctness requirement.
  }
}

/**
 * Normalises a raw proxy mode.
 *
 * An unknown value falls back to `auto` rather than being rejected, so a
 * hand-edited backup file still loads.
 */
function normalizeProxyMode(value: unknown): AdminProxyMode {
  return value === 'proxy' || value === 'direct' || value === 'auto' ? value : 'auto'
}

/**
 * Normalises one playlist entry.
 *
 * The id, name and url are required — an entry without them cannot be
 * published — so it is dropped when it lacks any of them.
 */
function normalizePlaylist(entry: unknown): AdminPlaylist | null {
  if (typeof entry !== 'object' || entry === null) return null

  const candidate = entry as Partial<AdminPlaylist>
  if (typeof candidate.id !== 'string' || !candidate.id) return null
  if (typeof candidate.url !== 'string' || !candidate.url.trim()) return null

  return {
    id: candidate.id,
    name:
      typeof candidate.name === 'string' && candidate.name.trim()
        ? candidate.name.trim()
        : candidate.url,
    url: candidate.url.trim(),
    proxyMode: normalizeProxyMode(candidate.proxyMode),
    active: candidate.active !== false,
    order: typeof candidate.order === 'number' ? candidate.order : 0,
    lastCheckedAt:
      typeof candidate.lastCheckedAt === 'number' ? candidate.lastCheckedAt : undefined,
    lastChannelCount:
      typeof candidate.lastChannelCount === 'number' ? candidate.lastChannelCount : undefined,
  }
}

/**
 * Normalises one channel entry.
 *
 * The id, title and url are required for the same reason as the playlist's.
 */
function normalizeChannel(entry: unknown): AdminChannel | null {
  if (typeof entry !== 'object' || entry === null) return null

  const candidate = entry as Partial<AdminChannel>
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
    category:
      typeof candidate.category === 'string' && candidate.category.trim()
        ? candidate.category.trim()
        : 'Featured',
    featured: candidate.featured !== false,
    order: typeof candidate.order === 'number' ? candidate.order : 0,
    lastTestedAt:
      typeof candidate.lastTestedAt === 'number' ? candidate.lastTestedAt : undefined,
  }
}

/**
 * Normalises a whole dataset.
 *
 * Used for everything that comes from outside this module — `localStorage`,
 * an imported backup file, and the shared store — so a malformed payload can
 * never crash the player.
 */
function normalizeAdminState(value: unknown): AdminState {
  if (typeof value !== 'object' || value === null) return emptyAdminState()

  const candidate = value as Partial<AdminState>
  const playlists = Array.isArray(candidate.playlists)
    ? candidate.playlists
        .map(normalizePlaylist)
        .filter((entry): entry is AdminPlaylist => entry !== null)
    : []
  const channels = Array.isArray(candidate.channels)
    ? candidate.channels
        .map(normalizeChannel)
        .filter((entry): entry is AdminChannel => entry !== null)
    : []

  // The sports section was added after the first release, so a dataset
  // written by an older build has no `sports` key. That is an empty
  // configuration rather than an error — the player must not break on it.
  const sports: SportsConfig = candidate.sports
    ? normalizeSportsConfig(candidate.sports)
    : emptySportsConfig()

  return {
    playlists: playlists.sort((a, b) => a.order - b.order),
    channels: channels.sort((a, b) => a.order - b.order),
    sports,
    updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : 0,
  }
}

/**
 * The curated dataset held in this browser.
 *
 * Empty when nothing has been stored yet — which is the correct state for a
 * fresh install, not an error.
 */
export function loadAdminState(): AdminState {
  return normalizeAdminState(readLocal<unknown>(ADMIN_STATE_KEY, null))
}

/** Persists the curated dataset in this browser. */
export function saveAdminState(state: AdminState): void {
  writeLocal(ADMIN_STATE_KEY, state)
}

/**
 * The dataset as a downloadable JSON document.
 *
 * The shape is the state itself, so an exported file can be imported straight
 * back without a wrapper.
 */
export function exportAdminState(state: AdminState): string {
  return JSON.stringify(state, null, 2)
}

/**
 * Reads a dataset out of an exported JSON document.
 *
 * Returns null when the document is not valid JSON or does not describe a
 * dataset — the caller shows the message, this function stays pure.
 */
export function parseAdminBackup(raw: string): AdminState | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null) return null

    const candidate = parsed as Partial<AdminState>
    // A backup with neither list is not a backup.
    if (!Array.isArray(candidate.playlists) && !Array.isArray(candidate.channels)) return null

    return normalizeAdminState(candidate)
  } catch {
    return null
  }
}

/**
 * Adds a playlist to the dataset.
 *
 * The new entry goes to the end of the list, so the admin's ordering is not
 * disturbed by an addition.
 */
export function addAdminPlaylist(
  state: AdminState,
  playlist: Omit<AdminPlaylist, 'id' | 'order'>,
): AdminState {
  const order = state.playlists.reduce((max, entry) => Math.max(max, entry.order), -1) + 1

  return {
    ...state,
    playlists: [...state.playlists, { ...playlist, id: newId('apl'), order }],
    updatedAt: Date.now(),
  }
}

/** Replaces one playlist with an edited copy. */
export function updateAdminPlaylist(
  state: AdminState,
  id: string,
  changes: Partial<Omit<AdminPlaylist, 'id'>>,
): AdminState {
  return {
    ...state,
    playlists: state.playlists.map((playlist) =>
      playlist.id === id ? { ...playlist, ...changes } : playlist,
    ),
    updatedAt: Date.now(),
  }
}

/** Removes one playlist. */
export function removeAdminPlaylist(state: AdminState, id: string): AdminState {
  return {
    ...state,
    playlists: state.playlists.filter((playlist) => playlist.id !== id),
    updatedAt: Date.now(),
  }
}

/**
 * Moves a playlist by `offset` places in the list.
 *
 * The whole array is rebuilt with the moved entry's `order` rewritten, so the
 * order stays a dense 0..n-1 sequence rather than drifting.
 */
export function moveAdminPlaylist(state: AdminState, id: string, offset: number): AdminState {
  const index = state.playlists.findIndex((playlist) => playlist.id === id)
  if (index === -1) return state

  const target = index + offset
  if (target < 0 || target >= state.playlists.length) return state

  const next = [...state.playlists]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)

  return {
    ...state,
    playlists: next.map((playlist, position) => ({ ...playlist, order: position })),
    updatedAt: Date.now(),
  }
}

/** Adds a hand-entered stream to the dataset. */
export function addAdminChannel(
  state: AdminState,
  channel: Omit<AdminChannel, 'id' | 'order'>,
): AdminState {
  const order = state.channels.reduce((max, entry) => Math.max(max, entry.order), -1) + 1

  return {
    ...state,
    channels: [...state.channels, { ...channel, id: newId('ach'), order }],
    updatedAt: Date.now(),
  }
}

/** Replaces one channel with an edited copy. */
export function updateAdminChannel(
  state: AdminState,
  id: string,
  changes: Partial<Omit<AdminChannel, 'id'>>,
): AdminState {
  return {
    ...state,
    channels: state.channels.map((channel) =>
      channel.id === id ? { ...channel, ...changes } : channel,
    ),
    updatedAt: Date.now(),
  }
}

/** Removes one channel. */
export function removeAdminChannel(state: AdminState, id: string): AdminState {
  return {
    ...state,
    channels: state.channels.filter((channel) => channel.id !== id),
    updatedAt: Date.now(),
  }
}

/** Moves a channel by `offset` places in the list. */
export function moveAdminChannel(state: AdminState, id: string, offset: number): AdminState {
  const index = state.channels.findIndex((channel) => channel.id === id)
  if (index === -1) return state

  const target = index + offset
  if (target < 0 || target >= state.channels.length) return state

  const next = [...state.channels]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)

  return {
    ...state,
    channels: next.map((channel, position) => ({ ...channel, order: position })),
    updatedAt: Date.now(),
  }
}

/**
 * The playlists that are published to the player.
 *
 * Hidden playlists are excluded — that is what the toggle means.
 */
export function activePlaylists(state: AdminState): AdminPlaylist[] {
  return state.playlists.filter((playlist) => playlist.active)
}

/**
 * The hand-added streams that are published to the player.
 *
 * Only the featured ones are published: an unpublished custom channel is
 * parked in the dashboard without reaching the sidebar.
 */
export function publishedChannels(state: AdminState): AdminChannel[] {
  return state.channels.filter((channel) => channel.featured)
}

/* -------------------------------------------------------------------------- */
/* Shared store (Cloudflare Worker + KV)                                     */
/* -------------------------------------------------------------------------- */

/**
 * The shared-store endpoint, as configured at build time.
 *
 * The player on another device has no session to read an endpoint from, so
 * the endpoint has to come from the build. When it is set, every visitor
 * reads the published dataset from the shared store.
 */
function buildTimeSyncEndpoint(): string {
  const value = import.meta.env.VITE_ADMIN_SYNC_ENDPOINT
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Reads the sync endpoint.
 *
 * The build-time value wins: it is the endpoint every device is expected to
 * share. The session value is the fallback, for a dashboard configured by
 * hand on a build that has no environment variable.
 */
export function loadSyncEndpoint(): string {
  const configured = buildTimeSyncEndpoint()
  if (configured) return configured

  if (typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(ADMIN_SYNC_ENDPOINT_KEY) ?? ''
  } catch {
    return ''
  }
}

/** Persists the sync endpoint in `localStorage`. */
export function saveSyncEndpoint(endpoint: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ADMIN_SYNC_ENDPOINT_KEY, endpoint.trim())
  } catch {
    // ignore
  }
}

/**
 * Reads the sync bearer token.
 *
 * The token is remembered in `localStorage`, with `sessionStorage` read as a
 * fallback so a token set by an older build is not lost.
 *
 * It was session-only before, which meant the admin had to retype it after
 * every tab close — and a dashboard that cannot publish is a dashboard whose
 * playlists reach nobody. The token's scope is "publish to the shared store
 * of this one worker", and the admin password is already kept the same way.
 */
export function loadSyncToken(): string {
  if (typeof window === 'undefined') return ''
  try {
    return (
      window.localStorage.getItem(ADMIN_SYNC_TOKEN_KEY) ??
      window.sessionStorage.getItem(ADMIN_SYNC_TOKEN_KEY) ??
      ''
    )
  } catch {
    return ''
  }
}

/** Remembers the sync bearer token. */
export function saveSyncToken(token: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ADMIN_SYNC_TOKEN_KEY, token.trim())
    // The session copy is now redundant, and leaving it behind would mean a
    // cleared token still read back from the fallback.
    window.sessionStorage.removeItem(ADMIN_SYNC_TOKEN_KEY)
  } catch {
    // ignore
  }
}

/** Forgets the sync configuration entirely. */
export function clearSyncConfig(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(ADMIN_SYNC_ENDPOINT_KEY)
    window.localStorage.removeItem(ADMIN_SYNC_TOKEN_KEY)
    window.sessionStorage.removeItem(ADMIN_SYNC_TOKEN_KEY)
  } catch {
    // ignore
  }
}

/** The path of the dataset on the sync endpoint. */
const SYNC_PATH = '/api/admin/state'

/**
 * Builds the absolute URL of the dataset on a sync endpoint.
 *
 * The endpoint may be given with or without a trailing slash, and may already
 * point at the dataset itself — both are handled, so pasting either form works.
 */
function syncStateUrl(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  if (trimmed.endsWith(SYNC_PATH)) return trimmed
  return `${trimmed}${SYNC_PATH}`
}

/**
 * Fetches a request against the sync endpoint with a timeout.
 *
 * The timeout matters because a worker that is asleep or unreachable would
 * otherwise leave the dashboard spinning forever.
 */
async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs = SYNC_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Reads the published dataset from the shared store.
 *
 * The read needs no token: the player reads it too, and it must work for
 * every visitor.
 *
 * Returns null when the endpoint is unreachable or has no dataset yet.
 */
export async function fetchPublishedState(
  endpoint: string,
): Promise<AdminState | null> {
  const url = syncStateUrl(endpoint)
  if (!url) return null

  try {
    const response = await fetchWithTimeout(url, { method: 'GET' })
    if (!response.ok) return null

    const payload = (await response.json()) as Partial<SyncSnapshot> & Partial<AdminState>
    // The worker returns `{ state, updatedAt }`; a bare dataset also works.
    const source = payload.state ?? payload
    return normalizeAdminState(source)
  } catch {
    return null
  }
}

/**
 * Publishes the dataset to the shared store.
 *
 * The bearer token is required — without it the worker refuses the write.
 *
 * Returns null on success and an error message on failure, so the caller can
 * show what went wrong without this module knowing about the UI.
 */
export async function publishAdminState(
  config: AdminSyncConfig,
  state: AdminState,
): Promise<string | null> {
  const url = syncStateUrl(config.endpoint)
  if (!url) return 'No sync endpoint is configured.'

  try {
    const response = await fetchWithTimeout(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token}`,
      },
      body: JSON.stringify(state),
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return 'The sync endpoint rejected the admin token.'
      }
      return `The sync endpoint responded with ${response.status} ${response.statusText}.`
    }

    return null
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return 'The sync endpoint did not respond in time.'
    }
    return error instanceof Error ? error.message : 'Could not reach the sync endpoint.'
  }
}
