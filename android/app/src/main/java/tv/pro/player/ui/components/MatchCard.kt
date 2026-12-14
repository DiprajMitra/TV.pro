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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import tv.pro.player.data.SportsFormat
import tv.pro.player.model.MatchStatus
import tv.pro.player.model.SportsMatch
import tv.pro.player.ui.theme.Ink

/**
 * One match card.
 *
 * The card leads with the score when there is one and with a countdown when
 * there is not — a fixture that has not kicked off has no score, and showing
 * "0 - 0" would be a claim about a game that has not been played.
 */
@Composable
fun MatchCard(
    match: SportsMatch,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(14.dp)
    val status = SportsFormat.effectiveStatus(match)
    val countdown = SportsFormat.countdownFor(match)
    val score = SportsFormat.formatScore(match)

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Ink.Ink900)
            .border(BorderStroke(1.dp, Ink.Border), shape)
            .clickable(onClick = onClick)
            .padding(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = match.league.shortName,
                style = MaterialTheme.typography.labelSmall,
                color = Ink.TextFaint,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )

            StatusBadge(
                label = SportsFormat.statusLabel(status),
                live = status == MatchStatus.LIVE,
            )
        }

        Spacer(Modifier.height(10.dp))

        // The teams and the score.
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TeamColumn(
                name = match.homeTeam.name,
                badge = match.homeTeam.badge,
                alignment = Alignment.Start,
                modifier = Modifier.weight(1f),
            )

            Box(
                modifier = Modifier.width(72.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (score.isNotEmpty()) {
                    Text(
                        text = score,
                        style = MaterialTheme.typography.titleLarge,
                        color = Ink.Text,
                        textAlign = TextAlign.Center,
                    )
                } else {
                    Text(
                        text = countdown.label,
                        style = MaterialTheme.typography.labelMedium,
                        color = Ink.TextMuted,
                        textAlign = TextAlign.Center,
                    )
                }
            }

            TeamColumn(
                name = match.awayTeam.name,
                badge = match.awayTeam.badge,
                alignment = Alignment.End,
                modifier = Modifier.weight(1f),
            )
        }

        // The match clock, when there is one.
        if (status == MatchStatus.LIVE && match.minute.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            Text(
                text = match.minute,
                style = MaterialTheme.typography.labelMedium,
                color = Ink.Live,
            )
        }

        // The kickoff, for a fixture that has not started.
        if (status == MatchStatus.UPCOMING) {
            Spacer(Modifier.height(8.dp))
            Text(
                text = SportsFormat.formatKickoff(match.kickoffMillis),
                style = MaterialTheme.typography.bodySmall,
                color = Ink.TextFaint,
            )
        }
    }
}

/**
 * One side of a match card: the crest above the team's name.
 */
@Composable
private fun TeamColumn(
    name: String,
    badge: String,
    alignment: Alignment.Horizontal,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier,
        horizontalAlignment = alignment,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier.fillMaxWidth(),
            contentAlignment = when (alignment) {
                Alignment.End -> Alignment.CenterEnd
                Alignment.Center -> Alignment.Center
                else -> Alignment.CenterStart
            },
        ) {
            Crest(url = badge, name = name, size = 30)
        }

        Spacer(Modifier.height(6.dp))

        Text(
            text = name,
            style = MaterialTheme.typography.bodySmall,
            color = Ink.Text,
            textAlign = when (alignment) {
                Alignment.End -> TextAlign.End
                Alignment.Center -> TextAlign.Center
                else -> TextAlign.Start
            },
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
