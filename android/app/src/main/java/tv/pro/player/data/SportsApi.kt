package tv.pro.player.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import tv.pro.player.model.MatchStatus
import tv.pro.player.model.SportsFeed
import tv.pro.player.model.SportsLeague
import tv.pro.player.model.SportsMatch
import tv.pro.player.model.SportsTeam
import tv.pro.player.net.HttpClient
import tv.pro.player.net.Proxy
import java.time.Instant
import java.time.ZoneOffset

/**
 * The live scores and fixtures engine.
 *
 * The feed is ESPN's public soccer scoreboard — a keyless, CORS-open JSON
 * endpoint that covers every league the hub cares about:
 *
 *   https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/scoreboard
 *
 * A port of the web app's `src/utils/sportsApi.ts`.
 */
object SportsApi {

    /** The base URL of the public scoreboard feed. */
    const val SCOREBOARD_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer"

    /** How long a scoreboard request may take before it is abandoned. */
    const val SCORES_TIMEOUT_MS = 12_000L

    /**
     * How many days ahead the hub looks for fixtures.
     *
     * A day of "upcoming" is what a viewer cares about — the match on
     * tonight. A week would fill the grid with matches nobody is going to
     * tune in for.
     */
    const val UPCOMING_WINDOW_DAYS = 2

    /**
     * How many scoreboard requests may be in flight at once.
     *
     * The feed is asked for every league and every date in the window, so
     * an unbounded fetch asks for dozens of requests at the same instant.
     * That is fine on a desk and terrible on a phone: the radio is
     * saturated, the requests queue behind one another, and the calls that
     * time out are the ones that would have carried the live score.
     *
     * Six at a time keeps the pipe busy without swamping it. The whole
     * fetch is 72 requests, so this is 12 rounds rather than one burst.
     */
    const val MAX_CONCURRENT_REQUESTS = 6

    /** The JSON parser the feed is read with. */
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    /**
     * The league used when a feed event names one the app does not know.
     */
    val UNKNOWN_LEAGUE = SportsLeague(
        slug = "unknown",
        name = "Football",
        shortName = "Football",
        abbreviation = "Football",
    )

    /**
     * Finds the league descriptor for a slug.
     *
     * The app's own list is the source of truth for the display names — the
     * feed's names are long ("Spanish LALIGA") and vary between seasons.
     */
    fun leagueFor(slug: String, feedLeagues: JsonArray? = null): SportsLeague {
        val known = Competitions.feedLeagues().firstOrNull { it.slug == slug }
        if (known != null) return known

        // A league the feed knows but the app does not have a constant for.
        // Its own name is better than "Football".
        val fromFeed = feedLeagues?.firstOrNull()?.jsonObject
        if (fromFeed != null) {
            val name = fromFeed.textField("name")?.trim()
                ?: fromFeed.textField("abbreviation")?.trim()
                ?: ""
            if (name.isNotEmpty()) {
                return SportsLeague(
                    slug = slug,
                    name = name,
                    shortName = fromFeed.textField("abbreviation")?.trim() ?: name,
                    abbreviation = (fromFeed.textField("abbreviation")?.trim() ?: name)
                        .take(10),
                )
            }
        }

        return UNKNOWN_LEAGUE
    }

    /**
     * Reads a team's badge.
     *
     * The feed nests the logo under `team.logo`; a few older events put it
     * flat on the competitor, so both are checked.
     */
    private fun badgeOf(competitor: JsonObject): String {
        val nested = competitor["team"]?.jsonObject?.textField("logo")
        if (!nested.isNullOrBlank()) return nested.trim()

        val flat = competitor.textField("logo")
        return flat?.trim() ?: ""
    }

    /**
     * Builds a team from its competitor block.
     *
     * The display name is preferred over the short one: "AFC Bournemouth" is
     * clearer on a match card than "BOU".
     */
    private fun teamOf(competitor: JsonObject?): SportsTeam {
        val team = competitor?.get("team")?.jsonObject
        return SportsTeam(
            name = team?.textField("displayName")?.trim()
                ?: team?.textField("name")?.trim()
                ?: team?.textField("shortDisplayName")?.trim()
                ?: "TBD",
            abbreviation = team?.textField("abbreviation")?.trim() ?: "",
            badge = if (competitor != null) badgeOf(competitor) else "",
        )
    }

    /**
     * Reads a score.
     *
     * The feed writes scores as strings, and a match that has not kicked off
     * has no score at all — which is different from a score of zero.
     */
    private fun scoreOf(competitor: JsonObject?): Int? {
        val raw = competitor?.get("score") ?: return null
        val primitive = raw as? JsonPrimitive ?: return null
        if (primitive.isString && primitive.content.isEmpty()) return null

        val parsed = primitive.content.toDoubleOrNull() ?: primitive.doubleOrNull
        return parsed?.toInt()
    }

