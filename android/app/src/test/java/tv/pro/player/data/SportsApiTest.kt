package tv.pro.player.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tv.pro.player.model.MatchStatus
import tv.pro.player.model.SportsFeed
import tv.pro.player.model.SportsLeague
import tv.pro.player.model.SportsMatch
import tv.pro.player.model.SportsTeam
import java.time.Instant

/**
 * The score feed.
 *
 * The feed's shape is not the app's shape, so the normaliser is where the
 * two are reconciled. These are the same assertions the web app's
 * `verify:sports-feed` script makes.
 */
class SportsApiTest {

    private val json = Json { ignoreUnknownKeys = true }

    // -----------------------------------------------------------------
    // The competitions the feed is asked for
    // -----------------------------------------------------------------

    @Test
    fun `the feed is asked for more than six competitions`() {
        assertTrue(Competitions.feedLeagues().size > 6)
    }

    @Test
    fun `the feed is asked for every competition the registry has a slug for`() {
        assertEquals(
            Competitions.ALL.count { it.espnSlug.isNotEmpty() },
            Competitions.feedLeagues().size,
        )
    }

    @Test
    fun `the competitions the feed could not cover have no slug`() {
        val uncovered = Competitions.ALL.filter { it.espnSlug.isEmpty() }.map { it.key }

        assertTrue(uncovered.contains("ekstraklasa"))
        assertTrue(uncovered.contains("serbian-superliga"))
    }

    @Test
    fun `the FA Cup uses the slug ESPN actually serves`() {
        assertTrue(Competitions.feedLeagues().any { it.slug == "eng.fa" })
    }

    @Test
    fun `no competition asks for a slug ESPN does not serve`() {
        val slugs = Competitions.feedLeagues().map { it.slug }

        assertFalse(slugs.contains("eng.fa_cup"))
        assertFalse(slugs.contains("pol.1"))
        assertFalse(slugs.contains("srb.1"))
    }

    @Test
    fun `the competitions are asked for in the viewer's order`() {
        val slugs = Competitions.feedLeagues().map { it.slug }

        assertEquals("uefa.champions", slugs[0])
        assertEquals("eng.1", slugs[1])
    }

    // -----------------------------------------------------------------
    // The date window
    // -----------------------------------------------------------------

    @Test
    fun `the live window is yesterday and today`() {
        val now = Instant.parse("2026-12-14T12:00:00Z")
        val live = SportsApi.liveDates(now)

        assertEquals(2, live.size)
        assertEquals("20261213", live[0])
        assertEquals("20261214", live[1])
    }

    @Test
    fun `the fixture window is tomorrow and the day after`() {
        val now = Instant.parse("2026-12-14T12:00:00Z")
        val fixtures = SportsApi.fixtureDates(now)

        assertEquals(2, fixtures.size)
        assertEquals("20261215", fixtures[0])
        assertEquals("20261216", fixtures[1])
    }

    @Test
    fun `the fixture day is today`() {
        val now = Instant.parse("2026-12-14T12:00:00Z")
        assertEquals("20261214", SportsApi.fixtureDay(now))
    }

    @Test
    fun `the two windows do not overlap`() {
        val now = Instant.parse("2026-12-14T12:00:00Z")
        val live = SportsApi.liveDates(now)
        val fixtures = SportsApi.fixtureDates(now)

        assertFalse(live.any { fixtures.contains(it) })
    }

    // -----------------------------------------------------------------
    // Normalising the feed
    // -----------------------------------------------------------------

