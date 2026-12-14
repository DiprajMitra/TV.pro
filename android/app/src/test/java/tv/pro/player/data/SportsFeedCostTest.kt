package tv.pro.player.data

import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import tv.pro.player.model.MatchStatus
import tv.pro.player.model.SportsFeed
import tv.pro.player.model.SportsLeague
import tv.pro.player.model.SportsMatch
import tv.pro.player.model.SportsTeam
import tv.pro.player.net.HttpClient
import java.util.concurrent.atomic.AtomicInteger

/**
 * What the score feed costs.
 *
 * The feed is asked for every league on every date in the window, which is
 * dozens of requests. On a phone that cannot all happen at once: the radio
 * is saturated, the requests queue behind one another, and the calls that
 * time out are the ones carrying the live score.
 *
 * These tests pin the bound down, and pin down the rule that a failed fetch
 * does not blank the matches already on screen.
 */
class SportsFeedCostTest {

    /**
     * A client that counts how many requests are in flight at once.
     */
    private class CountingClient(
        private val body: String = """{"events": []}""",
    ) : HttpClient(okhttp3.OkHttpClient()) {

        val inFlight = AtomicInteger(0)
        val peak = AtomicInteger(0)
        val calls = AtomicInteger(0)

        override suspend fun getString(url: String): String {
            val now = inFlight.incrementAndGet()
            calls.incrementAndGet()

            // The peak is recorded under a lock so two requests that start
            // together cannot both read the same value and one of them be
            // lost.
            PEAK_LOCK.withLock {
                val current = peak.get()
                if (now > current) peak.set(now)
            }

            // The delay is what gives the other requests a chance to start,
            // so the peak is a real measurement rather than a lucky one.
            delay(5)

            inFlight.decrementAndGet()
            return body
        }
    }

    @Test
    fun `the feed does not open every request at once`() = runBlocking {
        val client = CountingClient()

        SportsApi.fetchScores(
            leagues = Competitions.feedLeagues(),
            dates = SportsApi.feedDates(),
            client = client,
        )

        assertTrue(
            "the fetch opened ${client.peak.get()} requests at once, which " +
                "saturates a phone's radio and makes the live score time out",
            client.peak.get() <= SportsApi.MAX_CONCURRENT_REQUESTS,
        )
    }

    @Test
    fun `the bound is a bound, not a suggestion`() = runBlocking {
        val client = CountingClient()

        SportsApi.fetchScores(
            leagues = Competitions.feedLeagues(),
            dates = SportsApi.feedDates(),
            client = client,
        )

        // Every league is asked for on every date, and every one of them is
        // answered. A bound that quietly stopped asking would look the same
        // on the peak measurement but would leave the hub empty.
        assertEquals(
            Competitions.feedLeagues().size * SportsApi.feedDates().size,
            client.calls.get(),
        )
    }

    @Test
    fun `the poll re-fetches fewer requests than the whole window`() {
        val now = java.time.Instant.parse("2026-12-14T12:00:00Z")

        // The one-minute poll re-fetches the live window. It is half the
        // window, so the poll costs half what a full fetch costs.
        assertEquals(
            SportsApi.liveDates(now).size * Competitions.feedLeagues().size,
            2 * Competitions.feedLeagues().size,
        )

        assertTrue(SportsApi.liveDates(now).size < SportsApi.feedDates(now).size)
    }

    @Test
    fun `the poll's window and the fixture window do not overlap`() {
        val now = java.time.Instant.parse("2026-12-14T12:00:00Z")

        // The poll re-fetches the live window every minute. The fixture
        // window is fetched once and then left alone until the calendar day
        // rolls over, so the two must not share a date — otherwise every
        // poll would be re-fetching a fixture window it already has.
        assertTrue(SportsApi.fixtureDates(now).none { SportsApi.liveDates(now).contains(it) })
    }

    @Test
    fun `the freshest copy of a match wins the merge`() {
        val stale = SportsFeed(
            listOf(match("live-1").copy(homeScore = 0)),
            emptyList(),
            emptyList(),
        )
        val fresh = SportsFeed(
            listOf(match("live-1").copy(homeScore = 3)),
            emptyList(),
            emptyList(),
        )

        // The live window is merged first, so the fresh copy wins.
        val merged = SportsApi.mergeFeeds(fresh, stale)

        assertEquals(1, merged.matches.size)
        assertEquals(3, merged.matches[0].homeScore)
    }

    @Test
    fun `a league with no events contributes no warning`() = runBlocking {
        val client = CountingClient()

        val feed = SportsApi.fetchScores(
            leagues = listOf(SportsLeague("eng.1", "Premier League", "Premier League", "EPL")),
            dates = listOf("20261214"),
            client = client,
        )

        assertTrue(feed.matches.isEmpty())
        assertTrue(feed.warnings.isEmpty())
    }

    // -----------------------------------------------------------------
    // A failed fetch must not blank the view
    // -----------------------------------------------------------------

    @Test
    fun `a failed fetch keeps the matches already on screen`() {
        val previous = SportsFeed(listOf(match("live-1")), emptyList(), emptyList())
        val failed = SportsFeed(emptyList(), emptyList(), listOf("Premier League: could not reach the feed."))

        val kept = SportsApi.keepIfEmpty(failed, previous)

        assertEquals(
            "the feed blanked the cards because the network hiccuped",
            1,
            kept.matches.size,
        )
        assertEquals("live-1", kept.matches[0].id)
    }

    @Test
    fun `a failed fetch still reports why`() {
        val previous = SportsFeed(listOf(match("live-1")), emptyList(), emptyList())
        val failed = SportsFeed(emptyList(), emptyList(), listOf("Premier League: could not reach the feed."))

        val kept = SportsApi.keepIfEmpty(failed, previous)

        assertEquals(1, kept.warnings.size)
        assertTrue(kept.warnings.first().contains("could not reach the feed"))
    }

    @Test
    fun `a genuinely quiet schedule is not a failure`() {
        val previous = SportsFeed(emptyList(), emptyList(), emptyList())
        val quiet = SportsFeed(emptyList(), emptyList(), emptyList())

        val kept = SportsApi.keepIfEmpty(quiet, previous)

        assertTrue(kept.matches.isEmpty())
        assertTrue(kept.warnings.isEmpty())
    }

    @Test
    fun `a fetch with matches replaces the old ones`() {
        val previous = SportsFeed(listOf(match("old")), emptyList(), emptyList())
        val fresh = SportsFeed(listOf(match("new")), emptyList(), emptyList())

        val kept = SportsApi.keepIfEmpty(fresh, previous)

        assertEquals(1, kept.matches.size)
        assertEquals("new", kept.matches[0].id)
    }

    private companion object {
        val PEAK_LOCK = Mutex()
    }

    /**
     * A match to put in a feed.
     */
    private fun match(id: String): SportsMatch = SportsMatch(
        id = id,
        league = SportsLeague("eng.1", "English Premier League", "Premier League", "EPL"),
        homeTeam = SportsTeam("Home", "HOM", ""),
        awayTeam = SportsTeam("Away", "AWY", ""),
        homeScore = null,
        awayScore = null,
        status = MatchStatus.LIVE,
        minute = "45'",
        kickoffTime = "2026-12-14T15:00Z",
        venue = "",
        note = "",
    )
}
