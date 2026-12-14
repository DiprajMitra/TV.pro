package tv.pro.player.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Fullscreen
import androidx.compose.material.icons.filled.FullscreenExit
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import tv.pro.player.data.M3uParser
import tv.pro.player.model.Channel
import tv.pro.player.model.ProxyMode
import tv.pro.player.net.Proxy
import tv.pro.player.ui.components.FilterPill
import tv.pro.player.ui.components.StatusBadge
import tv.pro.player.ui.theme.Ink

/**
 * The player.
 *
 * The player is a stage above the app's content, not a screen of its own: the
 * channel list stays visible underneath it, so picking a channel never costs
 * the viewer their place — the same arrangement the web app uses.
 */
@Composable
fun PlayerStage(
    channel: Channel,
    sourceIndex: Int,
    proxyMode: ProxyMode,
    proxyBase: String?,
    modifier: Modifier = Modifier,
    onSelectSource: (Int) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val configuration = LocalConfiguration.current

    val sources = remember(channel.id) { M3uParser.sourcesOf(channel) }
    val source = sources.getOrNull(sourceIndex.coerceIn(0, sources.lastIndex.coerceAtLeast(0)))

    var isFullscreen by remember { mutableStateOf(false) }
    var isBuffering by remember { mutableStateOf(true) }
    var errorText by remember { mutableStateOf<String?>(null) }

    // The URL the player actually opens. The proxy rules are applied here, at
    // the last moment, so the catalogue keeps the original URL and the
    // proxy can be changed without reloading the playlist.
    val playbackUrl = remember(source?.url, proxyMode, proxyBase) {
        source?.url?.let { url ->
            val useProxy = when (proxyMode) {
                ProxyMode.AUTO -> true
                ProxyMode.PROXY -> true
                ProxyMode.DIRECT -> false
            }
            Proxy.getProxiedUrl(url, useProxy, proxyBase)
        }
    }

    val player = remember(playbackUrl) {
        ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(context))
            .build()
            .apply {
                setMediaItem(MediaItem.fromUri(playbackUrl ?: "about:blank"))
                prepare()
                playWhenReady = true
            }
    }

    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                isBuffering = playbackState == Player.STATE_BUFFERING
            }

            override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                errorText = error.errorCodeName
                isBuffering = false
            }
        }

        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            player.release()
        }
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(Color.Black)
            .then(
                if (isFullscreen) {
                    Modifier.fillMaxSize()
                } else {
                    Modifier.aspectRatio(16f / 9f)
                },
            ),
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    this.player = player
                    useController = true
                    setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
                }
            },
            modifier = Modifier.fillMaxSize(),
            update = { view -> view.player = player },
        )

        if (isBuffering && errorText == null) {
            CircularProgressIndicator(
                color = Ink.Accent,
                strokeWidth = 2.dp,
                modifier = Modifier
                    .align(Alignment.Center)
                    .width(28.dp)
                    .height(28.dp),
            )
        }

        if (errorText != null) {
            Column(
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    text = "This stream did not start.",
                    style = MaterialTheme.typography.titleMedium,
                    color = Ink.Text,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = errorText.orEmpty(),
                    style = MaterialTheme.typography.bodySmall,
                    color = Ink.TextMuted,
                )
                if (sources.size > 1) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = "Try another server below.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Ink.TextFaint,
                    )
                }
            }
        }

        // The controls that sit over the picture.
        Row(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = { isFullscreen = !isFullscreen }) {
                Icon(
                    imageVector = if (isFullscreen) {
                        Icons.Filled.FullscreenExit
                    } else {
                        Icons.Filled.Fullscreen
                    },
                    contentDescription = if (isFullscreen) "Leave fullscreen" else "Fullscreen",
                    tint = Color.White.copy(alpha = 0.85f),
                )
            }

            IconButton(onClick = onClose) {
                Icon(
                    imageVector = Icons.Filled.Close,
                    contentDescription = "Close the player",
                    tint = Color.White.copy(alpha = 0.85f),
                )
            }
        }
    }

    // The information under the picture.
    if (!isFullscreen) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Ink.Ink900)
                .padding(horizontal = 14.dp, vertical = 12.dp),
        ) {
            Text(
                text = channel.name,
                style = MaterialTheme.typography.titleMedium,
                color = Ink.Text,
            )

            val group = channel.group.trim()
            if (group.isNotEmpty()) {
                Spacer(Modifier.height(2.dp))
                Text(
                    text = group,
                    style = MaterialTheme.typography.bodySmall,
                    color = Ink.TextFaint,
                )
            }

            // The server switcher.
            //
            // A channel with several servers is offered all of them, because
            // one server being down is the single most common failure and the
            // fix is one tap away.
            if (sources.size > 1) {
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    sources.forEachIndexed { index, item ->
                        FilterPill(
                            label = item.label.ifEmpty { "Server ${index + 1}" },
                            active = index == sourceIndex.coerceIn(0, sources.lastIndex),
                            onClick = { onSelectSource(index) },
                        )
                    }
                }
            }

            Spacer(Modifier.height(8.dp))

            Row(verticalAlignment = Alignment.CenterVertically) {
                // The server's own routing wins over the global preference:
                // a channel that says it must be fetched directly is saying
                // so for a reason the viewer cannot see.
                val effectiveMode = source?.proxyMode ?: proxyMode

                StatusBadge(
                    label = when (effectiveMode) {
                        ProxyMode.PROXY -> "VIA PROXY"
                        ProxyMode.DIRECT -> "DIRECT"
                        ProxyMode.AUTO -> "AUTO"
                    },
                    live = false,
                )

                if (source?.proxyMode != null) {
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "The server decides how this one is routed.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Ink.TextFaint,
                    )
                }
            }
        }
    }
}
