package tv.pro.player.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import tv.pro.player.model.Channel
import tv.pro.player.model.StreamSource

/**
 * The channel list's ordering and its category pills.
 *
 * These are the same assertions the web app's `verify:channel-sort` script
 * makes.
 */
class ChannelSortTest {

    @Test
    fun `there are four sort options`() {
        assertEquals(4, ChannelOrder.entries.size)
    }

    @Test
    fun `every sort option has a label`() {
        assertTrue(ChannelOrder.entries.all { it.label.isNotBlank() })
    }

    // -----------------------------------------------------------------
    // Sorting by name
    // -----------------------------------------------------------------

    @Test
    fun `the channels are in alphabetical order`() {
        val named = listOf(
            channel("1", "Zulu Sports", "Sports"),
            channel("2", "Alpha Sports", "Sports"),
            channel("3", "Mike Sports", "Sports"),
        )

        assertEquals(
            listOf("Alpha Sports", "Mike Sports", "Zulu Sports"),
            ChannelSorter.sort(named, ChannelOrder.NAME).map { it.name },
        )
    }

    @Test
    fun `the caller's list is not reordered in place`() {
        val named = listOf(
            channel("1", "Zulu Sports", "Sports"),
            channel("2", "Alpha Sports", "Sports"),
            channel("3", "Mike Sports", "Sports"),
        )
        val original = named.map { it.id }

        ChannelSorter.sort(named, ChannelOrder.NAME)

        assertEquals(original, named.map { it.id })
    }

    @Test
    fun `the comparison ignores case`() {
        val mixed = listOf(
            channel("1", "banana", "Sports"),
            channel("2", "Apple", "Sports"),
        )

        assertEquals("Apple", ChannelSorter.sort(mixed, ChannelOrder.NAME).first().name)
    }

    // -----------------------------------------------------------------
    // Sorting by league
    // -----------------------------------------------------------------

    @Test
    fun `the competitions are ordered by importance`() {
        val leagues = listOf(
            channel("1", "Sky Sports Premier League", "Sports"),
            channel("2", "Real Madrid TV", "Sports"),
            channel("3", "Bayern TV", "Sports"),
            channel("4", "Zulu Sports", "Sports"),
            channel("5", "Uefa Champions League TV", "Sports"),
        )

        val sorted = ChannelSorter.sort(leagues, ChannelOrder.LEAGUE).map { it.name }

        assertEquals("Uefa Champions League TV", sorted[0])
        assertEquals("Sky Sports Premier League", sorted[1])
        assertEquals("Real Madrid TV", sorted[2])
        assertEquals("Bayern TV", sorted[3])
        assertEquals("Zulu Sports", sorted[4])
    }

    @Test
    fun `the league tag wins over the group`() {
        val tagged = listOf(
            channel("1", "Plain", "Sports"),
            channel("2", "Tagged", "Sports", mapOf("sports-league" to "Premier League")),
        )

        assertEquals("Tagged", ChannelSorter.sort(tagged, ChannelOrder.LEAGUE).first().name)
    }

    @Test
    fun `a competition named inside a phrase is matched`() {
        val embedded = listOf(
            channel("1", "Plain", "Sports"),
            channel("2", "Embedded", "UK | Premier League | Sports"),
        )

        assertEquals("Embedded", ChannelSorter.sort(embedded, ChannelOrder.LEAGUE).first().name)
    }

    @Test
    fun `a competition named in the channel name is matched`() {
        val namedLeague = listOf(
            channel("1", "Plain", "Sports"),
            channel("2", "Sky Sports Premier League", "Sports"),
        )

        assertEquals(
            "Sky Sports Premier League",
            ChannelSorter.sort(namedLeague, ChannelOrder.LEAGUE).first().name,
        )
    }

    @Test
    fun `a club name stands for its competition`() {
        val byClub = listOf(
            channel("1", "Plain", "Sports"),
            channel("2", "Bayern TV", "Sports"),
            channel("3", "Real Madrid TV", "Sports"),
            channel("4", "Juventus TV", "Sports"),
        )

        assertEquals(
            listOf("Real Madrid TV", "Juventus TV", "Bayern TV", "Plain"),
            ChannelSorter.sort(byClub, ChannelOrder.LEAGUE).map { it.name },
        )
    }

    @Test
    fun `a club name is matched on word boundaries`() {
        val notAClub = listOf(
            channel("1", "Bayernsberg Sport", "Sports"),
            channel("2", "Real Madrid TV", "Sports"),
        )

        assertEquals("Real Madrid TV", ChannelSorter.sort(notAClub, ChannelOrder.LEAGUE).first().name)
    }

