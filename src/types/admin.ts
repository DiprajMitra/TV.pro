/**
 * Domain types for the hidden admin dashboard.
 *
 * These describe the *curated* content the admin maintains — the playlists
 * everyone should see, and the one-off streams (live matches, a channel that
 * only exists on one provider) that are added by hand.
 *
 * They are deliberately separate from the user-facing `PlaylistSource` in
 * `./index`: that one is a personal, device-local list the viewer curates for
 * themselves, while this one is a published list that is meant to reach every
 * visitor of the player.
 */

import type { SportsConfig } from './sports'
import { emptySportsConfig } from './sports'

/**
 * How a curated playlist's streams are routed.
 *
 * Mirrors the player-wide `ProxyMode`, but it is stored per playlist so one
 * provider can need the proxy while another does not.
 */
export type AdminProxyMode = 'auto' | 'proxy' | 'direct'

/** Human-readable labels for each admin proxy mode. */
export const ADMIN_PROXY_MODE_LABELS: Record<AdminProxyMode, string> = {
  auto: 'Auto',
  proxy: 'Cloudflare Proxy',
  direct: 'Direct',
}

/**
 * The admin proxy modes, as a list.
 *
 * A list rather than the keys of the label record, so a `<select>` can map
 * over them without repeating the mode list in every place that offers the
 * choice.
 */
export const ADMIN_PROXY_MODES: AdminProxyMode[] = ['auto', 'proxy', 'direct']

/** A curated remote M3U playlist. */
export interface AdminPlaylist {
  /** Stable identifier, used as the React key and in the sync payload. */
  id: string
  /** The name the admin gives it, e.g. "Football". */
  name: string
  /** The absolute URL of the `.m3u` file. */
  url: string
  /** How this playlist's streams are routed by default. */
  proxyMode: AdminProxyMode
  /**
   * Whether the playlist is published to the player.
   *
   * A hidden playlist stays in the dashboard but is not loaded for visitors —
   * which is how a half-finished or broken provider is parked.
   */
  active: boolean
  /** Position in the published list. Lower comes first. */
  order: number
  /** Epoch ms of the last time the admin parsed this playlist successfully. */
  lastCheckedAt?: number
  /** How many channels the last parse check found. */
  lastChannelCount?: number
}

/** A hand-added single stream — a live match, or a channel with no playlist. */
export interface AdminChannel {
  /** Stable identifier. */
  id: string
  /** The display title, e.g. "Arsenal vs Chelsea". */
  title: string
  /** The absolute URL of the `.m3u8` stream. */
  url: string
  /** The artwork URL. Optional — a lettered placeholder is used without it. */
  logo: string
  /** The category the channel is filed under, e.g. "Football" or "BDIX". */
  category: string
  /**
   * Whether the channel is pinned to the top of the sidebar.
   *
   * Featured channels are shown first, under their own group, so a live match
   * is never buried under two thousand playlist entries.
   */
  featured: boolean
  /** Position in the list. Lower comes first. */
  order: number
  /** Epoch ms of the last time the admin tested this stream successfully. */
  lastTestedAt?: number
}

/** The group the featured channels are pinned under in the sidebar. */
export const FEATURED_GROUP = 'Featured / Live Matches'

/** The whole curated dataset, as published to the player. */
export interface AdminState {
  /** Curated playlists, in display order. */
  playlists: AdminPlaylist[]
  /** Hand-added streams, in display order. */
  channels: AdminChannel[]
  /**
   * The Sports Hub configuration.
   *
   * Optional, because it was added after the first release — a dataset
   * written by an older build simply does not have it, and the dashboard
   * treats that as "no sports section configured" rather than an error.
   */
  sports?: SportsConfig
  /** Epoch ms of the last change to any list. */
  updatedAt: number
}

/** The empty dataset — what a fresh install holds. */
export function emptyAdminState(): AdminState {
  return { playlists: [], channels: [], sports: emptySportsConfig(), updatedAt: 0 }
}

/**
 * How the dashboard talks to the shared Cloudflare store.
 *
 * The sync adapter is optional: with nothing configured the dashboard works
 * purely against `localStorage`, which is enough for a single-device setup.
 */
export interface AdminSyncConfig {
  /** The base URL of the worker that holds the KV store. */
  endpoint: string
  /**
   * The bearer token the worker expects.
   *
   * Never stored in `localStorage` — it is kept in `sessionStorage` so it
   * disappears when the tab does.
   */
  token: string
}

/** A snapshot of the shared store, as returned by the worker. */
export interface SyncSnapshot {
  /** The stored dataset. */
  state: AdminState
  /** Epoch ms of the store's own last write. */
  updatedAt: number
}
