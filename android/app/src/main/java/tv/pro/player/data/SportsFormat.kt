package tv.pro.player.data

import tv.pro.player.model.Channel
import tv.pro.player.model.MatchStatus
import tv.pro.player.model.SportsMatch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Formatting helpers for the Sports Hub.
 *
 * These are pure functions with no Android and no Compose, so the countdown
 * can be exercised in plain JUnit. A port of the web app's
 * `src/utils/sportsFormat.ts`.
 */
object SportsFormat {

    /** How a countdown reads once the match has started. */
    data class Countdown(
        /** The text shown on the card, e.g. "01h 24m" or "Starts now". */
        val label: String,
        /** Whole days remaining. Zero when it is under a day away. */
        val days: Int,
        /** Whole hours remaining. */
        val hours: Int,
        /** Whole minutes remaining. */
        val minutes: Int,
        /** True once the kickoff time has passed. */
        val hasStarted: Boolean,
    )

    /** The time format the kickoff is shown in. */
    private val TIME_FORMAT: DateTimeFormatter =
        DateTimeFormatter.ofPattern("HH:mm", Locale.getDefault())

    /** The full format the kickoff is shown in on a long label. */
    private val LONG_FORMAT: DateTimeFormatter =
        DateTimeFormatter.ofPattern("EEE d MMM, HH:mm", Locale.getDefault())

    /**
     * Builds the countdown for a match.
     *
     * The countdown is only meaningful for an upcoming match: once the match
     * has kicked off, the clock on the card is the match minute, not a timer
     * to it.
     */
    fun countdownFor(match: SportsMatch, now: Long = System.currentTimeMillis()): Countdown {
        val kickoff = match.kickoffMillis
        if (kickoff == null) {
            return Countdown("Time to be confirmed", 0, 0, 0, false)
        }

        val remaining = kickoff - now

        if (remaining <= 0) {
            // Under a minute to go reads better as "Starts now" than as
            // "00h 00m".
            val soon = remaining > -60_000
            return Countdown(
                label = if (soon) "Starts now" else "Started",
                days = 0,
                hours = 0,
                minutes = 0,
                hasStarted = true,
            )
        }

        val totalMinutes = remaining / 60_000
        val days = (totalMinutes / (60 * 24)).toInt()
        val hours = ((totalMinutes % (60 * 24)) / 60).toInt()
        val minutes = (totalMinutes % 60).toInt()

        val label = when {
            days > 0 -> "${days}d ${hours.toString().padStart(2, '0')}h"
            hours > 0 -> "${hours.toString().padStart(2, '0')}h ${minutes.toString().padStart(2, '0')}m"
            else -> "${minutes.toString().padStart(2, '0')}m"
        }

        return Countdown(label, days, hours, minutes, false)
    }

    /**
     * Formats the local kickoff time.
     *
     * The time is shown in the viewer's own timezone — a kickoff at 15:00 UTC
     * is 20:00 in Berlin and 10:00 in New York, and the viewer's device knows
     * which of those they are in.
     */
    fun formatKickoff(kickoffMillis: Long?): String {
        if (kickoffMillis == null) return "Time to be confirmed"
        return TIME_FORMAT.format(Instant.ofEpochMilli(kickoffMillis).atZone(ZoneId.systemDefault()))
    }

    /**
     * Formats the kickoff as a full local date and time.
     */
    fun formatKickoffLong(kickoffMillis: Long?): String {
        if (kickoffMillis == null) return "Time to be confirmed"
        return LONG_FORMAT.format(Instant.ofEpochMilli(kickoffMillis).atZone(ZoneId.systemDefault()))
    }

    /**
     * The score as it is written on a card.
     *
     * A match that has not kicked off has no score, so nothing is shown rather
     * than "0 - 0" — which would be a claim about a game that has not been
     * played.
     */
    fun formatScore(match: SportsMatch): String {
        val home = match.homeScore ?: return ""
        val away = match.awayScore ?: return ""
        return "$home - $away"
    }

    /** The short status label shown on a card's badge. */
    fun statusLabel(status: MatchStatus): String = when (status) {
        MatchStatus.LIVE -> "LIVE"
        MatchStatus.UPCOMING -> "UPCOMING"
        MatchStatus.FINISHED -> "FULL TIME"
    }

    /** The headline of a match card — "Arsenal vs Chelsea". */
    fun matchTitle(match: SportsMatch): String =
        "${match.homeTeam.name} vs ${match.awayTeam.name}"