    // -----------------------------------------------------------------
    // Sorting by featured
    // -----------------------------------------------------------------

    @Test
    fun `the curated streams come first`() {
        val featured = listOf(
            channel("1", "Plain One", "Sports"),
            channel("2", "Curated", "Featured / Live Matches", mapOf("admin-featured" to "true")),
            channel("3", "Plain Two", "Sports"),
        )

        assertEquals("Curated", ChannelSorter.sort(featured, ChannelOrder.FEATURED).first().name)
    }

    @Test
    fun `a channel carrying a match id leads`() {
        val withMatchId = listOf(
            channel("1", "Plain", "Sports"),
            channel("2", "Match Stream", "Sports", mapOf("sports-match-id" to "4001")),
        )

        assertEquals("Match Stream", ChannelSorter.sort(withMatchId, ChannelOrder.FEATURED).first().name)
    }

    // -----------------------------------------------------------------
    // Sorting by server count
    // -----------------------------------------------------------------

    @Test
    fun `the channel with the most servers comes first`() {
        val withServers = listOf(
            channel("1", "One Server", "Sports"),
            channel(
                "2",
                "Three Servers",
                "Sports",
                sources = listOf(
                    StreamSource("https://a.example/1.m3u8", "Server 1", order = 0),
                    StreamSource("https://a.example/2.m3u8", "Server 2", order = 1),
                    StreamSource("https://a.example/3.m3u8", "Server 3", order = 2),
                ),
            ),
        )

        assertEquals("Three Servers", ChannelSorter.sort(withServers, ChannelOrder.SERVERS).first().name)
    }

    @Test
    fun `a channel with no server list counts as one`() {
        val single = listOf(
            channel("1", "No List", "Sports"),
            channel(
                "2",
                "Two List",
                "Sports",
                sources = listOf(
                    StreamSource("https://a.example/x.m3u8", "Server 1", order = 0),
                    StreamSource("https://a.example/y.m3u8", "Server 2", order = 1),
                ),
            ),
        )

        assertEquals("Two List", ChannelSorter.sort(single, ChannelOrder.SERVERS).first().name)
    }

    // -----------------------------------------------------------------
    // The category pills
    // -----------------------------------------------------------------

    private val groups = listOf(
        channel("1", "One", "Sports"),
        channel("2", "Two", "News;Sports"),
        channel("3", "Three", "News"),
        channel("4", "Four", "Culture;Entertainment;Sports;Travel"),
        channel("5", "Five", "Featured / Live Matches"),
    )

    @Test
    fun `the categories are offered`() {
        val pills = ChannelSorter.categoryPills(groups)

        assertTrue(pills.contains("Sports"))
        assertTrue(pills.contains("News"))
        assertTrue(pills.contains("Culture"))
        assertTrue(pills.contains("Travel"))
    }

    @Test
    fun `a compound group is not offered as one pill`() {
        assertFalse(ChannelSorter.categoryPills(groups).any { it.contains(";") })
    }

    @Test
    fun `the featured group is offered whole`() {
        assertTrue(ChannelSorter.categoryPills(groups).contains("Featured / Live Matches"))
    }

    @Test
    fun `the featured group is pinned to the top`() {
        assertEquals("Featured / Live Matches", ChannelSorter.categoryPills(groups).first())
    }

    @Test
    fun `the counts are right`() {
        val counts = ChannelSorter.categoryCounts(groups)

        assertEquals(3, counts["Sports"])
        assertEquals(2, counts["News"])
    }

    // -----------------------------------------------------------------
    // Matching a channel to a category
    // -----------------------------------------------------------------

    @Test
    fun `a channel in the category matches`() {
        assertTrue(ChannelSorter.isInCategory(groups[0], "Sports"))
    }

    @Test
    fun `a channel outside the category does not match`() {
        assertFalse(ChannelSorter.isInCategory(groups[0], "News"))
    }

    @Test
    fun `a compound group puts the channel in each of its categories`() {
        assertTrue(ChannelSorter.isInCategory(groups[1], "News"))
        assertTrue(ChannelSorter.isInCategory(groups[1], "Sports"))
    }

    private fun channel(
        id: String,
        name: String,
        group: String,
        attributes: Map<String, String> = emptyMap(),
        sources: List<StreamSource>? = null,
    ): Channel = Channel(
        id = id,
        name = name,
        url = "https://a.example/$id.m3u8",
        group = group,
        attributes = attributes,
        sources = sources,
    )
}
