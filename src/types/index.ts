/**
 * Core domain types for the TV.Pro IPTV player.
 */

/**
 * One way of playing a channel.
 *
 * A channel is not tied to a single URL. Providers publish the same channel
 * on several servers — an HD rendition, an SD fallback, a second CDN — and
 * the server that works from one viewer's connection is often the one that
 * fails from another's. Holding them as a list lets the player try the next
 * one when the first refuses to play.
 */
export interface StreamSource {
  /** The absolute URL of this stream. */
  url: string
  /** The label shown on the server picker, e.g. "Server 1 - HD". */
  label: string
  /**
   * How this particular stream is routed.
   *
   * `null` means "follow the global proxy setting". A provider that only
   * works through the proxy can say so here even when the rest of the app is
   * set to direct.
   */
  proxyMode?: ProxyMode | null
  /**
   * The `Referer` header the origin expects, when it expects one.
   *
   * Empty when the stream needs no referer.
   */
  referer?: string
  /**
   * Extra headers the origin expects.
   *
   * Empty when the stream needs none. The player sends these with the
   * manifest request only — hls.js fetches the segments itself, and cannot
   * carry custom headers on them.
   */
  headers?: Record<string, string>
  /** Position in the server list. Lower comes first. */
  order: number
}

/** A single playable channel parsed out of an M3U/M3U8 playlist. */
export interface Channel {
  /** Stable identity: `tvg-id` when present, otherwise a deterministic slug of name+url. */
  id: string
  /** Display name of the channel. */
  name: string
  /**
   * The primary stream URL (the line following the `#EXTINF` entry).
   *
   * Always kept in step with `sources[0].url`, so code that only ever plays
   * the primary URL — the EPG lookup, the copy button, the status probe —
   * stays correct without having to know about the server list.
   */
  url: string
  /**
   * Every server that plays this channel, best first.
   *
   * Absent when the channel has only one URL, which is the common case. When
   * present it holds at least one entry, and `sources[0].url` equals `url`.
   */
  sources?: StreamSource[]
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
  /**
   * The proxy endpoint this playlist prefers.
   *
   * When set, the playlist's streams are routed through that endpoint
   * instead of the globally active one. `null` means "follow the global
   * selection".
   */
  proxyId: string | null
  /**
   * The XMLTV guide URL for this playlist.
   *
   * Optional — most playlists never have one. Added after the first release,
   * so entries written by an older build simply do not have it.
   */
  epgUrl?: string
  /**
   * Epoch ms of the last successful *playlist* refresh.
   *
   * Distinct from `addedAt`, which is when the entry was first added and is
   * deliberately preserved across refreshes.
   */
  lastLoadedAt?: number
}

/** A single programme from an XMLTV guide. */
export interface EpgProgramme {
  /** The `channel` attribute of the `<programme>` element — the XMLTV channel id. */
  channelId: string
  /** The programme title, entity-decoded. */
  title: string
  /** The programme subtitle, entity-decoded. Empty when the guide has none. */
  subtitle: string
  /** The programme description, entity-decoded. Empty when the guide has none. */
  description: string
  /** The programme category, entity-decoded. Empty when the guide has none. */
  category: string
  /** Start time, epoch ms. */
  start: number
  /** Stop time, epoch ms. */
  stop: number
  /** The start timestamp as the guide wrote it, e.g. `20261213120000 +0000`. */
  startRaw: string
  /** The stop timestamp as the guide wrote it. */
  stopRaw: string
}

/** A channel declared in an XMLTV guide. */
export interface EpgChannel {
  /** The `id` attribute of the `<channel>` element. */
  id: string
  /** The channel's display name, entity-decoded. */
  name: string
}

/** The outcome of parsing an XMLTV guide. */
export interface ParsedEpg {
  /** Every programme, in document order. */
  programmes: EpgProgramme[]
  /** Every channel declared in the guide, keyed by its raw id. */
  channels: Map<string, EpgChannel>
  /** Number of `<programme>` elements encountered, including ones we skipped. */
  totalEntries: number
  /** Non-fatal problems encountered while parsing. */
  warnings: string[]
}

/**
 * The guide entry for one channel: what is on now and what follows.
 *
 * `isGap` is true when `now` has not started yet — the guide has a hole where
 * the programme should be, so the panel labels it "Coming up" rather than
 * claiming something is playing.
 */
export interface EpgNowNext {
  /** The programme airing right now, or the one about to start. */
  now: EpgProgramme | null
  /** The programme that follows the one on now. */
  next: EpgProgramme | null
  /** True when `now` has not started yet — the guide has a gap. */
  isGap: boolean
}

/** Lifecycle of an EPG fetch and parse. */
export type EpgStatus = 'idle' | 'loading' | 'ready' | 'error'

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
 * A CORS proxy the app can route requests through.
 *
 * The app ships with two — the deployed Cloudflare Worker and a local Node
 * proxy — but the user can add, edit and remove their own from the settings
 * modal.
 */
export interface ProxyEndpoint {
  /** Stable identifier, used to reference the endpoint from a playlist. */
  id: string
  /** Display name, e.g. "Cloud Proxy". */
  label: string
  /**
   * The proxy base URL.
   *
   * The target is appended as a `?url=` query parameter, so the base should
   * be the proxy's root (e.g. `https://tv-pro.dipraj-mitra123.workers.dev`).
   */
  url: string
  /** Short note shown under the endpoint in the settings list. */
  description: string
}

/**
 * The persisted proxy configuration.
 *
 * `activeId` names the endpoint used when a playlist does not pick its own.
 */
export interface ProxySettings {
  /** Every configured endpoint, in display order. */
  endpoints: ProxyEndpoint[]
  /** The id of the globally selected endpoint. */
  activeId: string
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