    /**
     * Works out where a match is in its lifecycle.
     *
     * The feed's own `state` field is the authority: `pre` for a match that
     * has not kicked off, `in` for one in progress, `post` for one that is
     * over.
     */
    private fun statusOf(status: JsonObject?): MatchStatus {
        val type = status?.get("type")?.jsonObject
        val state = type?.textField("state")

        if (state == "pre") return MatchStatus.UPCOMING
        if (state == "in") return MatchStatus.LIVE
        if (state == "post") return MatchStatus.FINISHED

        // The state was missing or unfamiliar. The completion flag is the next
        // best thing; failing that, the match is treated as upcoming, which
        // is the safer error — it shows a countdown rather than a wrong
        // score.
        if (type?.get("completed")?.jsonPrimitive?.content == "true") {
            return MatchStatus.FINISHED
        }

        return MatchStatus.UPCOMING
    }

    /**
     * Reads the match clock.
     *
     * The feed's own formatting is kept verbatim — "67'", "HT", "FT".
     */
    private fun minuteOf(status: JsonObject?): String {
        val type = status?.get("type")?.jsonObject

        val detail = type?.textField("shortDetail")?.trim()
            ?: type?.textField("detail")?.trim()
            ?: status?.textField("displayClock")?.trim()
            ?: ""

        if (detail.isNotEmpty()) return detail

        // A finished match without a clock of its own is over.
        if (type?.get("completed")?.jsonPrimitive?.content == "true") return "FT"

        return ""
    }

    /**
     * Normalises one event into a match.
     *
     * Returns null for an event that cannot be understood — an event with no
     * id or no teams has nothing to show on a card.
     */
    fun normalizeMatch(event: JsonObject, league: SportsLeague): SportsMatch? {
        val id = event.textField("id")?.trim()
        if (id.isNullOrEmpty()) return null

        val competition = event["competitions"]?.jsonArray?.firstOrNull()?.jsonObject
        val competitors = competition?.get("competitors")?.jsonArray
        if (competitors == null || competitors.size < 2) return null

        val home = competitors.firstOrNull { it.jsonObject.textField("homeAway") == "home" }
            ?.jsonObject
            ?: competitors[0].jsonObject
        val away = competitors.firstOrNull { it.jsonObject.textField("homeAway") == "away" }
            ?.jsonObject
            ?: competitors[1].jsonObject

        // The status lives on the event, but some competitions only fill it in
        // on the competition — so both are read.
        val status = event["status"]?.jsonObject ?: competition["status"]?.jsonObject

        val kickoffTime = competition.textField("startDate")?.trim()
            ?: competition.textField("date")?.trim()
            ?: event.textField("date")?.trim()
            ?: ""

        val note = competition["notes"]?.jsonArray?.firstOrNull()
            ?.jsonObject?.textField("headline")?.trim()
            ?: competition.textField("altGameNote")?.trim()
            ?: ""

        return SportsMatch(
            id = id,
            league = league,
            homeTeam = teamOf(home),
            awayTeam = teamOf(away),
            homeScore = scoreOf(home),
            awayScore = scoreOf(away),
            status = statusOf(status),
            minute = minuteOf(status),
            kickoffTime = kickoffTime,
            venue = competition["venue"]?.jsonObject?.textField("fullName")?.trim() ?: "",
            note = note,
        )
    }

    /**
     * Normalises a whole scoreboard response.
     *
     * A league with no events is not an error — most leagues have no match on
     * a given day — so it simply contributes nothing.
     */
    fun normalizeScoreboard(payload: JsonElement, league: SportsLeague): Pair<List<SportsMatch>, List<String>> {
        val warnings = mutableListOf<String>()

        val board = payload as? JsonObject
        if (board == null) {
            return emptyList<SportsMatch>() to
                listOf("${league.shortName}: the feed sent nothing usable.")
        }

        val events = board["events"]?.jsonArray ?: JsonArray(emptyList())

        val matches = mutableListOf<SportsMatch>()
        for (event in events) {
            val obj = event as? JsonObject ?: continue
            val match = normalizeMatch(obj, league)
            if (match != null) {
                matches.add(match)
            } else {
                warnings.add("${league.shortName}: skipped a match it could not read.")
            }
        }

        return matches to warnings
    }

    /**
     * Builds the scoreboard URL for a league and date.
     *
     * The `dates` parameter asks the feed for one specific day. Without it the
     * feed returns "today" only, which would leave an evening match that
     * starts after midnight out of the upcoming list.
     */
    fun scoreboardUrl(league: SportsLeague, date: String? = null): String {
        val base = "$SCOREBOARD_BASE/${league.slug}/scoreboard"
        return if (date.isNullOrEmpty()) base else "$base?dates=$date"
    }