    @Test
    fun `a match is normalised out of the feed's shape`() {
        val payload = json.parseToJsonElement(
            """
            {
              "events": [
                {
                  "id": "401",
                  "date": "2026-12-18T15:00Z",
                  "status": { "type": { "state": "pre", "shortDetail": "Sat, December 18th at 03:00 PM EST" } },
                  "competitions": [
                    {
                      "date": "2026-12-18T15:00Z",
                      "venue": { "fullName": "Emirates Stadium" },
                      "competitors": [
                        {
                          "homeAway": "home",
                          "score": "2",
                          "team": { "displayName": "Arsenal", "abbreviation": "ARS", "logo": "ars.png" }
                        },
                        {
                          "homeAway": "away",
                          "score": "1",
                          "team": { "displayName": "Chelsea", "abbreviation": "CHE", "logo": "che.png" }
                        }
                      ]
                    }
                  ]
                }
              ]
            }
            """.trimIndent(),
        ) as JsonObject

        val (matches, warnings) = SportsApi.normalizeScoreboard(
            payload,
            SportsLeague("eng.1", "English Premier League", "Premier League", "EPL"),
        )

        assertTrue(warnings.isEmpty())
        assertEquals(1, matches.size)

        val match = matches[0]
        assertEquals("401", match.id)
        assertEquals("Arsenal", match.homeTeam.name)
        assertEquals("Chelsea", match.awayTeam.name)
        assertEquals(2, match.homeScore)
        assertEquals(1, match.awayScore)
        assertEquals(MatchStatus.UPCOMING, match.status)
        assertEquals("Emirates Stadium", match.venue)
        assertEquals("ars.png", match.homeTeam.badge)
    }

    @Test
    fun `a match that has not kicked off has no score`() {
        val payload = json.parseToJsonElement(
            """
            {
              "events": [
                {
                  "id": "402",
                  "status": { "type": { "state": "pre" } },
                  "competitions": [
                    {
                      "date": "2026-12-18T15:00Z",
                      "competitors": [
                        { "homeAway": "home", "score": "", "team": { "displayName": "A" } },
                        { "homeAway": "away", "score": "", "team": { "displayName": "B" } }
                      ]
                    }
                  ]
                }
              ]
            }
            """.trimIndent(),
        ) as JsonObject

        val (matches, _) = SportsApi.normalizeScoreboard(
            payload,
            SportsLeague("eng.1", "English Premier League", "Premier League", "EPL"),
        )

        assertEquals(1, matches.size)
        assertNull(matches[0].homeScore)
        assertNull(matches[0].awayScore)
    }

    @Test
    fun `a live match keeps the feed's own clock`() {
        val payload = json.parseToJsonElement(
            """
            {
              "events": [
                {
                  "id": "403",
                  "status": { "type": { "state": "in", "shortDetail": "67'" } },
                  "competitions": [
                    {
                      "date": "2026-12-18T15:00Z",
                      "competitors": [
                        { "homeAway": "home", "score": "1", "team": { "displayName": "A" } },
                        { "homeAway": "away", "score": "0", "team": { "displayName": "B" } }
                      ]
                    }
                  ]
                }
              ]
            }
            """.trimIndent(),
        ) as JsonObject

        val (matches, _) = SportsApi.normalizeScoreboard(
            payload,
            SportsLeague("eng.1", "English Premier League", "Premier League", "EPL"),
        )

        assertEquals(MatchStatus.LIVE, matches[0].status)
        assertEquals("67'", matches[0].minute)
    }

    @Test
    fun `an event with no teams is skipped`() {
        val payload = json.parseToJsonElement(
            """
            {
              "events": [
                { "id": "404", "status": { "type": { "state": "pre" } }, "competitions": [] }
              ]
            }
            """.trimIndent(),
        ) as JsonObject

        val (matches, warnings) = SportsApi.normalizeScoreboard(
            payload,
            SportsLeague("eng.1", "English Premier League", "Premier League", "EPL"),
        )

        assertTrue(matches.isEmpty())
        assertEquals(1, warnings.size)
    }

    @Test
    fun `a league with no events is not an error`() {
        val payload = json.parseToJsonElement("""{"events": []}""") as JsonObject

        val (matches, warnings) = SportsApi.normalizeScoreboard(
            payload,
            SportsLeague("eng.1", "English Premier League", "Premier League", "EPL"),
        )

        assertTrue(matches.isEmpty())
        assertTrue(warnings.isEmpty())
    }

    // -----------------------------------------------------------------
    // Merging the two windows
    // -----------------------------------------------------------------

