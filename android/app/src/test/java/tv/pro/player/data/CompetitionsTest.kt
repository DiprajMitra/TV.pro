package tv.pro.player.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tv.pro.player.model.Channel
import tv.pro.player.model.MatchStatus
import tv.pro.player.model.SportsLeague
import tv.pro.player.model.SportsMatch
import tv.pro.player.model.SportsTeam

/**
 * The competition registry and the bridge between the score feed and the
 * channel list.
 *
 * These are the same assertions the web app's `verify:competitions` script
 * makes.
 */
class CompetitionsTest {

    // -----------------------------------------------------------------
    // The registry
    // -----------------------------------------------------------------

    @Test
    fun `the registry holds the big competitions`() {
        assertTrue(Competitions.ALL.size >= 6)
    }

    @Test
    fun `every competition has a unique key`() {
        val keys = Competitions.ALL.map { it.key }
        assertEquals(keys.size, keys.toSet().size)
    }

    @Test
    fun `the Champions League slug is mapped`() {
        assertEquals("ucl", Competitions.forEspnSlug("uefa.champions"))
    }

    @Test
    fun `the Premier League slug is mapped`() {
        assertEquals("premier-league", Competitions.forEspnSlug("eng.1"))
    }

    @Test
    fun `La Liga's slug is mapped`() {
        assertEquals("la-liga", Competitions.forEspnSlug("esp.1"))
    }

    @Test
    fun `Serie A's slug is mapped`() {
        assertEquals("serie-a", Competitions.forEspnSlug("ita.1"))
    }

    @Test
    fun `the Bundesliga's slug is mapped`() {
        assertEquals("bundesliga", Competitions.forEspnSlug("ger.1"))
    }

    @Test
    fun `the Europa League's slug is mapped`() {
        assertEquals("uel", Competitions.forEspnSlug("uefa.europa"))
    }

    @Test
    fun `an unknown slug is not mapped`() {
        assertEquals("", Competitions.forEspnSlug("xyz.9"))
    }

    // -----------------------------------------------------------------
    // The names
    // -----------------------------------------------------------------

    @Test
    fun `the full name is matched`() {
        assertEquals("ucl", Competitions.of("UEFA Champions League"))
    }

    @Test
    fun `the short name is matched`() {
        assertEquals("ucl", Competitions.of("Champions League"))
    }

    @Test
    fun `the Premier League is matched`() {
        assertEquals("premier-league", Competitions.of("Sky Sports Premier League"))
    }

    @Test
    fun `La Liga is matched`() {
        assertEquals("la-liga", Competitions.of("beIN Sports 2 La Liga"))
    }

    @Test
    fun `LaLiga is matched`() {
        assertEquals("la-liga", Competitions.of("LaLiga"))
    }

    @Test
    fun `Serie A is matched`() {
        assertEquals("serie-a", Competitions.of("Radio TV Serie A"))
    }

    @Test
    fun `the Bundesliga is matched`() {
        assertEquals("bundesliga", Competitions.of("Eurosport Bundesliga"))
    }

    @Test
    fun `the Europa League is matched`() {
        assertEquals("uel", Competitions.of("UEFA Europa League"))
    }

    @Test
    fun `the FA Cup is matched`() {
        assertEquals("fa-cup", Competitions.of("FA Cup"))
    }

    @Test
    fun `the Copa del Rey is matched`() {
        assertEquals("copa-del-rey", Competitions.of("Copa del Rey"))
    }

    @Test
    fun `an empty text names nothing`() {
        assertEquals("", Competitions.of(""))
    }

    @Test
    fun `an unrelated text names nothing`() {
        assertEquals("", Competitions.of("Cinemax"))
    }

    @Test
    fun `a competition is matched on word boundaries`() {
        assertEquals("", Competitions.of("Bayernsberg"))
    }

    @Test
    fun `the comparison ignores case`() {
        assertEquals("premier-league", Competitions.of("PREMIER LEAGUE"))
    }

    // -----------------------------------------------------------------
    // The clubs
    // -----------------------------------------------------------------

    @Test
    fun `Bayern stands for the Bundesliga`() {
        assertEquals("bundesliga", Competitions.ofClub("Bayern TV"))
    }

    @Test
    fun `Real Madrid stands for La Liga`() {
        assertEquals("la-liga", Competitions.ofClub("Real Madrid TV"))
    }

    @Test
    fun `Juventus stands for Serie A`() {
        assertEquals("serie-a", Competitions.ofClub("Juventus TV"))
    }

    @Test
    fun `Arsenal stands for the Premier League`() {
        assertEquals("premier-league", Competitions.ofClub("Sky Sports Arsenal"))
    }

