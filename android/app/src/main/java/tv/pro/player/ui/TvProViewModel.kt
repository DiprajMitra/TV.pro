package tv.pro.player.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import tv.pro.player.data.ChannelOrder
import tv.pro.player.data.ChannelSearch
import tv.pro.player.data.ChannelSorter
import tv.pro.player.data.CompetitionOverrides
import tv.pro.player.data.Competitions
import tv.pro.player.data.Settings
import tv.pro.player.data.SportsApi
import tv.pro.player.data.TvProRepository
import tv.pro.player.model.Channel
import tv.pro.player.model.FeaturedMatchLink
import tv.pro.player.model.MatchStatus
import tv.pro.player.model.PlaylistSource
import tv.pro.player.model.ProxyEndpoint
import tv.pro.player.model.ProxyMode
import tv.pro.player.model.SportsFeed
import tv.pro.player.model.SportsMatch
import tv.pro.player.model.StreamSource
import tv.pro.player.net.Proxy

/**
 * Which view the main stage is showing.
 */
enum class AppView { HOME, CHANNELS, SPORTS }

/**
 * Everything the screens read.
 *
 * One immutable snapshot of the whole app's state. A single object is
 * simpler to reason about than a dozen separate flows, and the screens all
 * need to see the same catalogue and the same selection — two sources of
 * truth for "the current channel" is how a player ends up showing one
 * channel while the list highlights another.
 */
