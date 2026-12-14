package tv.pro.player.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import tv.pro.player.model.AdminChannel
import tv.pro.player.model.AdminState
import tv.pro.player.model.Channel
import tv.pro.player.model.ProxyEndpoint
import tv.pro.player.model.ProxyMode
import tv.pro.player.model.StreamSource
import tv.pro.player.net.HttpClient
import tv.pro.player.net.Proxy
import tv.pro.player.net.fetchPlaylistText

/**
 * The one place that reads from the network and writes to the device.
 *
 * Everything the app knows comes through here: the catalogues, the curated
 * dataset, the user's playlists. The ViewModel above it holds no I/O of its
 * own, which is what keeps the screens free of `suspend` calls.
 */
class TvProRepository(
    private val context: Context,
    private val client: HttpClient = HttpClient.instance,
) {

    /** The device-local settings. */
    val settings = Settings(context)

    /** The base URL of the shared store and the proxy. */
    private val workerBase = tv.pro.player.BuildConfig.SYNC_ENDPOINT.trimEnd('/')

    /** The base URL of the proxy. */
    private val proxyBase = tv.pro.player.BuildConfig.PROXY_BASE.trimEnd('/')

    /**
     * Reads the curated dataset the admin published.
     *
     * The read path needs no token, so a fresh install works with no setup.
     * A failure is not fatal: the app falls back to the auto-loaded sports
     * catalogue, which is always available.
     */
    suspend fun fetchCuratedState(): AdminState = withContext(Dispatchers.IO) {
        try {
            val body = client.getString("$workerBase${CuratedContent.STATE_PATH}")
            CuratedContent.parseState(body)
        } catch (_: Exception) {
            AdminState()
        }
    }

    /**
     * Loads the iptv-org sports catalogue.
     *
     * The sports category file is fetched first, because this is a
     * sports-first app and the file is a twentieth of the size for exactly
     * the same 513 channels. The whole catalogue is the fallback: it holds
     * the same sports channels plus every other category.
     *
     * @param mode The proxy routing preference.
     * @return The sports channels, or an empty list when nothing could be
     *         loaded.
     */
    suspend fun loadSportsCatalogue(
        mode: ProxyMode = ProxyMode.AUTO,
        endpoints: List<ProxyEndpoint> = Settings.DEFAULT_PROXY_ENDPOINTS,
        activeProxyId: String = Settings.DEFAULT_ACTIVE_PROXY_ID,
    ): Pair<List<Channel>, String?> = withContext(Dispatchers.IO) {
        val base = Proxy.resolveProxyBase(endpoints, activeProxyId)

        for (url in listOf(SportsPlaylist.IPTV_ORG_SPORTS_URL, SportsPlaylist.IPTV_ORG_INDEX_URL)) {
            try {
                val (text, _) = fetchPlaylistText(url, mode, base, client)
                val parsed = SportsPlaylist.parseSportsPlaylist(text, url)

                if (parsed.channels.isNotEmpty()) {
                    return@withContext M3uParser.mergeServers(parsed.channels) to null
                }
            } catch (_: Exception) {
                // Try the next source.
            }
        }

        emptyList<Channel>() to "The sports catalogue could not be loaded."
    }

    /**
     * Loads a remote M3U playlist.
     *
     * The URL's extension is never consulted: playlists are routinely served
     * as `.txt` or from an extensionless path, so the body is read as text
     * and judged by its content.
     */
    suspend fun loadPlaylist(
        url: String,
        mode: ProxyMode,
        base: String?,
    ): Pair<List<Channel>, String?> = withContext(Dispatchers.IO) {
        val (text, viaProxy) = fetchPlaylistText(url, mode, base, client)

        if (!M3uParser.looksLikePlaylist(text)) {
            return@withContext emptyList<Channel>() to "That URL did not return an M3U playlist."
        }

        // A playlist fetched through the proxy comes back with its URLs
        // rewritten to point at the proxy. Those are unwrapped back to their
        // origin, so the proxy can be applied afresh at request time.
        val parsed = M3uParser.parseM3U(text, url)
        val channels = M3uParser.mergeServers(
            parsed.channels.map { channel ->
                if (!viaProxy) return@map channel

                val original = Proxy.unwrapProxiedUrl(channel.url)
                if (original == null) {
                    channel
                } else {
                    val sources = channel.sources?.map { source ->
                        source.copy(
                            url = Proxy.unwrapProxiedUrl(source.url) ?: source.url,
                        )
                    }
                    channel.copy(url = original, sources = sources)
                }
            },
        )

        channels to null
    }

    /**
     * Loads a published playlist from the curated dataset.
     *
     * The channels are namespaced by the playlist's id, so two providers that
     * use the same `tvg-id` cannot collide — which is exactly what the web
     * app does, and the two have to agree.
     */
    suspend fun loadCuratedPlaylist(
        url: String,
        namespace: String,
        mode: ProxyMode,
        base: String?,
    ): Pair<List<Channel>, String?> = withContext(Dispatchers.IO) {
        try {
            val (text, viaProxy) = fetchPlaylistText(url, mode, base, client)
            val parsed = M3uParser.parseM3U(text, url)

            val channels = parsed.channels.map { channel ->
                val namespaced = channel.copy(id = "$namespace-${channel.id}")
                val sources = namespaced.sources?.map { source ->
                    if (!viaProxy) source
                    else source.copy(url = Proxy.unwrapProxiedUrl(source.url) ?: source.url)
                }
                namespaced.copy(sources = sources)
            }

            M3uParser.mergeServers(channels) to null
        } catch (error: Exception) {
            emptyList<Channel>() to (error.message ?: "The playlist could not be loaded.")
        }
    }

    /**
     * Turns a curated channel into a playable channel.
     *
     * The featured streams carry their own group and the `admin-featured`
     * marker, so they sort to the top and are recognised as curated by the
     * channel sort.
     */
    fun curatedChannelOf(entry: AdminChannel): Channel {
        val group = if (entry.category.isNotEmpty()) {
            entry.category
        } else {
            tv.pro.player.model.FEATURED_GROUP
        }

        return Channel(
            id = entry.id,
            name = entry.title,
            url = entry.url,
            sources = listOf(
                StreamSource(url = entry.url, label = "Server 1", proxyMode = null, order = 0),
            ),
            logo = entry.logo,
            group = group,
            tvgId = "",
            attributes = buildMap {
                if (entry.featured) put("admin-featured", "true")
            },
        )
    }
}