    /**
     * Formats a date as the `YYYYMMDD` the feed's date filter expects.
     */
    fun feedDate(date: Instant): String {
        val zoned = date.atZone(ZoneOffset.UTC)
        return "%04d%02d%02d".format(
            zoned.year,
            zoned.monthValue,
            zoned.dayOfMonth,
        )
    }

    /**
     * The dates the hub asks the feed for.
     *
     * Today, plus the days in the upcoming window. Yesterday is included too:
     * a match that kicked off late can still be finishing, and the feed's
     * "today" window is calendar-based rather than rolling.
     */
    fun feedDates(now: Instant = Instant.now()): List<String> =
        (-1..UPCOMING_WINDOW_DAYS).map { offset ->
            feedDate(now.atZone(ZoneOffset.UTC).plusDays(offset.toLong()).toInstant())
        }

    /**
     * The dates whose contents change minute by minute.
     *
     * Yesterday and today: a goal changes today's score, and a match that
     * kicked off at 23:50 is still being played at 00:10.
     */
    fun liveDates(now: Instant = Instant.now()): List<String> =
        listOf(-1L, 0L).map { offset ->
            feedDate(now.atZone(ZoneOffset.UTC).plusDays(offset).toInstant())
        }

    /**
     * The dates whose contents change at most once a day.
     *
     * Tomorrow and the day after: a fixture moves when a club reschedules
     * it, which happens once, at most, a day.
     */
    fun fixtureDates(now: Instant = Instant.now()): List<String> =
        listOf(1L, UPCOMING_WINDOW_DAYS.toLong()).map { offset ->
            feedDate(now.atZone(ZoneOffset.UTC).plusDays(offset).toInstant())
        }

    /**
     * The day the fixture window was last fetched for.
     */
    fun fixtureDay(now: Instant = Instant.now()): String =
        feedDate(now.atZone(ZoneOffset.UTC).toInstant())

    /**
     * Fetches one league's scoreboard.
     *
     * The feed is fetched directly first. When the direct fetch fails, the
     * request is retried through the CORS proxy.
     *
     * Returns the parsed matches, or an error message — the caller needs to
     * know which leagues answered so it can say "some leagues did not load".
     */
    private suspend fun fetchLeague(
        league: SportsLeague,
        date: String,
        proxyBase: String?,
        client: HttpClient,
    ): Pair<List<SportsMatch>, String?> {
        val url = scoreboardUrl(league, date)

        val body = try {
            client.getString(url)
        } catch (_: Exception) {
            // The direct fetch failed — most likely the network blocked it
            // rather than the feed being down. The proxy is worth a try.
            if (proxyBase.isNullOrEmpty()) return emptyList<SportsMatch>() to
                "${league.shortName}: could not reach the feed."

            try {
                client.getString(Proxy.getProxiedUrl(url, true, proxyBase))
            } catch (_: Exception) {
                return emptyList<SportsMatch>() to "${league.shortName}: could not reach the feed."
            }
        }

        val payload = try {
            json.parseToJsonElement(body)
        } catch (_: Exception) {
            return emptyList<SportsMatch>() to
                "${league.shortName}: the feed sent nothing usable."
        }

        // The feed's own league block is preferred over the requested one: it
        // carries the competition's own name.
        val feedLeagues = (payload as? JsonObject)?.get("leagues")?.jsonArray
        val feedLeague = leagueFor(league.slug, feedLeagues)

        val (matches, warnings) = normalizeScoreboard(payload, feedLeague)
        return matches to warnings.firstOrNull()
    }

    /**
     * Fetches every league's scores and fixtures.
     *
     * The leagues are fetched in parallel, and one league failing does not
     * fail the whole fetch — a partial answer with a warning is more useful
     * than no answer at all.
     *
     * The number of requests in flight at once is capped: the feed is asked
     * for every league on every date in the window, which is dozens of
     * requests, and a phone cannot run them all at the same time without
     * the live ones timing out behind the rest.
     */
    suspend fun fetchScores(
        leagues: List<SportsLeague> = Competitions.feedLeagues(),
        proxyBase: String? = null,
        dates: List<String> = feedDates(),
        client: HttpClient = HttpClient.instance,
    ): SportsFeed = coroutineScope {
        val gate = Semaphore(MAX_CONCURRENT_REQUESTS)

        val results = leagues.flatMap { league ->
            dates.map { date ->
                async(Dispatchers.IO) {
                    gate.withPermit { fetchLeague(league, date, proxyBase, client) }
                }
            }
        }.awaitAll()

        val matches = mutableListOf<SportsMatch>()
        val warnings = mutableListOf<String>()
        val seen = mutableSetOf<String>()

        for ((leagueMatches, error) in results) {
            if (error != null) {
                // The same league is asked for once per date, so a failure
                // repeats. It is reported once.
                if (!warnings.contains(error)) warnings.add(error)
                continue
            }

            for (match in leagueMatches) {
                // The same event can appear in more than one day's window
                // when a match runs past midnight. The first copy wins.
                if (!seen.add(match.id)) continue
                matches.add(match)
            }
        }

        SportsFeed(matches, leagues, warnings)
    }

