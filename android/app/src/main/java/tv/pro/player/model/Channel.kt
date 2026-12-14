package tv.pro.player.model

import kotlinx.serialization.Serializable

/**
 * Core domain types for the TV.Pro Android player.
 *
 * These mirror the web app's `src/types/index.ts` exactly. The two
 * implementations have to agree on the shape of a channel, because the
 * shared store — the Cloudflare Worker's KV — is written by the web admin
 * dashboard and read by this app.
 */

/**
 * How the player decides whether to route a stream through the CORS proxy.
 *
 * - `auto`   — try the direct URL first, fall back to the proxy on failure
 * - `proxy`  — always use the proxy
 * - `direct` — never use the proxy
 */
@Serializable
enum class ProxyMode(val label: String) {
    AUTO("Auto"),
    PROXY("Force Proxy"),
    DIRECT("Direct"),
    ;

    companion object {
        /** Parses a stored mode, falling back to `auto` for anything unknown. */
        fun from(value: String?): ProxyMode =
            entries.firstOrNull { it.name.lowercase() == value?.lowercase() } ?: AUTO
    }
}

/**
 * One way of playing a channel.
 *
 * A channel is not tied to a single URL. Providers publish the same channel
 * on several servers — an HD rendition, an SD fallback, a second CDN — and
 * the server that works from one viewer's connection is often the one that
 * fails from another's. Holding them as a list lets the player try the next
 * one when the first refuses to play.
 */
@Serializable
data class StreamSource(
    /** The absolute URL of this stream. */
    val url: String,
    /** The label shown on the server picker, e.g. "Server 1 - HD". */
    val label: String,
    /**
     * How this particular stream is routed.
     *
     * `null` means "follow the global proxy setting". A provider that only
     * works through the proxy can say so here even when the rest of the app is
     * set to direct.
     */
    val proxyMode: ProxyMode? = null,
    /**
     * The `Referer` header the origin expects, when it expects one.
     */
    val referer: String = "",
    /**
     * Extra headers the origin expects.
     */
    val headers: Map<String, String> = emptyMap(),
    /** Position in the server list. Lower comes first. */
    val order: Int = 0,
)

/** A single playable channel parsed out of an M3U/M3U8 playlist. */
@Serializable
data class Channel(
    /** Stable identity: `tvg-id` when present, otherwise a deterministic slug of name+url. */
    val id: String,
    /** Display name of the channel. */
    val name: String,
    /**
     * The primary stream URL.
     *
     * Always kept in step with `sources[0].url`.
     */
    val url: String,
    /**
     * Every server that plays this channel, best first.
     */
    val sources: List<StreamSource>? = null,
    /** Absolute or relative artwork URL from `tvg-logo`. Empty when omitted. */
    val logo: String = "",
    /** Category from `group-title`. Empty string when omitted. */
    val group: String = "",
    /** Original `tvg-id` attribute value, if any. */
    val tvgId: String = "",
    /** Extra `tvg-*` attributes preserved verbatim. */
    val attributes: Map<String, String> = emptyMap(),
)

/** Result of parsing a playlist file. */
data class ParsedPlaylist(
    val channels: List<Channel>,
    /** Number of `#EXTINF` entries encountered, including ones we could not fully parse. */
    val totalEntries: Int,
    /** Non-fatal problems encountered while parsing. */
    val warnings: List<String>,
)

/** A playlist source the user has added, persisted on the device. */
@Serializable
data class PlaylistSource(
    val id: String,
    val label: String,
    val url: String,
    /** Epoch ms of last successful load. */
    val addedAt: Long,
    /**
     * The proxy endpoint this playlist prefers.
     *
     * `null` means "follow the global selection".
     */
    val proxyId: String? = null,
    /** The XMLTV guide URL for this playlist. */
    val epgUrl: String? = null,
    /** Epoch ms of the last successful *playlist* refresh. */
    val lastLoadedAt: Long? = null,
)

/** A CORS proxy the app can route requests through. */
@Serializable
data class ProxyEndpoint(
    /** Stable identifier, used to reference the endpoint from a playlist. */
    val id: String,
    /** Display name, e.g. "Cloud Proxy". */
    val label: String,
    /**
     * The proxy base URL.
     *
     * The target is appended as a `?url=` query parameter, so the base should
     * be the proxy's root.
     */
    val url: String,
    /** Short note shown under the endpoint in the settings list. */
    val description: String = "",
)

/** The persisted proxy configuration. */
@Serializable
data class ProxySettings(
    /** Every configured endpoint, in display order. */
    val endpoints: List<ProxyEndpoint>,
    /** The id of the globally selected endpoint. */
    val activeId: String,
)

/**
 * The result of a stream availability probe.
 */
enum class ChannelStatus {
    UNKNOWN,
    CHECKING,
    ONLINE,
    OFFLINE,
}

/** Machine-readable playback failure reasons surfaced in the player's error state. */
enum class PlaybackErrorKind {
    NETWORK,
    MANIFEST,
    MIXED_CONTENT,
    UNSUPPORTED,
    DECODE,
    UNKNOWN,
}

/** A playback failure, ready to be shown. */
data class PlaybackError(
    val kind: PlaybackErrorKind,
    val title: String,
    val message: String,
    /** Longer guidance shown under the message. */
    val hint: String? = null,
)

/** The live-edge state of the currently playing stream. */
data class LiveStatus(
    /** True when the playlist is live (no `#EXT-X-ENDLIST` was seen). */
    val isLive: Boolean = false,
    /** Whole seconds behind the live edge. */
    val latencySeconds: Int = 0,
    /** True when the viewer has fallen behind the live edge. */
    val isBehind: Boolean = false,
    /** The threshold beyond which the badge turns gray. */
    val threshold: Int = 12,
)