data class TvProState(
    /** Which view the main stage is showing. */
    val view: AppView = AppView.HOME,
    /** The channel that is playing. */
    val activeChannel: Channel? = null,
    /**
     * Whether the player is open.
     *
     * A channel is *selected* as soon as the catalogue loads — the last one
     * the viewer watched, so the list opens with it highlighted — but the
     * player is only *open* once the viewer has asked for it. The two are
     * different: an app that starts streaming the moment it opens is
     * spending the viewer's data before they have chosen anything.
     */
    val isPlayerOpen: Boolean = false,
    /** Which of the active channel's servers is playing. */
    val sourceIndex: Int = 0,
    /** The search query the channel list is filtered by. */
    val searchQuery: String = "",
    /** The category the channel list is filtered by. Empty means "all of them". */
    val activeGroup: String = "",
    /** How the channel list is ordered. */
    val order: ChannelOrder = ChannelOrder.FEATURED,
    /** Whether the channel list shows only the favourites. */
    val favoritesOnly: Boolean = false,
    /** The favourite channel ids. */
    val favorites: Set<String> = emptySet(),
    /** Every channel the viewer can watch. */
    val allChannels: List<Channel> = emptyList(),
    /** The channels of the playlists the viewer loaded themselves. */
    val userChannels: List<Channel> = emptyList(),
    /** The channels of the Sports Hub. */
    val sportsChannels: List<Channel> = emptyList(),
    /** The recently watched channel ids, newest first. */
    val recentChannelIds: List<String> = emptyList(),
    /** The saved playlists. */
    val playlists: List<PlaylistSource> = emptyList(),
    /** The proxy routing preference. */
    val proxyMode: ProxyMode = ProxyMode.AUTO,
    /** The configured proxy endpoints. */
    val proxyEndpoints: List<ProxyEndpoint> = Settings.DEFAULT_PROXY_ENDPOINTS,
    /** The globally selected proxy endpoint. */
    val activeProxyId: String = Settings.DEFAULT_ACTIVE_PROXY_ID,
    /** The live scores and fixtures. */
    val feed: SportsFeed = SportsFeed(emptyList(), emptyList(), emptyList()),
    /**
     * The live window of the feed — yesterday and today.
     *
     * It is kept apart from the fixture window because the two change at
     * different rates: this one changes every minute, the other once a
     * day. Keeping them apart is what lets the poll refresh the scores
     * without re-fetching every fixture, and what stops a stale live match
     * from shadowing a fresh one.
     */
    val liveFeed: SportsFeed = SportsFeed(emptyList(), emptyList(), emptyList()),
    /**
     * The fixture window of the feed — tomorrow and the day after.
     */
    val fixtureFeed: SportsFeed = SportsFeed(emptyList(), emptyList(), emptyList()),
    /** Whether the feed is on its way. */
    val isFeedLoading: Boolean = true,
    /** Whether the catalogue is on its way. */
    val isCatalogueLoading: Boolean = true,
    /** The servers the admin attached to each match. */
    val matchServers: Map<String, List<FeaturedMatchLink>> = emptyMap(),
    /** Whether the match cards show every channel, or only the attached ones. */
    val showAllChannelsOnMatchCards: Boolean = false,
    /** The last error, if one happened. */
    val error: String? = null,
) {
    /**
     * The channel list, filtered and ordered.
     *
     * This is computed once, when the state is built, rather than on every
     * read. It was a computed property, which meant every recomposition that
     * touched the channel list re-sorted the whole catalogue — and a sort of
     * the sports catalogue is not cheap. On a mid-range phone that blocked
     * the main thread long enough that the app never finished drawing its
     * first frame.
     */
    val filteredChannels: List<Channel> = run {
        val narrowed = allChannels.filter { channel ->
            if (favoritesOnly && !favorites.contains(channel.id)) return@filter false
            if (activeGroup.isNotEmpty() && !ChannelSorter.isInCategory(channel, activeGroup)) {
                return@filter false
            }
            true
        }

        // The search happens before the sort, so the order the viewer picked
        // is the order the results come in — sorting first would rank the
        // whole catalogue and then throw most of it away.
        ChannelSorter.sort(ChannelSearch.search(narrowed, searchQuery), order)
    }

    /** The channels the Sports Hub offers. */
    val sportsHubChannels: List<Channel> = sportsChannels

    /** The categories offered as filter pills. */
    val categoryPills: List<String> = ChannelSorter.categoryPills(allChannels)

    /** The recently watched channels that still exist. */
    val recentChannels: List<Channel> = run {
        if (recentChannelIds.isEmpty()) return@run emptyList()
        val byId = allChannels.associateBy { it.id }
        recentChannelIds.mapNotNull { byId[it] }
    }

    /** The matches, grouped into live, upcoming and finished. */
    private val groupedMatches: Triple<List<SportsMatch>, List<SportsMatch>, List<SportsMatch>> =
        SportsApi.groupMatches(feed.matches)

    /** The live matches. */
    val liveMatches: List<SportsMatch> = groupedMatches.first

    /** The upcoming fixtures. */
    val upcomingMatches: List<SportsMatch> = groupedMatches.second

    /** The finished matches. */
    val finishedMatches: List<SportsMatch> = groupedMatches.third

    /** The base URL of the proxy currently in use. */
    val activeProxyBase: String?
        get() = Proxy.resolveProxyBase(proxyEndpoints, activeProxyId)

    /** The source of the active channel that is playing. */
    val activeSource: StreamSource?
        get() {
            val channel = activeChannel ?: return null
            val sources = tv.pro.player.data.M3uParser.sourcesOf(channel)
            return sources.getOrNull(sourceIndex.coerceIn(0, sources.lastIndex))
        }
}

/**
 * The app's state holder.
 *
 * It owns the catalogue, the feed and the selection, and it does every
 * network call on the viewModelScope so a rotation does not restart them.
 */
class TvProViewModel(application: Application) : AndroidViewModel(application) {

    private val repository = TvProRepository(application)

    private val _state = MutableStateFlow(TvProState())
    val state: StateFlow<TvProState> = _state.asStateFlow()

    /** The job that polls the live window of the score feed. */
    private var feedJob: Job? = null

    /** The job that loads the catalogue. */
    private var catalogueJob: Job? = null

