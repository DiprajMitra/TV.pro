/**
 * Core domain types for the TV.Pro IPTV player.
 */

/** A single playable channel parsed out of an M3U/M3U8 playlist. */
export interface Channel {
  /** Stable identity: `tvg-id` when present, otherwise a deterministic slug of name+url. */
  id: string
  /** Display name of the channel. */
  name: string
  /** Stream URL (the line following the `#EXTINF` entry). */
  url: string
  /** Absolute or relative artwork URL from `tvg-logo`. Empty when the playlist omitted it. */
  logo: string
  /** Category from `group-title`. Empty string when the playlist omitted it. */
  group: string
  /** Original `tvg-id` attribute value, if any. */
  tvgId: string
  /** Extra `tvg-*` attributes preserved verbatim (e.g. `tvg-language`, `tvg-country`). */
  attributes: Record<string, string>
}

/** Result of parsing a playlist file. */
export interface ParsedPlaylist {
  channels: Channel[]
  /** Number of `#EXTINF` entries encountered, including ones we could not fully parse. */
  totalEntries: number
  /** Non-fatal problems encountered while parsing (skipped entries, malformed lines). */
  warnings: string[]
}

/** A playlist source the user has added, persisted in localStorage. */
export interface PlaylistSource {
  id: string
  label: string
  url: string
  /** Epoch ms of last successful load. */
  addedAt: number
}

/** Lifecycle of a playlist fetch. */
export type PlaylistStatus = 'idle' | 'loading' | 'ready' | 'error'

/** Machine-readable playback failure reasons surfaced in the player's error state. */
export type PlaybackErrorKind =
  | 'network'
  | 'manifest'
  | 'mixed-content'
  | 'unsupported'
  | 'decode'
  | 'unknown'

export interface PlaybackError {
  kind: PlaybackErrorKind
  title: string
  message: string
  /** Longer guidance shown under the message — e.g. CORS or Mixed Content hints. */
  hint?: string
}

/** A selectable HLS quality level surfaced by the quality menu. */
export interface QualityLevel {
  /** Level index reported by hls.js. `-1` means "Auto". */
  id: number
  label: string
  /** Vertical resolution in pixels, when the manifest declares one. */
  height?: number
  /** Bitrate in bits per second, when the manifest declares one. */
  bitrate?: number
}

/**
 * How the player decides whether to route a stream through the CORS proxy.
 *
 * - `auto`   — try the direct URL first, fall back to the proxy on failure
 * - `proxy`  — always use the proxy
 * - `direct` — never use the proxy
 */
export type ProxyMode = 'auto' | 'proxy' | 'direct'

/** The route actually used for the current stream attempt. */
export type PlaybackRoute = 'direct' | 'proxy'

/** Human-readable labels for each proxy mode. */
export const PROXY_MODE_LABELS: Record<ProxyMode, string> = {
  auto: 'Auto',
  proxy: 'Force Proxy',
  direct: 'Direct',
}

/**
 * The result of a stream availability probe.
 *
 * - `unknown`  — not probed yet (no dot is rendered for this state)
 * - `checking` — a probe is in flight
 * - `online`   — the origin responded successfully
 * - `offline`  — the origin failed, timed out, or refused the connection
 */
export type ChannelStatus = 'unknown' | 'checking' | 'online' | 'offline'

/**
 * The live-edge state of the currently playing stream.
 *
 * Only meaningful for HLS streams played through hls.js — the browser exposes
 * no live-edge API for the native Safari/iOS path.
 */
export interface LiveStatus {
  /** True when the playlist is live (no `#EXT-X-ENDLIST` was seen). */
  isLive: boolean
  /** Whole seconds behind the live edge. */
  latencySeconds: number
  /** True when the viewer has fallen behind the live edge. */
  isBehind: boolean
  /** The threshold beyond which the badge turns gray. */
  threshold: number
}