    @Test
    fun `PSG stands for the Champions League`() {
        assertEquals("ucl", Competitions.ofClub("PSG TV"))
    }

    @Test
    fun `a club is matched on word boundaries`() {
        assertEquals("", Competitions.ofClub("Bayernsberg"))
    }

    @Test
    fun `an unrelated name is no club`() {
        assertEquals("", Competitions.ofClub("Cinemax"))
    }

    // -----------------------------------------------------------------
    // The curated regional map
    // -----------------------------------------------------------------

    @Test
    fun `Eurosport 2 Italia is recognised`() {
        assertTrue(
            CompetitionOverrides.curatedCompetitions("Eurosport 2 Italia").contains("serie-a"),
        )
    }

    @Test
    fun `Eurosport 1 Portogallo is recognised`() {
        assertTrue(
            CompetitionOverrides.curatedCompetitions("Eurosport 1 Portogallo")
                .contains("primeira-liga"),
        )
    }

    @Test
    fun `Eurosport 3 Polska carries nothing`() {
        assertTrue(CompetitionOverrides.curatedCompetitions("Eurosport 3 Polska").isEmpty())
    }

    @Test
    fun `Inter Miami is not a club`() {
        assertEquals("", Competitions.ofClub("Inter Miami"))
    }

    @Test
    fun `Milan Fashion is not a club`() {
        assertEquals("", Competitions.ofClub("Milan Fashion"))
    }

    @Test
    fun `Inter TV is a club`() {
        assertEquals("serie-a", Competitions.ofClub("Inter TV"))
    }

    // -----------------------------------------------------------------
    // The channels that carry a match
    // -----------------------------------------------------------------

    @Test
    fun `the channels carrying the competition are found`() {
        val channels = listOf(
            channel("c1", "beIN Sports 2 La Liga", "Sports"),
            channel("c2", "Sky Sports Premier League", "Sports"),
            channel("c3", "beIN Sports 1", "Sports"),
            channel("c4", "La Liga TV", "Sports", mapOf("sports-league" to "La Liga")),
            channel("c5", "Some Random Channel", "Sports"),
        )

        val laLiga = SportsFormat.channelsForMatch(
            match("1", "esp.1", "Real Madrid", "Barcelona"),
            channels,
        )

        assertEquals(listOf("c1", "c4"), laLiga.map { it.id }.sorted())
    }

    @Test
    fun `a channel that carries nothing is not evidence`() {
        val channels = listOf(
            channel("c1", "beIN Sports 2 La Liga", "Sports"),
            channel("c5", "Some Random Channel", "Sports"),
        )

        val laLiga = SportsFormat.channelsForMatch(
            match("1", "esp.1", "Real Madrid", "Barcelona"),
            channels,
        )

        assertFalse(laLiga.any { it.id == "c5" })
    }

    @Test
    fun `a channel is offered for the competition it also carries`() {
        val channels = listOf(
            channel("m1", "beIN Sports 2", "Sports"),
            channel("m2", "Sky Sports Football", "Sports"),
        )

        val laLiga = SportsFormat.channelsForMatch(match("1", "esp.1", "A", "B"), channels)

        assertTrue(laLiga.any { it.id == "m1" })
    }

    @Test
    fun `a channel is offered for its own competition`() {
        val channels = listOf(
            channel("m1", "beIN Sports 2", "Sports"),
            channel("m2", "Sky Sports Football", "Sports"),
        )

        val premierLeague = SportsFormat.channelsForMatch(match("1", "eng.1", "A", "B"), channels)

        assertTrue(premierLeague.any { it.id == "m1" })
    }

    @Test
    fun `a channel is not offered for a competition it does not carry`() {
        val channels = listOf(
            channel("m1", "beIN Sports 2", "Sports"),
            channel("m2", "Sky Sports Football", "Sports"),
        )

        val serieA = SportsFormat.channelsForMatch(match("1", "ita.1", "A", "B"), channels)

        assertFalse(serieA.any { it.id == "m1" })
    }

    @Test
    fun `carrying is checked the same way everywhere`() {
        val bein = channel("m1", "beIN Sports 2", "Sports")

        assertTrue(SportsFormat.channelCarries(bein, "la-liga"))
        assertFalse(SportsFormat.channelCarries(bein, "serie-a"))
    }

    @Test
    fun `a match in an unknown league carries no channels`() {
        val channels = listOf(channel("c1", "beIN Sports 2 La Liga", "Sports"))

        assertTrue(SportsFormat.channelsForMatch(match("2", "xyz.9", "A", "B"), channels).isEmpty())
    }