    init {
        viewModelScope.launch {
            // The persisted settings are read once, and the streams they
            // produce are folded into the state as they arrive.
            launch {
                val proxySettings = combine(
                    repository.settings.proxyMode,
                    repository.settings.proxyEndpoints,
                    repository.settings.activeProxyId,
                ) { proxyMode, proxyEndpoints, activeProxyId ->
                    ProxySettings(proxyMode, proxyEndpoints, activeProxyId)
                }

                val viewerSettings = combine(
                    repository.settings.favorites,
                    repository.settings.playlists,
                    repository.settings.recentChannels,
                ) { favorites, playlists, recentChannelIds ->
                    ViewerSettings(favorites, playlists, recentChannelIds)
                }

                combine(proxySettings, viewerSettings) { proxy, viewer ->
                    SettingsSnapshot(
                        favorites = viewer.favorites,
                        playlists = viewer.playlists,
                        proxyMode = proxy.proxyMode,
                        proxyEndpoints = proxy.proxyEndpoints,
                        activeProxyId = proxy.activeProxyId,
                        recentChannelIds = viewer.recentChannelIds,
                    )
                }.collect { snapshot ->
                    _state.value = _state.value.copy(
                        favorites = snapshot.favorites,
                        playlists = snapshot.playlists,
                        proxyMode = snapshot.proxyMode,
                        proxyEndpoints = snapshot.proxyEndpoints,
                        activeProxyId = snapshot.activeProxyId,
                        recentChannelIds = snapshot.recentChannelIds,
                    )

                    // The proxy bases the URL helpers know about are kept in
                    // step with the configuration, so a URL already pointing at
                    // one of them is never wrapped a second time.
                    Proxy.setKnownProxyBases(snapshot.proxyEndpoints.map { it.url })
                }
            }
        }

        viewModelScope.launch { loadCatalogue() }
        viewModelScope.launch { refreshFeed() }
    }

    /**
     * Loads the catalogues.
     *
     * The auto-loaded sports catalogue and the curated dataset are fetched
     * together. A failure in either is not fatal: the other still fills the
     * screen, and the error is shown rather than swallowed.
     */
    fun loadCatalogue() {
        catalogueJob?.cancel()
        catalogueJob = viewModelScope.launch {
            _state.value = _state.value.copy(isCatalogueLoading = true)

            val current = _state.value
            val curated = repository.fetchCuratedState()
            val (autoChannels, autoError) = repository.loadSportsCatalogue(
                mode = current.proxyMode,
                endpoints = current.proxyEndpoints,
                activeProxyId = current.activeProxyId,
            )

            // The curated playlists are fetched after the state is known, so
            // their channels can be namespaced by their playlist's id.
            val curatedChannels = mutableListOf<Channel>()
            var curatedError: String? = null

            for (playlist in curated.playlists.filter { it.active }) {
                val (channels, error) = repository.loadCuratedPlaylist(
                    url = playlist.url,
                    namespace = playlist.id,
                    mode = current.proxyMode,
                    base = current.activeProxyBase,
                )
                if (error != null) {
                    curatedError = error
                } else {
                    curatedChannels.addAll(channels)
                }
            }

            for (playlist in curated.sports.playlists.filter { it.active }) {
                val (channels, error) = repository.loadCuratedPlaylist(
                    url = playlist.url,
                    namespace = "spl-${playlist.id}",
                    mode = current.proxyMode,
                    base = current.activeProxyBase,
                )
                if (error != null) {
                    curatedError = error
                } else {
                    curatedChannels.addAll(channels)
                }
            }

            val featured = curated.channels
                .filter { it.featured }
                .map { repository.curatedChannelOf(it) }

            val tagged = curated.sports.channels
                .filter { it.active }
                .map {
                    Channel(
                        id = it.id,
                        name = it.title,
                        url = it.url,
                        sources = listOf(
                            StreamSource(url = it.url, label = "Server 1", order = 0),
                        ),
                        logo = it.logo,
                        group = it.sport.ifEmpty { "Sports" },
                        attributes = buildMap {
                            if (it.league.isNotEmpty()) put("sports-league", it.league)
                        },
                    )
                }

            // The auto-loaded catalogue is namespaced so it cannot collide
            // with a channel from a curated playlist, whose ids come from
            // the provider's `tvg-id`.
            val namespacedAuto = autoChannels.map { it.copy(id = "auto-${it.id}") }

            val all = (featured + tagged + curatedChannels + namespacedAuto)
                .distinctBy { it.id }

            val sports = (tagged + curatedChannels + namespacedAuto)
                .distinctBy { it.id }

            val matchServers = curated.sports.matchLinks
                .groupBy { it.matchId }

            _state.value = _state.value.copy(
                allChannels = all,
                sportsChannels = sports,
                matchServers = matchServers,
                showAllChannelsOnMatchCards = curated.sports.showAllChannelsOnMatchCards,
                isCatalogueLoading = false,
                error = autoError ?: curatedError,
            )

            // The last channel the viewer watched is restored, so the list
            // opens with it highlighted. It is *not* started playing: on a
            // phone an app that begins streaming the moment it opens is
            // burning the viewer's data before they have asked for anything.
            // The viewer picks a channel, and that is what plays.
            val lastId = repository.settings.lastChannel.first()
            if (lastId != null && _state.value.activeChannel == null) {
                all.firstOrNull { it.id == lastId }?.let { channel ->
                    _state.value = _state.value.copy(activeChannel = channel)
                }
            } else if (_state.value.activeChannel == null && all.isNotEmpty()) {
                _state.value = _state.value.copy(activeChannel = all.first())
            }
        }
    }

