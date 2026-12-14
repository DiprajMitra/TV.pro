package tv.pro.player.ui.components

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import tv.pro.player.ui.theme.Ink

/**
 * The pill used for the category and league filters.
 *
 * The active pill is filled with the accent, the inactive ones are outlined
 * and dim — the same contrast the web dashboard uses.
 */
@Composable
fun FilterPill(
    label: String,
    active: Boolean,
    modifier: Modifier = Modifier,
    count: Int? = null,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(999.dp)

    Row(
        modifier = modifier
            .clip(shape)
            .background(if (active) Ink.Accent else Color.White.copy(alpha = 0.05f))
            .border(
                BorderStroke(
                    1.dp,
                    if (active) Color.Transparent else Ink.Border,
                ),
                shape,
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = if (active) Color.White else Ink.TextMuted,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
        )

        if (count != null) {
            Spacer(Modifier.width(6.dp))
            Text(
                text = count.toString(),
                style = MaterialTheme.typography.labelSmall,
                color = if (active) Color.White.copy(alpha = 0.7f) else Ink.TextFaint,
            )
        }
    }
}

/**
 * The badge on a match card — "LIVE", "UPCOMING" or "FULL TIME".
 */
@Composable
fun StatusBadge(
    label: String,
    live: Boolean,
    modifier: Modifier = Modifier,
) {
    val tint = if (live) Ink.Live else Ink.TextMuted

    Row(
        modifier = modifier
            .clip(RoundedCornerShape(999.dp))
            .background(tint.copy(alpha = 0.15f))
            .padding(horizontal = 7.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (live) {
            Box(
                Modifier
                    .size(6.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(Ink.Live),
            )
            Spacer(Modifier.width(5.dp))
        }

        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = tint,
            fontWeight = FontWeight.Bold,
        )
    }
}

/**
 * A team's crest.
 *
 * A channel with no logo gets a letter tile instead of a blank space, so
 * the card keeps its shape.
 */
@Composable
fun Crest(
    url: String,
    name: String,
    modifier: Modifier = Modifier,
    size: Int = 24,
) {
    val shape = RoundedCornerShape(6.dp)

    if (url.isNotEmpty()) {
        AsyncImage(
            model = url,
            contentDescription = null,
            contentScale = ContentScale.Fit,
            modifier = modifier
                .size(size.dp)
                .clip(shape),
        )
        return
    }

    Box(
        modifier = modifier
            .size(size.dp)
            .clip(shape)
            .background(Ink.Ink800),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = name.take(1).uppercase(),
            style = MaterialTheme.typography.labelSmall,
            color = Ink.TextMuted,
        )
    }
}

/**
 * The star that marks a favourite.
 */
@Composable
fun FavoriteButton(
    favorite: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Icon(
        imageVector = if (favorite) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
        contentDescription = if (favorite) "Remove from favourites" else "Add to favourites",
        tint = if (favorite) Ink.Live else Ink.TextFaint,
        modifier = modifier
            .size(28.dp)
            .clip(RoundedCornerShape(999.dp))
            .clickable(onClick = onClick)
            .padding(4.dp),
    )
}

/**
 * The spinner shown while a list is loading.
 */
@Composable
fun LoadingRow(
    label: String,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        CircularProgressIndicator(
            color = Ink.Accent,
            strokeWidth = 2.dp,
            modifier = Modifier.size(24.dp),
        )
        Spacer(Modifier.height(12.dp))
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = Ink.TextMuted,
        )
    }
}

/**
 * The message shown when a list has nothing in it.
 */
@Composable
fun EmptyState(
    title: String,
    modifier: Modifier = Modifier,
    detail: String? = null,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp, vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            color = Ink.TextMuted,
        )

        if (detail != null) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = detail,
                style = MaterialTheme.typography.bodySmall,
                color = Ink.TextFaint,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            )
        }
    }
}

/**
 * A single line of a channel's name, truncated.
 */
@Composable
fun ChannelName(
    name: String,
    modifier: Modifier = Modifier,
    maxLines: Int = 1,
) {
    Text(
        text = name,
        style = MaterialTheme.typography.bodyMedium,
        color = Ink.Text,
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier,
    )
}