    @Test
    fun `a differently spelled tag still matches the match`() {
        val channels = listOf(
            channel("c9", "Sky Sports EPL", "Sports", mapOf("sports-league" to "premier league")),
        )

        val spelled = SportsFormat.channelsForMatch(match("1", "eng.1", "Arsenal", "Chelsea"), channels)

        assertEquals(1, spelled.size)
    }

    // -----------------------------------------------------------------
    // The admin's tag bounds the channel
    // -----------------------------------------------------------------

    @Test
    fun `the admin's tag bounds the channel`() {
        val tagged = channel("t1", "beIN Sports 2", "Sports", mapOf("sports-league" to "bundesliga"))

        assertFalse(SportsFormat.channelCarries(tagged, "la-liga"))
        assertTrue(SportsFormat.channelCarries(tagged, "bundesliga"))
    }

    @Test
    fun `an untagged channel keeps its curated list`() {
        val untagged = channel("u1", "beIN Sports 2", "Sports")

        assertTrue(SportsFormat.channelCarries(untagged, "premier-league"))
        assertTrue(SportsFormat.channelCarries(untagged, "la-liga"))
    }

    // -----------------------------------------------------------------
    // The next fixture
    // -----------------------------------------------------------------

    @Test
    fun `the soonest fixture is found`() {
        val next = SportsFormat.nextUpcoming(
            listOf(
                match("late", "eng.1", "A", "B", MatchStatus.UPCOMING, "2026-12-25T15:00Z"),
                match("soon", "eng.1", "C", "D", MatchStatus.UPCOMING, "2026-12-18T15:00Z"),
            ),
        )

        assertEquals("soon", next?.id)
    }

    @Test
    fun `a live match is not the next fixture`() {
        val next = SportsFormat.nextUpcoming(
            listOf(
                match("live", "eng.1", "A", "B", MatchStatus.LIVE, "2026-12-18T15:00Z"),
                match("soon", "eng.1", "C", "D", MatchStatus.UPCOMING, "2026-12-19T15:00Z"),
            ),
        )

        assertEquals("soon", next?.id)
    }

    @Test
    fun `a finished match is not the next fixture`() {
        val next = SportsFormat.nextUpcoming(
            listOf(
                match("done", "eng.1", "A", "B", MatchStatus.FINISHED, "2026-12-17T15:00Z"),
                match("soon", "eng.1", "C", "D", MatchStatus.UPCOMING, "2026-12-19T15:00Z"),
            ),
        )

        assertEquals("soon", next?.id)
    }

    @Test
    fun `no upcoming match means none`() {
        assertEquals(null, SportsFormat.nextUpcoming(emptyList()))
    }

    @Test
    fun `only upcoming matches are considered`() {
        val next = SportsFormat.nextUpcoming(
            listOf(match("done", "eng.1", "A", "B", MatchStatus.FINISHED, "2026-12-17T15:00Z")),
        )

        assertEquals(null, next)
    }

    // -----------------------------------------------------------------
    // The feed
    // -----------------------------------------------------------------

    @Test
    fun `every competition with a slug is asked for`() {
        val slugs = Competitions.feedLeagues().map { it.slug }.toSet()
        val expected = Competitions.ALL.filter { it.espnSlug.isNotEmpty() }.map { it.espnSlug }.toSet()

        assertEquals(expected, slugs)
    }

    @Test
    fun `the three dead ESPN slugs are not asked for`() {
        val slugs = Competitions.feedLeagues().map { it.slug }

        // ESPN does not cover the Polish or the Serbian league, and the FA
        // Cup's slug is `eng.fa`, not `eng.fa_cup` — all three returned
        // HTTP 400 when they were asked for.
        assertFalse(slugs.contains("eng.fa_cup"))
        assertFalse(slugs.contains("pol.1"))
        assertFalse(slugs.contains("srb.1"))
    }

    @Test
    fun `the rank puts the Champions League first`() {
        assertEquals(0, Competitions.rank("ucl"))
    }

    // -----------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------

    private fun channel(
        id: String,
        name: String,
        group: String,
        attributes: Map<String, String> = emptyMap(),
    ): Channel = Channel(
        id = id,
        name = name,
        url = "http://example.com/$id.m3u8",
        group = group,
        attributes = attributes,
    )

    private fun match(
        id: String,
        slug: String,
        home: String,
        away: String,
        status: MatchStatus = MatchStatus.UPCOMING,
        kickoff: String = "2026-12-18T15:00Z",
    ): SportsMatch = SportsMatch(
        id = id,
        league = SportsLeague(slug, slug, slug, slug),
        homeTeam = SportsTeam(home, "HOM", ""),
        awayTeam = SportsTeam(away, "AWY", ""),
        homeScore = null,
        awayScore = null,
        status = status,
        minute = "",
        kickoffTime = kickoff,
        venue = "",
        note = "",
    )
}