    /**
     * The leagues the hub offers as filter pills.
     *
     * Only the leagues that actually have a match in the feed are offered — an
     * empty pill is a dead end for the viewer.
     */
    fun leaguesWithMatches(matches: List<SportsMatch>): List<LeaguePill> {
        val counts = LinkedHashMap<String, LeaguePill>()

        for (match in matches) {
            val existing = counts[match.league.slug]
            if (existing != null) {
                counts[match.league.slug] = existing.copy(count = existing.count + 1)
            } else {
                counts[match.league.slug] = LeaguePill(
                    slug = match.league.slug,
                    shortName = match.league.shortName,
                    count = 1,
                )
            }
        }

        return counts.values.sortedWith(
            compareByDescending<LeaguePill> { it.count }.thenBy { it.shortName },
        )
    }

    /** The competition a match belongs to, as the canonical key. */
    fun matchCompetition(match: SportsMatch): String =
        Competitions.forEspnSlug(match.league.slug)

    /**
     * The channels that carry a match's competition.
     *
     * A broadcaster does not give one competition to one slot. The Premier
     * League in the Arab world is on beIN Sports 1, 2, 4 and 5 at once,
     * because the rights package covers all 380 matches and four channels
     * carry them between them. So a channel is offered for a match when the
     * competition is anywhere in the channel's list.
     *
     * The channels whose *own* competition is this one come first. A channel
     * that merely carries the competition alongside another one is a second
     * choice.
     */
    fun channelsForMatch(match: SportsMatch, channels: List<Channel>): List<Channel> {
        val competition = matchCompetition(match)
        if (competition.isEmpty()) return emptyList()

        return channels
            .filter { channelCarries(it, competition) }
            .sortedWith(
                compareBy<Channel> {
                    if (ChannelSorter.channelCompetition(it) == competition) 0 else 1
                }.thenBy { it.name },
            )
    }

    /**
     * The competitions a channel carries.
     *
     * The admin's own tag bounds the channel absolutely: a tag is the only
     * deliberate statement anybody has made about what the channel is *for*,
     * so nothing the curated map might have inferred from its name may widen
     * it beyond that.
     *
     * An untagged channel keeps its curated list. A broadcaster splits one
     * competition across several slots, and that is what the curated map
     * records.
     */
    fun channelCompetitions(channel: Channel): List<String> {
        val tagged = channel.attributes["sports-league"].orEmpty()
        val own = ChannelSorter.channelCompetition(channel)

        if (tagged.isNotEmpty()) return if (own.isNotEmpty()) listOf(own) else emptyList()

        val list = mutableListOf<String>()
        if (own.isNotEmpty()) list.add(own)

        for (competition in CompetitionOverrides.curatedCompetitions(channel.name)) {
            if (!list.contains(competition)) list.add(competition)
        }

        return list
    }

    /**
     * Whether a channel carries a competition.
     */
    fun channelCarries(channel: Channel, competition: String): Boolean {
        if (competition.isEmpty()) return false
        return channelCompetitions(channel).contains(competition)
    }

    /**
     * Whether a match has actually started, according to the clock rather than
     * the feed.
     *
     * The feed's own status is sometimes stale — a postponed match keeps
     * saying "pre" long after its kickoff time. A match with no parseable
     * kickoff time is left alone: there is no clock to judge it by.
     */
    fun hasKickoffPassed(match: SportsMatch, now: Long = System.currentTimeMillis()): Boolean {
        val kickoff = match.kickoffMillis ?: return false
        return kickoff <= now
    }

    /**
     * The status a match should be shown as.
     *
     * The clock wins over the feed's status, but only in one direction: a
     * match the feed calls live stays live.
     */
    fun effectiveStatus(
        match: SportsMatch,
        now: Long = System.currentTimeMillis(),
    ): MatchStatus {
        if (match.status == MatchStatus.UPCOMING && hasKickoffPassed(match, now)) {
            return MatchStatus.FINISHED
        }
        return match.status
    }

    /**
     * The next match that has not kicked off yet.
     *
     * "Next" means the one that kicks off soonest, which is not necessarily
     * the first in the feed.
     */
    fun nextUpcoming(matches: List<SportsMatch>): SportsMatch? {
        var soonest: SportsMatch? = null

        for (match in matches) {
            if (match.status != MatchStatus.UPCOMING) continue

            val current = soonest
            if (current == null) {
                soonest = match
                continue
            }

            val matchKickoff = match.kickoffMillis
            val soonestKickoff = current.kickoffMillis

            // A match with no kickoff time is not comparable, so it never
            // displaces one that has a real time.
            if (matchKickoff == null) continue
            if (soonestKickoff == null || matchKickoff < soonestKickoff) {
                soonest = match
            }
        }

        return soonest
    }
}

/**
 * A league offered as a filter pill.
 */
data class LeaguePill(
    /** The ESPN slug of the league. */
    val slug: String,
    /** The league's short name, as the pill shows it. */
    val shortName: String,
    /** How many matches the league has. */
    val count: Int,
)
