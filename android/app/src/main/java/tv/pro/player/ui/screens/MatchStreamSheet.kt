package tv.pro.player.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import tv.pro.player.model.Channel
import tv.pro.player.model.FeaturedMatchLink
import tv.pro.player.model.SportsMatch
import tv.pro.player.ui.components.EmptyState
import tv.pro.player.ui.theme.Ink

/**
 * The picker that offers a match's streams.
 *
 * Two sources, in order: the servers the admin attached to the match by hand,
 * and the catalogue's own channels that carry the match's competition. The
 * admin's servers come first because they are the deliberate answer; the
 * catalogue channels are the fallback that is always there.
 */
@Composable
fun MatchStreamSheet(
    match: SportsMatch,
    servers: List<FeaturedMatchLink>,
    channels: List<Channel>,
    modifier: Modifier = Modifier,
    onSelectServer: (FeaturedMatchLink) -> Unit,
    onSelectChannel: (Channel) -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            modifier = modifier
                .fillMaxWidth()
                .padding(16.dp),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 560.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(Ink.Ink900)
                    .border(BorderStroke(1.dp, Ink.Border), RoundedCornerShape(16.dp))
                    .padding(16.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.Top,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = match.league.name,
                            style = MaterialTheme.typography.labelSmall,
                            color = Ink.TextFaint,
                        )

                        Spacer(Modifier.height(3.dp))

                        Text(
                            text = "${match.homeTeam.name} vs ${match.awayTeam.name}",
                            style = MaterialTheme.typography.titleLarge,
                            color = Ink.Text,
                        )

                        if (match.venue.isNotEmpty()) {
                            Spacer(Modifier.height(3.dp))
                            Text(
                                text = match.venue,
                                style = MaterialTheme.typography.bodySmall,
                                color = Ink.TextFaint,
                            )
                        }
                    }

                    IconButton(onClick = onDismiss) {
                        Icon(
                            imageVector = Icons.Filled.Close,
                            contentDescription = "Close",
                            tint = Ink.TextMuted,
                        )
                    }
                }

                Spacer(Modifier.height(14.dp))

                if (servers.isEmpty() && channels.isEmpty()) {
                    EmptyState(
                        title = "No streams carry this match yet.",
                        detail = "The admin has not attached a server, and no channel in the catalogue carries this competition.",
                    )
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (servers.isNotEmpty()) {
                            item { SheetHeading("Attached servers") }

                            items(servers, key = { "server-${it.id}" }) { server ->
                                StreamRow(
                                    title = server.label,
                                    detail = server.url,
                                    onClick = { onSelectServer(server) },
                                )
                            }
                        }

                        if (channels.isNotEmpty()) {
                            item { SheetHeading("Channels carrying it") }

                            items(channels, key = { "channel-${it.id}" }) { channel ->
                                StreamRow(
                                    title = channel.name,
                                    detail = channel.group,
                                    onClick = { onSelectChannel(channel) },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * The heading inside the sheet.
 */
@Composable
private fun SheetHeading(
    text: String,
    modifier: Modifier = Modifier,
) {
    Text(
        text = text.uppercase(),
        style = MaterialTheme.typography.labelSmall,
        color = Ink.TextFaint,
        modifier = modifier.padding(top = 6.dp, bottom = 2.dp),
    )
}

/**
 * One tappable stream.
 */
@Composable
private fun StreamRow(
    title: String,
    detail: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(10.dp)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Ink.Ink800)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                style = MaterialTheme.typography.bodyLarge,
                color = Ink.Text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )

            if (detail.isNotEmpty()) {
                Text(
                    text = detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = Ink.TextFaint,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
