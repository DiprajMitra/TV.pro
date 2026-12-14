package tv.pro.player.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import tv.pro.player.model.AdminChannel
import tv.pro.player.model.AdminPlaylist
import tv.pro.player.model.AdminProxyMode
import tv.pro.player.model.AdminState
import tv.pro.player.model.FeaturedMatchLink
import tv.pro.player.model.SportsChannelEntry
import tv.pro.player.model.SportsConfig
import tv.pro.player.model.SportsPlaylistEntry

/**
 * Reads the curated dataset the admin dashboard publishes.
 *
 * The admin owns this content; the player only consumes it. It lives in the
 * Cloudflare Worker's KV store and is read over the worker itself:
 *
 *   GET {worker}/api/admin/state
 *
 * The read path needs no token — the worker's rule is that the dataset is
 * public and only the *write* path is protected — so a fresh install of this
 * app works with no setup at all.
 */
object CuratedContent {

    /** The path the dataset is read from. */
    const val STATE_PATH = "/api/admin/state"

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    /**
     * Parses the dataset out of the worker's response.
     *
     * The worker wraps the dataset in a `{ state, updatedAt }` envelope, but a
     * bare dataset is accepted too, so the reader works with a hand-written
     * file as well.
     *
     * Every field is normalised: an entry that lacks an id or a URL cannot
     * be played and is dropped rather than crashing the reader.
     */
    fun parseState(body: String): AdminState {
        val root = try {
            json.parseToJsonElement(body)
        } catch (_: Exception) {
            return AdminState()
        }

        val obj = root as? JsonObject ?: return AdminState()

        // The worker wraps the dataset; a bare dataset is accepted too.
        val state = (obj["state"] as? JsonObject) ?: obj

        return AdminState(
            playlists = parsePlaylists(state["playlists"]),
            channels = parseChannels(state["channels"]),
            sports = parseSportsConfig(state["sports"]),
            updatedAt = state.longField("updatedAt") ?: 0L,
        )
    }

    /** The curated remote playlists. */
    private fun parsePlaylists(element: kotlinx.serialization.json.JsonElement?): List<AdminPlaylist> {
        val array = element?.jsonArray ?: return emptyList()

        return array.mapNotNull { item ->
            val obj = item as? JsonObject ?: return@mapNotNull null
            val id = obj.textField("id") ?: return@mapNotNull null
            val url = obj.textField("url")?.trim().orEmpty()
            if (url.isEmpty()) return@mapNotNull null

            AdminPlaylist(
                id = id,
                name = obj.textField("name")?.trim().orEmpty().ifEmpty { url },
                url = url,
                proxyMode = AdminProxyMode.from(obj.textField("proxyMode")),
                active = obj.boolField("active") ?: true,
                order = obj.intField("order") ?: 0,
                lastCheckedAt = obj.longField("lastCheckedAt"),
                lastChannelCount = obj.intField("lastChannelCount"),
            )
        }.sortedBy { it.order }
    }

    /** The hand-added single streams. */
    private fun parseChannels(element: kotlinx.serialization.json.JsonElement?): List<AdminChannel> {
        val array = element?.jsonArray ?: return emptyList()

        return array.mapNotNull { item ->
            val obj = item as? JsonObject ?: return@mapNotNull null
            val id = obj.textField("id") ?: return@mapNotNull null
            val url = obj.textField("url")?.trim().orEmpty()
            if (url.isEmpty()) return@mapNotNull null

            AdminChannel(
                id = id,
                title = obj.textField("title")?.trim().orEmpty().ifEmpty { url },
                url = url,
                logo = obj.textField("logo")?.trim().orEmpty(),
                category = obj.textField("category")?.trim().orEmpty(),
                featured = obj.boolField("featured") ?: false,
                order = obj.intField("order") ?: 0,
                lastTestedAt = obj.longField("lastTestedAt"),
            )
        }.sortedBy { it.order }
    }

    /** The Sports Hub configuration. */
    private fun parseSportsConfig(element: kotlinx.serialization.json.JsonElement?): SportsConfig {
        val obj = element as? JsonObject ?: return SportsConfig()

        return SportsConfig(
            playlists = parseSportsPlaylists(obj["playlists"]),
            channels = parseSportsChannels(obj["channels"]),
            matchLinks = parseMatchLinks(obj["matchLinks"]),
            showAllChannelsOnMatchCards = obj.boolField("showAllChannelsOnMatchCards") ?: false,
        )
    }