    @Test
    fun `the merged feed holds both windows`() {
        val live = SportsFeed(listOf(match("live-1")), emptyList(), listOf("Champions League: could not reach the feed."))
        val fixtures = SportsFeed(listOf(match("fixture-1"), match("live-1")), emptyList(), emptyList())

        val merged = SportsApi.mergeFeeds(live, fixtures)

        assertEquals(2, merged.matches.size)
    }

    @Test
    fun `the live copy of a duplicated match wins`() {
        val live = SportsFeed(listOf(match("live-1")), emptyList(), emptyList())
        val fixtures = SportsFeed(listOf(match("live-1")), emptyList(), emptyList())

        val merged = SportsApi.mergeFeeds(live, fixtures)

        assertEquals(1, merged.matches.size)
        assertEquals("live-1", merged.matches[0].id)
    }

    @Test
    fun `the merged feed keeps the warnings`() {
        val live = SportsFeed(listOf(match("live-1")), emptyList(), listOf("Champions League: could not reach the feed."))
        val fixtures = SportsFeed(listOf(match("fixture-1")), emptyList(), emptyList())

        val merged = SportsApi.mergeFeeds(live, fixtures)

        assertEquals(1, merged.warnings.size)
    }

    // -----------------------------------------------------------------
    // Grouping
    // -----------------------------------------------------------------

    @Test
    fun `the matches are grouped by status`() {
        val matches = listOf(
            match("live", MatchStatus.LIVE),
            match("upcoming", MatchStatus.UPCOMING),
            match("finished", MatchStatus.FINISHED),
        )

        val (live, upcoming, finished) = SportsApi.groupMatches(matches)

        assertEquals(1, live.size)
        assertEquals(1, upcoming.size)
        assertEquals(1, finished.size)
    }

    @Test
    fun `the live group comes first`() {
        val matches = listOf(
            match("finished", MatchStatus.FINISHED),
            match("live", MatchStatus.LIVE),
        )

        val (live, _, _) = SportsApi.groupMatches(matches)

        assertEquals("live", live.first().id)
    }

    // -----------------------------------------------------------------
    // The clock, not the feed
    // -----------------------------------------------------------------

    @Test
    fun `a past kickoff has passed`() {
        val match = match("past", MatchStatus.UPCOMING, "2026-12-13T15:00Z")
        assertTrue(SportsFormat.hasKickoffPassed(match, now = 1_797_249_600_000L))
    }

    @Test
    fun `a future kickoff has not passed`() {
        val match = match("future", MatchStatus.UPCOMING, "2026-12-20T15:00Z")
        assertFalse(SportsFormat.hasKickoffPassed(match, now = 1_797_249_600_000L))
    }

    @Test
    fun `an unparseable kickoff is left alone`() {
        val match = match("unknown", MatchStatus.UPCOMING, "not a date")
        assertFalse(SportsFormat.hasKickoffPassed(match, now = 1_797_249_600_000L))
    }

    @Test
    fun `a stale upcoming status becomes finished`() {
        val match = match("stale", MatchStatus.UPCOMING, "2026-12-13T15:00Z")
        assertEquals(
            MatchStatus.FINISHED,
            SportsFormat.effectiveStatus(match, now = 1_797_249_600_000L),
        )
    }

    @Test
    fun `a live status stays live`() {
        val match = match("live", MatchStatus.LIVE, "2026-12-13T15:00Z")
        assertEquals(
            MatchStatus.LIVE,
            SportsFormat.effectiveStatus(match, now = 1_797_249_600_000L),
        )
    }

    // -----------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------

    private fun match(
        id: String,
        status: MatchStatus = MatchStatus.UPCOMING,
        kickoff: String = "2026-12-18T15:00Z",
    ): SportsMatch = SportsMatch(
        id = id,
        league = SportsLeague("eng.1", "English Premier League", "Premier League", "EPL"),
        homeTeam = SportsTeam("Home", "HOM", ""),
        awayTeam = SportsTeam("Away", "AWY", ""),
        homeScore = null,
        awayScore = null,
        status = status,
        minute = "",
        kickoffTime = kickoff,
        venue = "",
        note = "",
    )
}
