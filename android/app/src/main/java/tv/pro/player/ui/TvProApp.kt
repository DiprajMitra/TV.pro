package tv.pro.player.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import tv.pro.player.data.SportsFormat
import tv.pro.player.model.SportsMatch
import tv.pro.player.ui.components.FilterPill
import tv.pro.player.ui.screens.HomeScreen
import tv.pro.player.ui.screens.MatchStreamSheet
import tv.pro.player.ui.screens.PlayerStage
import tv.pro.player.ui.screens.SettingsSheet
import tv.pro.player.ui.screens.SportsHubScreen
import tv.pro.player.ui.screens.TopBar
import tv.pro.player.ui.theme.Ink

/**
 * The app's root composable.
 *
 * The three screens live in one activity and share one state holder, so
 * switching tabs never restarts a fetch and the player keeps playing while
 * the viewer browses the channel list.
 */
@Composable
fun TvProApp(
    modifier: Modifier = Modifier,
    viewModel: TvProViewModel = viewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    var showSettings by remember { mutableStateOf(false) }
    var activeLeague by remember { mutableStateOf("") }
    var openMatch by remember { mutableStateOf<SportsMatch?>(null) }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(Ink.Ink950),
    ) {
        Column(Modifier.fillMaxSize()) {
            // The player sits above the content, exactly as the web app puts
            // it: picking a channel never costs the viewer their place.
            //
            // It is only mounted once the viewer has asked for it — a
            // restored channel is highlighted in the list, not streamed.
            val playing = state.activeChannel
            if (state.isPlayerOpen && playing != null) {
                PlayerStage(
                    channel = playing,
                    sourceIndex = state.sourceIndex,
                    proxyMode = state.proxyMode,
                    proxyBase = state.activeProxyBase,
                    onSelectSource = viewModel::selectSource,
                    onClose = viewModel::clearSelection,
                )
            }

            TopBar(
                query = state.searchQuery,
                onQueryChange = viewModel::setSearchQuery,
                onOpenMenu = { showSettings = true },
            )

            ViewTabs(
                view = state.view,
                onSelect = viewModel::setView,
            )

            Box(modifier = Modifier.weight(1f)) {
                when (state.view) {
                    AppView.HOME -> HomeScreen(
                        channels = state.filteredChannels,
                        matches = state.feed.matches,
                        activeChannelId = state.activeChannel?.id,
                        favorites = state.favorites,
                        categoryPills = state.categoryPills,
                        activeGroup = state.activeGroup,
                        order = state.order,
                        favoritesOnly = state.favoritesOnly,
                        isLoading = state.isCatalogueLoading || state.isFeedLoading,
                        error = state.error,
                        onSelectChannel = viewModel::selectChannel,
                        onToggleFavorite = viewModel::toggleFavorite,
                        onSelectGroup = viewModel::setActiveGroup,
                        onSelectOrder = viewModel::setOrder,
                        onToggleFavoritesOnly = viewModel::toggleFavoritesOnly,
                        onSelectMatch = { match -> openMatch = match },
                        onRefresh = {
                            viewModel.loadCatalogue()
                            viewModel.refreshFeed()
                        },
                    )

                    AppView.CHANNELS -> HomeScreen(
                        channels = state.filteredChannels,
                        matches = emptyList(),
                        activeChannelId = state.activeChannel?.id,
                        favorites = state.favorites,
                        categoryPills = state.categoryPills,
                        activeGroup = state.activeGroup,
                        order = state.order,
                        favoritesOnly = state.favoritesOnly,
                        isLoading = state.isCatalogueLoading,
                        error = state.error,
                        onSelectChannel = viewModel::selectChannel,
                        onToggleFavorite = viewModel::toggleFavorite,
                        onSelectGroup = viewModel::setActiveGroup,
                        onSelectOrder = viewModel::setOrder,
                        onToggleFavoritesOnly = viewModel::toggleFavoritesOnly,
                        onSelectMatch = {},
                        onRefresh = viewModel::loadCatalogue,
                    )

                    AppView.SPORTS -> SportsHubScreen(
                        matches = state.feed.matches,
                        leagues = SportsFormat.leaguesWithMatches(state.feed.matches),
                        activeLeague = activeLeague,
                        isLoading = state.isFeedLoading,
                        error = state.error,
                        onSelectLeague = { activeLeague = it },
                        onSelectMatch = { match -> openMatch = match },
                    )
                }
            }
        }

        // The match's stream picker.
        openMatch?.let { match ->
            MatchStreamSheet(
                match = match,
                servers = state.matchServers[match.id].orEmpty(),
                channels = viewModel.channelsForMatch(match),
                onSelectServer = { server ->
                    viewModel.selectMatchServer(server)
                    openMatch = null
                },
                onSelectChannel = { channel ->
                    viewModel.selectChannel(channel)
                    openMatch = null
                },
                onDismiss = { openMatch = null },
            )
        }

        // The settings.
        if (showSettings) {
            SettingsSheet(
                state = state,
                onDismiss = { showSettings = false },
                onSetProxyMode = viewModel::setProxyMode,
                onSetActiveProxy = viewModel::setActiveProxy,
                onLoadPlaylist = viewModel::loadPlaylist,
            )
        }
    }
}

/**
 * The three tabs.
 */
@Composable
private fun ViewTabs(
    view: AppView,
    modifier: Modifier = Modifier,
    onSelect: (AppView) -> Unit,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(Ink.Ink950)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(6.dp),
    ) {
        TabButton(
            label = "Home",
            active = view == AppView.HOME,
            onClick = { onSelect(AppView.HOME) },
        )

        TabButton(
            label = "Channels",
            active = view == AppView.CHANNELS,
            onClick = { onSelect(AppView.CHANNELS) },
        )

        TabButton(
            label = "Sports",
            active = view == AppView.SPORTS,
            onClick = { onSelect(AppView.SPORTS) },
        )
    }
}

/**
 * One tab.
 */
@Composable
private fun TabButton(
    label: String,
    active: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    FilterPill(
        label = label,
        active = active,
        modifier = modifier,
        onClick = onClick,
    )
}
