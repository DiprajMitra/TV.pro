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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import tv.pro.player.model.ProxyMode
import tv.pro.player.ui.TvProState
import tv.pro.player.ui.components.FilterPill
import tv.pro.player.ui.theme.Ink

/**
 * The settings.
 *
 * The proxy is the only setting that changes what the app *does*, so it gets
 * the most room. A playlist can be added from here too — the web app has a
 * loader for it, and a viewer on a phone needs the same door.
 */
@Composable
fun SettingsSheet(
    state: TvProState,
    modifier: Modifier = Modifier,
    onDismiss: () -> Unit,
    onSetProxyMode: (ProxyMode) -> Unit,
    onSetActiveProxy: (String) -> Unit,
    onLoadPlaylist: (String, String?) -> Unit,
) {
    var playlistUrl by remember { mutableStateOf("") }
    var playlistLabel by remember { mutableStateOf("") }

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
                    .heightIn(max = 600.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(Ink.Ink900)
                    .border(BorderStroke(1.dp, Ink.Border), RoundedCornerShape(16.dp))
                    .padding(16.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "Settings",
                        style = MaterialTheme.typography.headlineSmall,
                        color = Ink.Text,
                        modifier = Modifier.weight(1f),
                    )

                    IconButton(onClick = onDismiss) {
                        Icon(
                            imageVector = Icons.Filled.Close,
                            contentDescription = "Close",
                            tint = Ink.TextMuted,
                        )
                    }
                }

                Spacer(Modifier.height(12.dp))

                // The routing preference.
                Text(
                    text = "How streams are routed",
                    style = MaterialTheme.typography.labelSmall,
                    color = Ink.TextFaint,
                )

                Spacer(Modifier.height(6.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (mode in ProxyMode.entries) {
                        FilterPill(
                            label = when (mode) {
                                ProxyMode.AUTO -> "Automatic"
                                ProxyMode.PROXY -> "Always proxy"
                                ProxyMode.DIRECT -> "Always direct"
                            },
                            active = mode == state.proxyMode,
                            onClick = { onSetProxyMode(mode) },
                        )
                    }
                }

                Spacer(Modifier.height(6.dp))

                Text(
                    text = "Automatic tries the stream directly first and falls back to the proxy. " +
                        "Always proxy routes everything through the proxy; always direct never does.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Ink.TextFaint,
                )

                Spacer(Modifier.height(18.dp))

                // The proxy endpoints.
                Text(
                    text = "Proxy endpoint",
                    style = MaterialTheme.typography.labelSmall,
                    color = Ink.TextFaint,
                )

                Spacer(Modifier.height(6.dp))

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (endpoint in state.proxyEndpoints) {
                        val active = endpoint.id == state.activeProxyId
                        val shape = RoundedCornerShape(10.dp)

                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(shape)
                                .background(if (active) Ink.Accent.copy(alpha = 0.10f) else Ink.Ink800)
                                .border(
                                    BorderStroke(
                                        1.dp,
                                        if (active) Ink.Accent.copy(alpha = 0.45f) else Ink.Border,
                                    ),
                                    shape,
                                )
                                .clickable { onSetActiveProxy(endpoint.id) }
                                .padding(12.dp),
                        ) {
                            Text(
                                text = endpoint.label,
                                style = MaterialTheme.typography.bodyLarge,
                                color = Ink.Text,
                            )

                            if (endpoint.description.isNotEmpty()) {
                                Spacer(Modifier.height(2.dp))
                                Text(
                                    text = endpoint.description,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Ink.TextFaint,
                                )
                            }

                            Spacer(Modifier.height(3.dp))
                            Text(
                                text = endpoint.url,
                                style = MaterialTheme.typography.bodySmall,
                                color = Ink.TextFaint,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                Spacer(Modifier.height(18.dp))

                // The playlist loader.
                Text(
                    text = "Load a playlist",
                    style = MaterialTheme.typography.labelSmall,
                    color = Ink.TextFaint,
                )

                Spacer(Modifier.height(6.dp))

                OutlinedTextField(
                    value = playlistUrl,
                    onValueChange = { playlistUrl = it },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    label = {
                        Text(
                            text = "Playlist URL",
                            style = MaterialTheme.typography.bodySmall,
                        )
                    },
                    shape = RoundedCornerShape(10.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Ink.Ink800,
                        unfocusedContainerColor = Ink.Ink800,
                        focusedBorderColor = Ink.Accent.copy(alpha = 0.6f),
                        unfocusedBorderColor = Ink.Border,
                        focusedTextColor = Ink.Text,
                        unfocusedTextColor = Ink.Text,
                        focusedLabelColor = Ink.Accent,
                        unfocusedLabelColor = Ink.TextFaint,
                        cursorColor = Ink.Accent,
                    ),
                )

                Spacer(Modifier.height(8.dp))

                OutlinedTextField(
                    value = playlistLabel,
                    onValueChange = { playlistLabel = it },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    label = {
                        Text(
                            text = "Name (optional)",
                            style = MaterialTheme.typography.bodySmall,
                        )
                    },
                    shape = RoundedCornerShape(10.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Ink.Ink800,
                        unfocusedContainerColor = Ink.Ink800,
                        focusedBorderColor = Ink.Accent.copy(alpha = 0.6f),
                        unfocusedBorderColor = Ink.Border,
                        focusedTextColor = Ink.Text,
                        unfocusedTextColor = Ink.Text,
                        focusedLabelColor = Ink.Accent,
                        unfocusedLabelColor = Ink.TextFaint,
                        cursorColor = Ink.Accent,
                    ),
                )

                Spacer(Modifier.height(10.dp))

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(Ink.Accent)
                        .clickable(enabled = playlistUrl.isNotBlank()) {
                            onLoadPlaylist(playlistUrl.trim(), playlistLabel.trim().ifEmpty { null })
                            playlistUrl = ""
                            playlistLabel = ""
                            onDismiss()
                        }
                        .padding(vertical = 10.dp),
                    horizontalArrangement = Arrangement.Center,
                ) {
                    Text(
                        text = "Load playlist",
                        style = MaterialTheme.typography.labelLarge,
                        color = androidx.compose.ui.graphics.Color.White,
                    )
                }

                // The playlists already loaded.
                if (state.playlists.isNotEmpty()) {
                    Spacer(Modifier.height(18.dp))

                    Text(
                        text = "Loaded playlists",
                        style = MaterialTheme.typography.labelSmall,
                        color = Ink.TextFaint,
                    )

                    Spacer(Modifier.height(6.dp))

                    for (playlist in state.playlists) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = playlist.label,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Ink.Text,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = playlist.url,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Ink.TextFaint,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }

                Spacer(Modifier.height(20.dp))
            }
        }
    }
}