    /**
     * Refreshes the score feed.
     *
     * The two windows are fetched separately, because they change at
     * different rates. The live window — yesterday and today — is polled
     * every minute: a goal changes it. The fixture window — tomorrow and the
     * day after — is fetched once and then left alone until the calendar
     * day rolls over: a fixture only moves when a club reschedules it, so
     * polling it every minute is half the requests for data that is almost
     * always identical between polls.
     *
     * A poll that fails does not blank the view. The matches already on
     * screen are kept, because a feed that answered with nothing is a
     * failure rather than an empty schedule, and a card that vanishes is
     * worse than a card whose score is a minute old.
     */
    fun refreshFeed() {
        feedJob?.cancel()
        feedJob = viewModelScope.launch {
            _state.value = _state.value.copy(isFeedLoading = true)

            val current = _state.value
            val base = current.activeProxyBase

            val live = SportsApi.fetchScores(
                proxyBase = base,
                dates = SportsApi.liveDates(),
            )
            val fixtures = SportsApi.fetchScores(
                proxyBase = base,
                dates = SportsApi.fixtureDates(),
            )

            publish(live, fixtures)

            // The live window is polled once a minute. The fixture window is
            // left alone: a fixture moves once a day, at most, so polling it
            // every minute is half the requests for data that is almost
            // always identical between polls.
            var fixtureDay = SportsApi.fixtureDay()

            while (true) {
                delay(60_000)

                val refreshed = SportsApi.fetchScores(
                    proxyBase = _state.value.activeProxyBase,
                    dates = SportsApi.liveDates(),
                )

                // The calendar day may have rolled over while the app was
                // open. The fixture window is then re-fetched, because the
                // dates it was fetched for are yesterday's dates now.
                val today = SportsApi.fixtureDay()
                if (today != fixtureDay) {
                    fixtureDay = today

                    val refreshedFixtures = SportsApi.fetchScores(
                        proxyBase = _state.value.activeProxyBase,
                        dates = SportsApi.fixtureDates(),
                    )
                    publish(refreshed, refreshedFixtures)
                } else {
                    publish(refreshed, _state.value.fixtureFeed)
                }
            }
        }
    }

