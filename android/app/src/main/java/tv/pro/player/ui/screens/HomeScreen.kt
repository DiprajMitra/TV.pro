package tv.pro.player.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SwapVert
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import tv.pro.player.data.ChannelOrder
import tv.pro.player.model.Channel
import tv.pro.player.model.SportsMatch
import tv.pro.player.ui.components.ChannelRow
import tv.pro.player.ui.components.EmptyState
import tv.pro.player.ui.components.FilterPill
import tv.pro.player.ui.components.LoadingRow
import tv.pro.player.ui.components.MatchCard
import tv.pro.player.ui.theme.Ink

/**
 * The dashboard.
 *
 * This is what the viewer sees when they open the app: the matches that are
 * on right now across the top, the categories under them, and the channels in
 * a dense list below. The player sits above all of it, so picking anything
 * plays without losing the viewer's place.
 */
@Composable
fun HomeScreen(
    channels: List<Channel>,
    matches: List<SportsMatch>,
    activeChannelId: String?,
    favorites: Set<String>,
    categoryPills: List<String>,
    activeGroup: String,
    order: ChannelOrder,
    favoritesOnly: Boolean,
    isLoading: Boolean,
    error: String?,
    onSelectChannel: (Channel) -> Unit,
    onToggleFavorite: (Channel) -> Unit,
    onSelectGroup: (String) -> Unit,
    onSelectOrder: (ChannelOrder) -> Unit,
    onToggleFavoritesOnly: () -> Unit,
    onSelectMatch: (SportsMatch) -> Unit,
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (error != null) {
            item {
                ErrorBanner(
                    message = error,
                    onRetry = onRefresh,
                )
            }
        }

        // The live and upcoming matches.
        val featured = matches.take(12)
        if (featured.isNotEmpty()) {
            item {
                SectionHeading(
                    title = "On now",
                    detail = "${matches.size} matches",
                )
            }

            item {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(featured, key = { it.id }) { match ->
                        MatchCard(
                            match = match,
                            modifier = Modifier.width(260.dp),
                            onClick = { onSelectMatch(match) },
                        )
                    }
                }
            }
        } else if (isLoading) {
            item { LoadingRow("Loading the scores…") }
        }

        // The category strip.
        if (categoryPills.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    FilterPill(
                        label = "Favourites",
                        active = favoritesOnly,
                        count = favorites.size,
                        onClick = onToggleFavoritesOnly,
                    )
                }
            }

            item {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    item {
                        FilterPill(
                            label = "All",
                            active = activeGroup.isEmpty(),
                            onClick = { onSelectGroup("") },
                        )
                    }

                    items(categoryPills) { category ->
                        FilterPill(
                            label = category,
                            active = category == activeGroup,
                            onClick = { onSelectGroup(category) },
                        )
                    }
                }
            }
        }

        // The channels.
        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 14.dp, end = 6.dp, top = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Channels",
                    style = MaterialTheme.typography.titleLarge,
                    color = Ink.Text,
                    modifier = Modifier.weight(1f),
                )

                OrderMenu(
                    order = order,
                    onSelect = onSelectOrder,
                )
            }
        }

        if (isLoading && channels.isEmpty()) {
            item { LoadingRow("Loading the sports catalogue…") }
        } else if (channels.isEmpty()) {
            item {
                EmptyState(
                    title = "No channels match the filters.",
                    detail = "Clear the filters, or load a playlist of your own.",
                )
            }
        } else {
            items(channels, key = { it.id }) { channel ->
                ChannelRow(
                    channel = channel,
                    active = channel.id == activeChannelId,
                    favorite = favorites.contains(channel.id),
                    onClick = { onSelectChannel(channel) },
                    onToggleFavorite = { onToggleFavorite(channel) },
                    modifier = Modifier.padding(horizontal = 14.dp),
                )
            }
        }
    }
}

/**
 * The heading above a section.
 */
@Composable
private fun SectionHeading(
    title: String,
    modifier: Modifier = Modifier,
    detail: String? = null,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleLarge,
            color = Ink.Text,
            modifier = Modifier.weight(1f),
        )

        if (detail != null) {
            Text(
                text = detail,
                style = MaterialTheme.typography.bodySmall,
                color = Ink.TextFaint,
            )
        }
    }
}

/**
 * The error banner.
 *
 * A failure is shown with a way to try again rather than swallowed: a viewer
 * who sees an empty list and no explanation assumes the app is broken.
 */
@Composable
private fun ErrorBanner(
    message: String,
    modifier: Modifier = Modifier,
    onRetry: () -> Unit,
) {
    val shape = RoundedCornerShape(12.dp)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 4.dp)
            .clip(shape)
            .background(Ink.Live.copy(alpha = 0.10f))
            .border(BorderStroke(1.dp, Ink.Live.copy(alpha = 0.30f)), shape)
            .padding(start = 12.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = message,
            style = MaterialTheme.typography.bodySmall,
            color = Ink.Text,
            modifier = Modifier.weight(1f),
        )

        IconButton(onClick = onRetry) {
            Icon(
                imageVector = Icons.Filled.Refresh,
                contentDescription = "Try again",
                tint = Ink.Text,
            )
        }
    }
}

/**
 * The sort control.
 *
 * A dropdown rather than a row of pills: there are four orders, and four
 * pills do not fit on a phone beside the "Channels" heading.
 */
@Composable
private fun OrderMenu(
    order: ChannelOrder,
    modifier: Modifier = Modifier,
    onSelect: (ChannelOrder) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }

    Box(modifier = modifier) {
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(999.dp))
                .background(Color.White.copy(alpha = 0.05f))
                .border(BorderStroke(1.dp, Ink.Border), RoundedCornerShape(999.dp))
                .clickable { expanded = true }
                .padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = Icons.Filled.SwapVert,
                contentDescription = "Sort the channels",
                tint = Ink.TextMuted,
                modifier = Modifier.size(14.dp),
            )

            Spacer(Modifier.width(5.dp))

            Text(
                text = order.label,
                style = MaterialTheme.typography.labelMedium,
                color = Ink.TextMuted,
            )
        }

        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
        ) {
            for (option in ChannelOrder.entries) {
                DropdownMenuItem(
                    text = {
                        Text(
                            text = option.label,
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (option == order) Ink.Accent else Ink.Text,
                        )
                    },
                    onClick = {
                        expanded = false
                        onSelect(option)
                    },
                )
            }
        }
    }
}
