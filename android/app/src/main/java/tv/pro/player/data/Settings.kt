package tv.pro.player.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json
import tv.pro.player.model.PlaylistSource
import tv.pro.player.model.ProxyEndpoint
import tv.pro.player.model.ProxyMode

/** The app's persisted settings. */
private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "tvpro")

/**
 * The device-local settings.
 *
 * The web app keeps these in `localStorage`; here they live in a DataStore,
 * which is the Android equivalent — a small key/value store that survives a
 * restart and writes off the main thread.
 *
 * The *values* are the same and the *keys* are the same too, so a settings
 * file exported from one can be read by the other.
 */
class Settings(private val context: Context) {

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        encodeDefaults = true
    }

    // --- Playlists -----------------------------------------------------

    /** The saved playlists, newest first. */
    val playlists: Flow<List<PlaylistSource>> = context.dataStore.data.map { prefs ->
        val raw = prefs[PLAYLISTS_KEY] ?: return@map emptyList()
        decodePlaylists(raw)
    }

    /** Persists the playlist list. */
    suspend fun savePlaylists(playlists: List<PlaylistSource>) {
        context.dataStore.edit { prefs ->
            prefs[PLAYLISTS_KEY] = json.encodeToString(
                kotlinx.serialization.builtins.ListSerializer(PlaylistSource.serializer()),
                playlists,
            )
        }
    }

    /** The id of the saved playlist that was last loaded. */
    val activePlaylistId: Flow<String?> = context.dataStore.data.map { prefs ->
        prefs[ACTIVE_PLAYLIST_KEY]?.takeIf { it.isNotEmpty() }
    }

    /** Persists the id of the saved playlist that is loaded. */
    suspend fun saveActivePlaylistId(id: String?) {
        context.dataStore.edit { prefs ->
            if (id == null) prefs.remove(ACTIVE_PLAYLIST_KEY)
            else prefs[ACTIVE_PLAYLIST_KEY] = id
        }
    }

    // --- Favourites and recents ----------------------------------------

    /** The channel ids marked as favourites. */
    val favorites: Flow<Set<String>> = context.dataStore.data.map { prefs ->
        prefs[FAVORITES_KEY] ?: emptySet()
    }

    /** Persists the favourites. */
    suspend fun saveFavorites(favorites: Set<String>) {
        context.dataStore.edit { prefs -> prefs[FAVORITES_KEY] = favorites }
    }

    /** The recently watched channel ids, newest first. */
    val recentChannels: Flow<List<String>> = context.dataStore.data.map { prefs ->
        prefs[RECENT_CHANNELS_KEY]?.toList() ?: emptyList()
    }

    /** Records a channel as recently watched. */
    suspend fun rememberRecentChannel(channelId: String) {
        if (channelId.isEmpty()) return
        context.dataStore.edit { prefs ->
            val next = (listOf(channelId) + (prefs[RECENT_CHANNELS_KEY]?.toList() ?: emptyList()))
                .filter { it != channelId }
                .take(MAX_RECENT_CHANNELS)
            prefs[RECENT_CHANNELS_KEY] = next.toSet()
        }
    }

    /** Forgets the recently watched channels. */
    suspend fun clearRecentChannels() {
        context.dataStore.edit { prefs -> prefs.remove(RECENT_CHANNELS_KEY) }
    }

    /** The last channel the viewer watched. */
    val lastChannel: Flow<String?> = context.dataStore.data.map { prefs ->
        prefs[LAST_CHANNEL_KEY]?.takeIf { it.isNotEmpty() }
    }

    /** Persists the last channel the viewer watched. */
    suspend fun saveLastChannel(channelId: String) {
        context.dataStore.edit { prefs -> prefs[LAST_CHANNEL_KEY] = channelId }
    }

    // --- Proxy ----------------------------------------------------------

    /** The user's proxy routing preference. */
    val proxyMode: Flow<ProxyMode> = context.dataStore.data.map { prefs ->
        ProxyMode.from(prefs[PROXY_MODE_KEY])
    }

    /** Persists the proxy routing preference. */
    suspend fun saveProxyMode(mode: ProxyMode) {
        context.dataStore.edit { prefs -> prefs[PROXY_MODE_KEY] = mode.name.lowercase() }
    }

    /** The configured proxy endpoints. */
    val proxyEndpoints: Flow<List<ProxyEndpoint>> = context.dataStore.data.map { prefs ->
        val raw = prefs[PROXY_ENDPOINTS_KEY] ?: return@map DEFAULT_PROXY_ENDPOINTS
        val decoded = decodeEndpoints(raw)
        if (decoded.isEmpty()) DEFAULT_PROXY_ENDPOINTS else decoded
    }

    /** Persists the configured proxy endpoints. */
    suspend fun saveProxyEndpoints(endpoints: List<ProxyEndpoint>) {
        context.dataStore.edit { prefs ->
            prefs[PROXY_ENDPOINTS_KEY] = json.encodeToString(
                kotlinx.serialization.builtins.ListSerializer(ProxyEndpoint.serializer()),
                endpoints,
            )
        }
    }

    /** The id of the globally selected proxy endpoint. */
    val activeProxyId: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[ACTIVE_PROXY_KEY] ?: DEFAULT_ACTIVE_PROXY_ID
    }

    /** Persists the globally selected proxy endpoint. */
    suspend fun saveActiveProxyId(id: String) {
        context.dataStore.edit { prefs -> prefs[ACTIVE_PROXY_KEY] = id }
    }

    // --- Preferences ---------------------------------------------------

    /** Whether the sidebar hides channels that failed their last check. */
    val hideOffline: Flow<Boolean> = context.dataStore.data.map { prefs ->
        prefs[HIDE_OFFLINE_KEY] ?: false
    }

    /** Persists the "hide offline channels" preference. */
    suspend fun saveHideOffline(hidden: Boolean) {
        context.dataStore.edit { prefs -> prefs[HIDE_OFFLINE_KEY] = hidden }
    }

    /** Whether the player starts in theater mode. */
    val theaterMode: Flow<Boolean> = context.dataStore.data.map { prefs ->
        prefs[THEATER_MODE_KEY] ?: false
    }

    /** Persists the theater mode preference. */
    suspend fun saveTheaterMode(enabled: Boolean) {
        context.dataStore.edit { prefs -> prefs[THEATER_MODE_KEY] = enabled }
    }

    /**
     * Reads a JSON list from a preference, returning an empty list when the
     * stored value is missing or malformed.
     *
     * A malformed value is dropped rather than thrown: a settings file that
     * was truncated by a crash must not stop the app from starting.
     */
    private fun decodePlaylists(raw: String): List<PlaylistSource> = try {
        json.decodeFromString(
            kotlinx.serialization.builtins.ListSerializer(PlaylistSource.serializer()),
            raw,
        )
    } catch (_: Exception) {
        emptyList()
    }

    private fun decodeEndpoints(raw: String): List<ProxyEndpoint> = try {
        json.decodeFromString(
            kotlinx.serialization.builtins.ListSerializer(ProxyEndpoint.serializer()),
            raw,
        )
    } catch (_: Exception) {
        emptyList()
    }

    companion object {
        /** How many saved playlists the app keeps. */
        const val MAX_SAVED_PLAYLISTS = 25

        /** How many recently watched channels are remembered. */
        const val MAX_RECENT_CHANNELS = 12

        /** The endpoint selected when the user has not picked one. */
        const val DEFAULT_ACTIVE_PROXY_ID = "cloud"

        /**
         * The proxy endpoints the app ships with.
         *
         * These are the defaults rather than the only options — the settings
         * screen lets the user add, edit and remove endpoints on top of them.
         */
        val DEFAULT_PROXY_ENDPOINTS = listOf(
            ProxyEndpoint(
                id = "cloud",
                label = "Cloud Proxy",
                url = "https://tv-pro.dipraj-mitra123.workers.dev",
                description = "Deployed Cloudflare Worker — proxy and shared store.",
            ),
            ProxyEndpoint(
                id = "local",
                label = "Local Proxy",
                url = "http://localhost:8080/proxy",
                description = "Node.js proxy running on this machine.",
            ),
        )

        private val PLAYLISTS_KEY = stringPreferencesKey("tvpro.playlists.v1")
        private val ACTIVE_PLAYLIST_KEY = stringPreferencesKey("tvpro.activePlaylistId.v1")
        private val FAVORITES_KEY = stringSetPreferencesKey("tvpro.favorites.v1")
        private val LAST_CHANNEL_KEY = stringPreferencesKey("tvpro.lastChannel.v1")
        private val PROXY_MODE_KEY = stringPreferencesKey("tvpro.proxyMode.v1")
        private val HIDE_OFFLINE_KEY = booleanPreferencesKey("tvpro.hideOffline.v1")
        private val THEATER_MODE_KEY = booleanPreferencesKey("tvpro.theaterMode.v1")
        private val PROXY_ENDPOINTS_KEY = stringPreferencesKey("tvpro.proxyEndpoints.v1")
        private val ACTIVE_PROXY_KEY = stringPreferencesKey("tvpro.activeProxyId.v1")
        private val RECENT_CHANNELS_KEY = stringSetPreferencesKey("tvpro.recentChannels.v1")
    }
}

/**
 * Reads a value from a flow exactly once.
 *
 * The settings are read in a `LaunchedEffect` when the app starts, and the
 * first value is the one that matters.
 */
suspend fun <T> Flow<T>.firstValue(): T = first()