    /**
     * Puts a fetched pair of windows into the state.
     *
     * The live window is merged first, so a match it carries wins over the
     * same match in the fixture window — the live copy carries the running
     * score, the fixture copy only the kickoff time.
     *
     * A window that came back empty while the one on screen is not is a
     * failure, not an empty schedule, so the matches are kept and the
     * warnings are shown alongside them. Blanking the cards because the
     * network hiccuped is the worst thing the feed can do.
     */
    private fun publish(live: SportsFeed, fixtures: SportsFeed) {
        val previous = _state.value

        val keptLive = SportsApi.keepIfEmpty(live, previous.liveFeed)
        val keptFixtures = SportsApi.keepIfEmpty(fixtures, previous.fixtureFeed)

        val merged = SportsApi.mergeFeeds(keptLive, keptFixtures)

        _state.value = previous.copy(
            liveFeed = keptLive,
            fixtureFeed = keptFixtures,
            feed = merged,
            isFeedLoading = false,
        )
    }

    /** Switches the main stage to a view. */
    fun setView(view: AppView) {
        _state.value = _state.value.copy(view = view)
    }

    /** Sets the search query the channel list is filtered by. */
    fun setSearchQuery(query: String) {
        _state.value = _state.value.copy(searchQuery = query)
    }

    /** Sets the category the channel list is filtered by. */
    fun setActiveGroup(group: String) {
        _state.value = _state.value.copy(activeGroup = group)
    }

    /** Sets how the channel list is ordered. */
    fun setOrder(order: ChannelOrder) {
        _state.value = _state.value.copy(order = order)
    }

    /** Shows only the favourites, or every channel again. */
    fun toggleFavoritesOnly() {
        _state.value = _state.value.copy(favoritesOnly = !_state.value.favoritesOnly)
    }

    /** Clears every filter the channel list is under. */
    fun clearFilters() {
        _state.value = _state.value.copy(
            searchQuery = "",
            activeGroup = "",
            favoritesOnly = false,
        )
    }

    /**
     * Selects a channel and remembers it for the next session.
     */
    fun selectChannel(channel: Channel) {
        _state.value = _state.value.copy(
            activeChannel = channel,
            isPlayerOpen = true,
            // A server index that belonged to the previous channel would
            // point at an unrelated stream.
            sourceIndex = 0,
        )

        viewModelScope.launch {
            repository.settings.saveLastChannel(channel.id)
            repository.settings.rememberRecentChannel(channel.id)
            _state.value = _state.value.copy(
                recentChannelIds = repository.settings.recentChannels.first(),
            )
        }
    }

    /**
     * Closes the player.
     *
     * The last channel is left in the settings, so the viewer comes back to
     * it next time.
     */
    fun clearSelection() {
        _state.value = _state.value.copy(
            activeChannel = null,
            isPlayerOpen = false,
            sourceIndex = 0,
        )
    }

    /** Selects one of the active channel's servers. */
    fun selectSource(index: Int) {
        _state.value = _state.value.copy(sourceIndex = index)
    }

    /**
     * Plays a match's server.
     *
     * The server is turned into an ordinary channel and handed to the same
     * selection path as everything else, so the proxy rules apply to it
     * exactly as they do to a channel from a playlist.
     */
    fun selectMatchServer(server: FeaturedMatchLink) {
        selectChannel(
            Channel(
                id = "match-${server.id}",
                name = server.label,
                url = server.url,
                sources = listOf(
                    StreamSource(
                        url = server.url,
                        label = server.label,
                        proxyMode = server.proxyMode.toPlayerMode(),
                        order = server.order,
                    ),
                ),
                group = "Featured / Live Matches",
                attributes = mapOf(
                    "sports-proxy-mode" to server.proxyMode.name.lowercase(),
                    "sports-match-id" to server.matchId,
                ),
            ),
        )
    }

    /** Adds or removes a channel from the favourites. */
    fun toggleFavorite(channel: Channel) {
        viewModelScope.launch {
            val next = _state.value.favorites.toMutableSet()
            if (!next.add(channel.id)) next.remove(channel.id)
            repository.settings.saveFavorites(next)
            _state.value = _state.value.copy(favorites = next)
        }
    }

    /** Changes the proxy routing preference. */
    fun setProxyMode(mode: ProxyMode) {
        viewModelScope.launch {
            repository.settings.saveProxyMode(mode)
            _state.value = _state.value.copy(proxyMode = mode)
        }
    }

