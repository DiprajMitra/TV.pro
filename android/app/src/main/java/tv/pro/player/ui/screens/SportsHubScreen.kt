package tv.pro.player.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import tv.pro.player.data.LeaguePill
import tv.pro.player.data.SportsApi
import tv.pro.player.model.SportsMatch
import tv.pro.player.ui.components.EmptyState
import tv.pro.player.ui.components.FilterPill
import tv.pro.player.ui.components.LoadingRow
import tv.pro.player.ui.components.MatchCard
import tv.pro.player.ui.theme.Ink

/**
 * The Sports Hub.
 *
 * The live matches, the fixtures and the finished games, each in its own
 * group. A group that is empty is not shown at all — an empty "Live" section
 * on a quiet afternoon tells the viewer nothing and takes the space that the
 * fixtures need.
 */
@Composable
fun SportsHubScreen(
    matches: List<SportsMatch>,
    leagues: List<LeaguePill>,
    activeLeague: String,
    isLoading: Boolean,
    error: String?,
    onSelectLeague: (String) -> Unit,
    onSelectMatch: (SportsMatch) -> Unit,
    modifier: Modifier = Modifier,
) {
    val filtered = if (activeLeague.isEmpty()) {
        matches
    } else {
        matches.filter { it.league.slug == activeLeague }
    }

    val (live, upcoming, finished) = SportsApi.groupMatches(filtered)

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (error != null) {
            item {
                Text(
                    text = error,
                    style = MaterialTheme.typography.bodySmall,
                    color = Ink.Warn,
                    modifier = Modifier.padding(horizontal = 14.dp),
                )
            }
        }

        // The league filter.
        if (leagues.isNotEmpty()) {
            item {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    item {
                        FilterPill(
                            label = "All",
                            active = activeLeague.isEmpty(),
                            onClick = { onSelectLeague("") },
                        )
                    }

                    items(leagues) { league ->
                        FilterPill(
                            label = league.shortName,
                            active = league.slug == activeLeague,
                            count = league.count,
                            onClick = { onSelectLeague(league.slug) },
                        )
                    }
                }
            }
        }

        if (isLoading && matches.isEmpty()) {
            item { LoadingRow("Loading the scores…") }
        }

        if (!isLoading && matches.isEmpty()) {
            item {
                EmptyState(
                    title = "No matches are scheduled right now.",
                    detail = "The feed has not answered, or there is nothing on today.",
                )
            }
        }

        if (live.isNotEmpty()) {
            item { GroupHeading("Live", live.size) }

            items(live, key = { it.id }) { match ->
                MatchCard(
                    match = match,
                    modifier = Modifier.padding(horizontal = 14.dp),
                    onClick = { onSelectMatch(match) },
                )
            }
        }

        if (upcoming.isNotEmpty()) {
            item { GroupHeading("Upcoming", upcoming.size) }

            items(upcoming, key = { it.id }) { match ->
                MatchCard(
                    match = match,
                    modifier = Modifier.padding(horizontal = 14.dp),
                    onClick = { onSelectMatch(match) },
                )
            }
        }

        if (finished.isNotEmpty()) {
            item { GroupHeading("Finished", finished.size) }

            items(finished, key = { it.id }) { match ->
                MatchCard(
                    match = match,
                    modifier = Modifier.padding(horizontal = 14.dp),
                    onClick = { onSelectMatch(match) },
                )
            }
        }
    }
}

/**
 * The heading of a match group.
 */
@Composable
private fun GroupHeading(
    title: String,
    count: Int,
    modifier: Modifier = Modifier,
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

        Text(
            text = count.toString(),
            style = MaterialTheme.typography.bodySmall,
            color = Ink.TextFaint,
        )
    }
}