    /** The curated sports playlists. */
    private fun parseSportsPlaylists(element: kotlinx.serialization.json.JsonElement?): List<SportsPlaylistEntry> {
        val array = element?.jsonArray ?: return emptyList()

        return array.mapNotNull { item ->
            val obj = item as? JsonObject ?: return@mapNotNull null
            val id = obj.textField("id") ?: return@mapNotNull null
            val url = obj.textField("url")?.trim().orEmpty()
            if (url.isEmpty()) return@mapNotNull null

            SportsPlaylistEntry(
                id = id,
                name = obj.textField("name")?.trim().orEmpty().ifEmpty { url },
                url = url,
                proxyMode = AdminProxyMode.from(obj.textField("proxyMode")),
                active = obj.boolField("active") ?: true,
                order = obj.intField("order") ?: 0,
                lastChannelCount = obj.intField("lastChannelCount"),
            )
        }.sortedBy { it.order }
    }

    /** The hand-tagged sports channels. */
    private fun parseSportsChannels(element: kotlinx.serialization.json.JsonElement?): List<SportsChannelEntry> {
        val array = element?.jsonArray ?: return emptyList()

        return array.mapNotNull { item ->
            val obj = item as? JsonObject ?: return@mapNotNull null
            val id = obj.textField("id") ?: return@mapNotNull null
            val url = obj.textField("url")?.trim().orEmpty()
            if (url.isEmpty()) return@mapNotNull null

            SportsChannelEntry(
                id = id,
                title = obj.textField("title")?.trim().orEmpty().ifEmpty { url },
                url = url,
                logo = obj.textField("logo")?.trim().orEmpty(),
                sport = obj.textField("sport")?.trim().orEmpty(),
                league = obj.textField("league")?.trim().orEmpty(),
                proxyMode = AdminProxyMode.from(obj.textField("proxyMode")),
                active = obj.boolField("active") ?: true,
                order = obj.intField("order") ?: 0,
            )
        }.sortedBy { it.order }
    }

    /** The stream servers attached to matches. */
    private fun parseMatchLinks(element: kotlinx.serialization.json.JsonElement?): List<FeaturedMatchLink> {
        val array = element?.jsonArray ?: return emptyList()

        return array.mapNotNull { item ->
            val obj = item as? JsonObject ?: return@mapNotNull null
            val id = obj.textField("id") ?: return@mapNotNull null
            val matchId = obj.textField("matchId")?.trim().orEmpty()
            if (matchId.isEmpty()) return@mapNotNull null
            val url = obj.textField("url")?.trim().orEmpty()
            if (url.isEmpty()) return@mapNotNull null

            FeaturedMatchLink(
                id = id,
                matchId = matchId,
                label = obj.textField("label")?.trim().orEmpty().ifEmpty { "Server" },
                url = url,
                proxyMode = AdminProxyMode.from(obj.textField("proxyMode")),
                order = obj.intField("order") ?: 0,
            )
        }.sortedBy { it.order }
    }
}

/**
 * Reads an integer field.
 *
 * The dataset sometimes carries a number as a string, so both forms are
 * accepted.
 */
internal fun JsonObject.intField(key: String): Int? {
    val element = this[key] ?: return null
    val primitive = element as? kotlinx.serialization.json.JsonPrimitive ?: return null
    return primitive.content.toIntOrNull()
}

/**
 * Reads a long field, tolerating the string form.
 */
internal fun JsonObject.longField(key: String): Long? {
    val element = this[key] ?: return null
    val primitive = element as? kotlinx.serialization.json.JsonPrimitive ?: return null
    return primitive.content.toLongOrNull()
}

/**
 * Reads a boolean field, tolerating the string form.
 */
internal fun JsonObject.boolField(key: String): Boolean? {
    val element = this[key] ?: return null
    val primitive = element as? kotlinx.serialization.json.JsonPrimitive ?: return null
    return when (primitive.content.lowercase()) {
        "true" -> true
        "false" -> false
        else -> null
    }
}