    /** Changes the globally selected proxy endpoint. */
    fun setActiveProxy(id: String) {
        viewModelScope.launch {
            repository.settings.saveActiveProxyId(id)
            _state.value = _state.value.copy(activeProxyId = id)
        }
    }

    /**
     * Loads a remote playlist and makes its channels the viewer's own.
     */
    fun loadPlaylist(url: String, label: String? = null) {
        viewModelScope.launch {
            val current = _state.value
            _state.value = current.copy(error = null)

            val (channels, error) = repository.loadPlaylist(
                url = url,
                mode = current.proxyMode,
                base = current.activeProxyBase,
            )

            if (error != null || channels.isEmpty()) {
                _state.value = _state.value.copy(
                    error = error ?: "No playable channels were found in that playlist.",
                )
                return@launch
            }

            val saved = current.playlists.firstOrNull { it.url == url }
            val entry = PlaylistSource(
                id = saved?.id ?: "pl-$url",
                label = label?.trim().orEmpty().ifEmpty { saved?.label.orEmpty() }.ifEmpty { url },
                url = url,
                addedAt = saved?.addedAt ?: System.currentTimeMillis(),
                proxyId = saved?.proxyId,
                epgUrl = saved?.epgUrl,
                lastLoadedAt = System.currentTimeMillis(),
            )

            val next = (listOf(entry) + current.playlists.filter { it.url != url })
                .take(Settings.MAX_SAVED_PLAYLISTS)

            repository.settings.savePlaylists(next)

            // The viewer's own channels are namespaced so their ids cannot
            // collide with the curated ones, whose ids come from a
            // provider's `tvg-id`.
            val namespaced = channels.map { it.copy(id = "user-${it.id}") }

            _state.value = _state.value.copy(
                userChannels = namespaced,
                allChannels = (_state.value.allChannels + namespaced).distinctBy { it.id },
                playlists = next,
                activeGroup = "",
                searchQuery = "",
            )
        }
    }

    /**
     * The channels that carry a given match.
     *
     * A match card offers the channels that are carrying it. The channels
     * come from two places: the servers the admin attached to the match by
     * hand, and the catalogue's own channels, matched by the competition the
     * match belongs to.
     */
    fun channelsForMatch(match: SportsMatch): List<Channel> {
        val competitionKey = Competitions.forEspnSlug(match.league.slug)
        if (competitionKey.isEmpty()) return emptyList()

        val candidates = _state.value.allChannels.filter { channel ->
            val channelCompetition = ChannelSorter.channelCompetition(channel)
            channelCompetition == competitionKey ||
                CompetitionOverrides.curatedCompetitions(channel.name).contains(competitionKey)
        }

        return candidates.sortedBy { it.name }
    }
}

/**
 * The proxy-related settings, as one snapshot.
 */
private data class ProxySettings(
    val proxyMode: ProxyMode,
    val proxyEndpoints: List<ProxyEndpoint>,
    val activeProxyId: String,
)

/**
 * The viewer's own settings, as one snapshot.
 */
private data class ViewerSettings(
    val favorites: Set<String>,
    val playlists: List<PlaylistSource>,
    val recentChannelIds: List<String>,
)

/**
 * The settings, as one snapshot.
 */
private data class SettingsSnapshot(
    val favorites: Set<String>,
    val playlists: List<PlaylistSource>,
    val proxyMode: ProxyMode,
    val proxyEndpoints: List<ProxyEndpoint>,
    val activeProxyId: String,
    val recentChannelIds: List<String>,
)

/**
 * Converts the admin's proxy mode into the player's own.
 */
internal fun tv.pro.player.model.AdminProxyMode.toPlayerMode(): ProxyMode? = when (this) {
    tv.pro.player.model.AdminProxyMode.AUTO -> null
    tv.pro.player.model.AdminProxyMode.PROXY -> ProxyMode.PROXY
    tv.pro.player.model.AdminProxyMode.DIRECT -> ProxyMode.DIRECT
}
