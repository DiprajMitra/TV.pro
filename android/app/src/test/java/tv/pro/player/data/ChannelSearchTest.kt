package tv.pro.player.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import tv.pro.player.model.Channel

/**
 * The instant search.
 *
 * The search is token-based: the tokens may be given in any order, a token
 * matches the name or the group, and the results are ranked so the best
 * match comes first.
 */
class ChannelSearchTest {

    private val playlist = listOf(
        channel("1", "BT Sport 1", "Sports"),
        channel("2", "BT Sport 2", "Sports"),
        channel("3", "BT Sport 1 HD Extra", "Sports"),
        channel("4", "Sky Sports Main Event", "Sports"),
        channel("5", "Sky Sports F1", "Sports"),
        channel("6", "BBC One", "Entertainment"),
        channel("7", "BBC Two", "Entertainment"),
        channel("8", "CNN International", "News"),
    )

    @Test
    fun `a token query finds the channel`() {
        assertTrue(names(ChannelSearch.search(playlist, "bt 1")).contains("BT Sport 1"))
    }

    @Test
    fun `the tokens may be given in any order`() {
        assertTrue(names(ChannelSearch.search(playlist, "1 bt")).contains("BT Sport 1"))
    }

    @Test
    fun `the best match comes first`() {
        assertEquals("BT Sport 1", ChannelSearch.search(playlist, "bt 1").firstOrNull()?.name)
    }

    @Test
    fun `a partial word still matches`() {
        assertTrue(names(ChannelSearch.search(playlist, "spor")).contains("Sky Sports Main Event"))
    }

    @Test
    fun `a group is searched too`() {
        assertTrue(names(ChannelSearch.search(playlist, "news")).contains("CNN International"))
    }

    @Test
    fun `a token that appears nowhere finds nothing`() {
        assertEquals(0, ChannelSearch.search(playlist, "zzz").size)
    }

    @Test
    fun `a single digit does not match every channel`() {
        assertFalse(names(ChannelSearch.search(playlist, "1")).contains("BBC One"))
    }

    @Test
    fun `an empty query returns everything, in order`() {
        assertEquals(names(playlist), names(ChannelSearch.search(playlist, "")))
    }

    @Test
    fun `a query of only noise still filters`() {
        assertTrue(ChannelSearch.search(playlist, "hd").size < playlist.size)
    }

    @Test
    fun `the shortest matching name wins`() {
        val ordered = ChannelSearch.search(playlist, "sky")
        assertEquals("Sky Sports F1", ordered.firstOrNull()?.name)
    }

    @Test
    fun `an exact name match beats a partial one`() {
        val ordered = ChannelSearch.search(playlist, "bbc one")
        assertEquals("BBC One", ordered.firstOrNull()?.name)
    }

    @Test
    fun `a name match outranks a group-only match`() {
        val ordered = names(ChannelSearch.search(playlist, "sport")).take(2)
        assertEquals(listOf("BT Sport 1", "BT Sport 2"), ordered)
    }

    @Test
    fun `a channel that does not match scores below zero`() {
        assertTrue(ChannelSearch.score("BBC One", "Entertainment", "zzz") < 0)
    }

    @Test
    fun `an exact match scores higher than a partial one`() {
        assertTrue(
            ChannelSearch.score("BBC One", "News", "bbc one") >
                ChannelSearch.score("BBC One Extra", "News", "bbc one"),
        )
    }

    @Test
    fun `a name match scores higher than a group-only match`() {
        assertTrue(
            ChannelSearch.score("Sky Sports", "Other", "sky") >
                ChannelSearch.score("Channel Nine", "Sky", "sky"),
        )
    }

    private fun names(channels: List<Channel>): List<String> = channels.map { it.name }

    private fun channel(id: String, name: String, group: String): Channel = Channel(
        id = id,
        name = name,
        url = "https://a.example/$id.m3u8",
        group = group,
    )
}
