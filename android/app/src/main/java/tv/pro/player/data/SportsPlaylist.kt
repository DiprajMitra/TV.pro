package tv.pro.player.data

import tv.pro.player.model.Channel
import tv.pro.player.model.ParsedPlaylist

/**
 * The iptv-org sports playlist.
 *
 * iptv-org publishes a per-category playlist as well as the whole catalogue,
 * and both are worth having:
 *
 * - `categories/sports.m3u` holds the sports channels on their own, at
 *   around 127 KB. The sports channels in it are exactly the sports channels
 *   in the aggregate catalogue, so it is the cheap way to load the sports
 *   lineup.
 * - `index.m3u` is the whole catalogue: around 2.6 MB, and it holds every
 *   category the app can filter by.
 *
 * The category file is the default, because this is a sports-first app and
 * the sports file is a twentieth of the size for exactly the same channels.
 *
 * A port of the web app's `src/utils/sportsPlaylist.ts`.
 */
object SportsPlaylist {

    /** The sports category file — the default catalogue. */
    const val IPTV_ORG_SPORTS_URL = "https://iptv-org.github.io/iptv/categories/sports.m3u"

    /** The whole iptv-org catalogue — the fallback, and every category. */
    const val IPTV_ORG_INDEX_URL = "https://iptv-org.github.io/iptv/index.m3u"

    /** The label shown for the iptv-org sports playlist. */
    const val IPTV_ORG_SPORTS_LABEL = "IPTV-org Sports"

    /**
     * The group names that mean "this channel is sports".
     *
     * iptv-org writes a single group for most channels, but a channel that
     * spans two categories gets a semicolon-separated list — "News;Sports",
     * for instance. A channel is kept when *any* of its groups is a sports
     * group.
     */
    private val SPORTS_GROUPS = setOf(
        "sports",
        "football",
        "soccer",
        "cricket",
        "basketball",
        "tennis",
        "golf",
        "rugby",
        "hockey",
        "motorsport",
        "racing",
        "boxing",
        "ufc",
        "mma",
        "wrestling",
        "american football",
        "baseball",
        "volleyball",
        "badminton",
        "athletics",
        "swimming",
        "cycling",
        "snooker",
        "darts",
        "esports",
        "f1",
        "formula 1",
    )

    /**
     * Whether a channel's group means "sports".
     *
     * The comparison is case-insensitive and ignores the punctuation and
     * extra words a provider may add, so "Sports", "sports" and "SPORTS HD"
     * are all recognised.
     */
    fun isSportsGroup(group: String): Boolean {
        if (group.isEmpty()) return false

        return group.split(';', ',').any { part ->
            val trimmed = part.trim().lowercase()
            if (trimmed.isEmpty()) return@any false

            // A group may carry decoration, e.g. "Sports (HD)". The bare
            // word is what decides.
            val bare = trimmed.replace(Regex("\\([^)]*\\)"), "").trim()
            if (SPORTS_GROUPS.contains(bare)) return@any true

            // "Football Channel" and "Sports TV" still count.
            trimmed.split(Regex("[\\s-]+")).any { word -> SPORTS_GROUPS.contains(word) }
        }
    }

    /**
     * Whether a channel's URL is one the player can actually play.
     *
     * The aggregate iptv-org playlist carries the occasional entry that is
     * not an HTTP stream at all — an `srt://` feed, for instance, which is a
     * subtitle protocol rather than a video one.
     */
    fun isPlayableUrl(url: String): Boolean {
        if (url.isEmpty()) return false
        return Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(url.trim())
    }

    /**
     * The channels in a playlist that are sports channels.
     *
     * The whole playlist is parsed and then filtered, because the group is
     * written on the `#EXTINF` line and is not known until the entry is read.
     * The channels that are kept keep their original group, so the list still
     * shows which category the provider filed them under.
     */
    fun filterSportsChannels(channels: List<Channel>): List<Channel> =
        channels.filter { isSportsGroup(it.group) && isPlayableUrl(it.url) }

    /**
     * Parses a playlist and keeps only its sports channels.
     */
    fun parseSportsPlaylist(text: String, source: String? = null): ParsedPlaylist {
        val parsed = M3uParser.parseM3U(text, source)
        return parsed.copy(channels = filterSportsChannels(parsed.channels))
    }
}
