package tv.pro.player.model

/**
 * A league the score feed covers.
 *
 * The `slug` is the ESPN competition path segment — `eng.1` for the Premier
 * League — and is what the API request is built from.
 */
data class SportsLeague(
    /** Stable identifier, also the API path segment. */
    val slug: String,
    /** The full name, e.g. "English Premier League". */
    val name: String,
    /** The short name shown on the filter pills. */
    val shortName: String,
    /** The pill's even shorter label. */
    val abbreviation: String,
)

/** Where a team plays — the half of the pitch, used to lay the card out. */
enum class MatchSide { HOME, AWAY }

/** One of the two teams in a match. */
data class SportsTeam(
    /** The team's display name, e.g. "Arsenal". */
    val name: String,
    /** The three-letter abbreviation, e.g. "ARS". */
    val abbreviation: String,
    /** The team crest URL. Empty when the feed has none. */
    val badge: String,
)

/**
 * How far along a match is.
 */
enum class MatchStatus { LIVE, UPCOMING, FINISHED }

/** A single match, normalised out of the feed's own shape. */
data class SportsMatch(
    /** The feed's event id. Stable across refreshes, so it keys the attached servers. */
    val id: String,
    /** The league the match belongs to. */
    val league: SportsLeague,
    /** The home team. */
    val homeTeam: SportsTeam,
    /** The away team. */
    val awayTeam: SportsTeam,
    /** The home score. `null` before the match kicks off. */
    val homeScore: Int?,
    /** The away score. `null` before the match kicks off. */
    val awayScore: Int?,
    /** Where the match is in its lifecycle. */
    val status: MatchStatus,
    /**
     * The match clock, as the feed writes it.
     *
     * "67'", "HT", "FT" — the feed's own formatting, kept verbatim, because
     * a half-time break is not a number of minutes.
     */
    val minute: String,
    /** The kickoff time, as an ISO 8601 timestamp. */
    val kickoffTime: String,
    /** The venue's full name, e.g. "Emirates Stadium". */
    val venue: String,
    /** The head-to-head headline the feed publishes, e.g. "Matchweek 15". */
    val note: String,
) {
    /** The kickoff as epoch milliseconds, or `null` when it cannot be read. */
    val kickoffMillis: Long?
        get() = if (kickoffTime.isEmpty()) null else parseIsoMillis(kickoffTime)
}

/** The outcome of a score fetch. */
data class SportsFeed(
    /** Every match the feed returned, in the order it arrived. */
    val matches: List<SportsMatch>,
    /** The leagues that were asked for. */
    val leagues: List<SportsLeague>,
    /** Problems encountered while fetching. */
    val warnings: List<String>,
)

/**
 * Parses an ISO 8601 timestamp into epoch milliseconds.
 *
 * The feed writes timestamps with a `Z` suffix, but a few events carry an
 * offset instead. `java.time` reads both.
 */
internal fun parseIsoMillis(value: String): Long? = try {
    java.time.Instant.parse(value).toEpochMilli()
} catch (_: Exception) {
    try {
        java.time.OffsetDateTime.parse(value).toInstant().toEpochMilli()
    } catch (_: Exception) {
        null
    }
}
