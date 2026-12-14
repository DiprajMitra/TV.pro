package tv.pro.player.model

/**
 * How a curated playlist's streams are routed.
 */
enum class AdminProxyMode(val label: String) {
    AUTO("Auto"),
    PROXY("Cloudflare Proxy"),
    DIRECT("Direct"),
    ;

    companion object {
        fun from(value: String?): AdminProxyMode =
            entries.firstOrNull { it.name.lowercase() == value?.lowercase() } ?: AUTO
    }
}

/** A curated remote M3U playlist. */
data class AdminPlaylist(
    /** Stable identifier, used as the key and in the sync payload. */
    val id: String,
    /** The name the admin gives it, e.g. "Football". */
    val name: String,
    /** The absolute URL of the `.m3u` file. */
    val url: String,
    /** How this playlist's streams are routed by default. */
    val proxyMode: AdminProxyMode = AdminProxyMode.AUTO,
    /**
     * Whether the playlist is published to the player.
     *
     * A hidden playlist stays in the dashboard but is not loaded for visitors.
     */
    val active: Boolean = true,
    /** Position in the published list. Lower comes first. */
    val order: Int = 0,
    /** Epoch ms of the last time the admin parsed this playlist successfully. */
    val lastCheckedAt: Long? = null,
    /** How many channels the last parse check found. */
    val lastChannelCount: Int? = null,
)

/** A hand-added single stream — a live match, or a channel with no playlist. */
data class AdminChannel(
    /** Stable identifier. */
    val id: String,
    /** The display title, e.g. "Arsenal vs Chelsea". */
    val title: String,
    /** The absolute URL of the `.m3u8` stream. */
    val url: String,
    /** The artwork URL. */
    val logo: String = "",
    /** The category the channel is filed under. */
    val category: String = "",
    /**
     * Whether the channel is pinned to the top of the list.
     *
     * Featured channels are shown first, under their own group, so a live
     * match is never buried under two thousand playlist entries.
     */
    val featured: Boolean = false,
    /** Position in the list. Lower comes first. */
    val order: Int = 0,
    /** Epoch ms of the last time the admin tested this stream successfully. */
    val lastTestedAt: Long? = null,
)

/** A curated sports playlist, published by the admin. */
data class SportsPlaylistEntry(
    val id: String,
    val name: String,
    val url: String,
    val proxyMode: AdminProxyMode = AdminProxyMode.AUTO,
    val active: Boolean = true,
    val order: Int = 0,
    val lastChannelCount: Int? = null,
)

/** A hand-tagged sports channel, published by the admin. */
data class SportsChannelEntry(
    val id: String,
    val title: String,
    val url: String,
    val logo: String = "",
    val sport: String = "",
    val league: String = "",
    val proxyMode: AdminProxyMode = AdminProxyMode.AUTO,
    val active: Boolean = true,
    val order: Int = 0,
)

/** A stream server attached to a match. */
data class FeaturedMatchLink(
    val id: String,
    val matchId: String,
    val label: String,
    val url: String,
    val proxyMode: AdminProxyMode = AdminProxyMode.AUTO,
    val order: Int = 0,
)

/** The whole curated dataset, as published to the player. */
data class AdminState(
    /** Curated playlists, in display order. */
    val playlists: List<AdminPlaylist> = emptyList(),
    /** Hand-added streams, in display order. */
    val channels: List<AdminChannel> = emptyList(),
    /** The Sports Hub configuration. */
    val sports: SportsConfig = SportsConfig(),
    /** Epoch ms of the last change to any list. */
    val updatedAt: Long = 0,
)

/** The Sports Hub configuration. */
data class SportsConfig(
    val playlists: List<SportsPlaylistEntry> = emptyList(),
    val channels: List<SportsChannelEntry> = emptyList(),
    val matchLinks: List<FeaturedMatchLink> = emptyList(),
    val showAllChannelsOnMatchCards: Boolean = false,
)

/** The group the featured channels are pinned under. */
const val FEATURED_GROUP = "Featured / Live Matches"