    /**
     * Merges two feeds into one.
     *
     * The live window and the fixture window are fetched separately — one
     * changes every minute, the other once a day — but the viewer sees one
     * list. The same event can appear in both windows when a match runs past
     * midnight, and the freshest copy is the one that wins: the live copy
     * carries the running score, the future copy only the kickoff time.
     *
     * The first feed is the authoritative one. A match it carries wins over
     * the same match in the second feed, so the caller must pass the
     * *fresher* feed first — passing a stale one first would leave the
     * viewer looking at a score from a minute ago.
     */
    fun mergeFeeds(primary: SportsFeed, secondary: SportsFeed): SportsFeed {
        val seen = mutableSetOf<String>()
        val matches = mutableListOf<SportsMatch>()

        for (match in primary.matches + secondary.matches) {
            if (!seen.add(match.id)) continue
            matches.add(match)
        }

        val warnings = primary.warnings.toMutableList()
        for (warning in secondary.warnings) {
            if (!warnings.contains(warning)) warnings.add(warning)
        }

        return SportsFeed(
            matches = matches,
            leagues = if (primary.leagues.isNotEmpty()) primary.leagues else secondary.leagues,
            warnings = warnings,
        )
    }

    /**
     * Keeps the matches that are already on screen when a fetch comes back
     * empty.
     *
     * A feed that answers with nothing while it was carrying matches is a
     * failure, not an empty schedule — the network hiccuped, or the feed
     * went down. Replacing the matches with an empty list would take every
     * card off the screen, and the viewer would see the hub go blank every
     * time the connection dropped. A card whose score is a minute old is
     * better than no card at all.
     *
     * The warnings of the failed fetch are kept, so the viewer is told why
     * the scores might be stale.
     */
    fun keepIfEmpty(fresh: SportsFeed, previous: SportsFeed): SportsFeed =
        if (fresh.matches.isEmpty() && previous.matches.isNotEmpty()) {
            SportsFeed(
                matches = previous.matches,
                leagues = if (fresh.leagues.isNotEmpty()) fresh.leagues else previous.leagues,
                warnings = (fresh.warnings + previous.warnings).distinct(),
            )
        } else {
            fresh
        }

    /**
     * Sorts matches into the order the hub shows them.
     *
     * Live matches come first, then the nearest upcoming ones, then the most
     * recently finished. Within each group the earlier kickoff comes first.
     */
    fun sortMatches(matches: List<SportsMatch>): List<SportsMatch> {
        val rank = mapOf(
            MatchStatus.LIVE to 0,
            MatchStatus.UPCOMING to 1,
            MatchStatus.FINISHED to 2,
        )

        return matches.sortedWith(
            compareBy<SportsMatch> { rank[it.status] ?: 3 }
                .thenBy { it.kickoffMillis ?: Long.MAX_VALUE },
        ).let { sorted ->
            // The live group is ordered by its kickoff, and the finished group
            // reads best newest-first. Both are handled here rather than in
            // the comparator, because a single comparator cannot express
            // "ascending in one group, descending in another".
            val live = sorted.filter { it.status == MatchStatus.LIVE }
                .sortedBy { it.kickoffMillis ?: Long.MAX_VALUE }
            val upcoming = sorted.filter { it.status == MatchStatus.UPCOMING }
                .sortedBy { it.kickoffMillis ?: Long.MAX_VALUE }
            val finished = sorted.filter { it.status == MatchStatus.FINISHED }
                .sortedByDescending { it.kickoffMillis ?: Long.MIN_VALUE }

            live + upcoming + finished
        }
    }

    /**
     * Splits the matches into the three groups the hub renders.
     */
    fun groupMatches(matches: List<SportsMatch>): Triple<List<SportsMatch>, List<SportsMatch>, List<SportsMatch>> {
        val sorted = sortMatches(matches)

        val live = sorted.filter { it.status == MatchStatus.LIVE }
        val upcoming = sorted.filter { it.status == MatchStatus.UPCOMING }
        val completed = sorted.filter { it.status == MatchStatus.FINISHED }

        return Triple(live, upcoming, completed)
    }
}

/**
 * Reads a string field, treating a non-string as absent.
 */
internal fun JsonObject.textField(key: String): String? {
    val element = this[key] ?: return null
    val primitive = element as? JsonPrimitive ?: return null
    if (!primitive.isString) return null
    return primitive.content
}
