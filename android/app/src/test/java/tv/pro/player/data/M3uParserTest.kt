package tv.pro.player.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The pure M3U parser.
 *
 * The parser decides how many channels a viewer gets out of a playlist, and
 * the playlists in the wild are untidy: the `#EXTINF` line may carry no
 * `tvg-id` and no `tvg-logo`, the name may be in a script that has no Latin
 * characters at all, and blank lines may sit between entries.
 *
 * These are the same assertions the web app's `verify:m3u` script makes, so
 * the two ports cannot drift apart silently.
 */
class M3uParserTest {

    // -----------------------------------------------------------------
    // Recognising a playlist
    // -----------------------------------------------------------------

    @Test
    fun `a playlist with the header is recognised`() {
        assertTrue(M3uParser.looksLikePlaylist("#EXTM3U\n"))
    }

    @Test
    fun `a playlist with only entries is recognised`() {
        assertTrue(M3uParser.looksLikePlaylist("#EXTINF:-1,Channel\n"))
    }

    @Test
    fun `a header after blank lines is recognised`() {
        assertTrue(M3uParser.looksLikePlaylist("\n\n#EXTM3U\n"))
    }

    @Test
    fun `a header behind a byte-order mark is recognised`() {
        assertTrue(M3uParser.looksLikePlaylist("﻿#EXTM3U\n"))
    }

    @Test
    fun `a playlist served as txt is recognised`() {
        assertTrue(M3uParser.looksLikePlaylist("#EXTM3U\n#EXTINF:-1,A\n"))
    }

    @Test
    fun `an HTML page is not a playlist`() {
        assertFalse(M3uParser.looksLikePlaylist("<!doctype html><html></html>"))
    }

    @Test
    fun `an empty body is not a playlist`() {
        assertFalse(M3uParser.looksLikePlaylist(""))
    }

    @Test
    fun `a body with only an EXT VLC option is not a playlist`() {
        assertFalse(M3uParser.looksLikePlaylist("#EXTVLCOPT:http-agent\n"))
    }

    @Test
    fun `a plain list of URLs is not a playlist`() {
        assertFalse(M3uParser.looksLikePlaylist("http://example.com/a.m3u8\n"))
    }

    // -----------------------------------------------------------------
    // A bare #EXTINF
    // -----------------------------------------------------------------

    @Test
    fun `a bare EXTINF is read in full`() {
        val bare = M3uParser.parseM3U(
            "#EXTM3U\n#EXTINF:-1 group-title=\"Sports\",Channel Name\nhttp://example.com/one.m3u8\n",
        )

        assertEquals(1, bare.channels.size)
        assertEquals("Channel Name", bare.channels[0].name)
        assertEquals("Sports", bare.channels[0].group)
        assertEquals("", bare.channels[0].tvgId)
        assertEquals("", bare.channels[0].logo)
        assertEquals("http://example.com/one.m3u8", bare.channels[0].url)
        assertTrue(bare.warnings.isEmpty())
    }

    // -----------------------------------------------------------------
    // Non-Latin channel names
    // -----------------------------------------------------------------

    @Test
    fun `non-Latin names survive`() {
        val utf8 = M3uParser.parseM3U(
            listOf(
                "#EXTM3U",
                "#EXTINF:-1 group-title=\"Sports\",体育频道",
                "http://example.com/sports.m3u8",
                "",
                "#EXTINF:-1,বাংলা চ্যানেল",
                "http://example.com/bangla.m3u8",
                "",
            ).joinToString("\n"),
        )

        assertEquals(2, utf8.channels.size)
        assertEquals("体育频道", utf8.channels[0].name)
        assertEquals("বাংলা চ্যানেল", utf8.channels[1].name)
    }

    @Test
    fun `a non-Latin name does not get its stream URL as an id`() {
        val utf8 = M3uParser.parseM3U(
            "#EXTM3U\n#EXTINF:-1,体育频道\nhttp://example.com/sports.m3u8\n" +
                "#EXTINF:-1,বাংলা চ্যানেল\nhttp://example.com/bangla.m3u8\n",
        )

        assertNotEquals("http://example.com/sports.m3u8", utf8.channels[0].id)
        assertNotEquals("http://example.com/bangla.m3u8", utf8.channels[1].id)
        assertNotEquals(utf8.channels[0].id, utf8.channels[1].id)
    }

    @Test
    fun `the ids are stable across parses`() {
        val first = M3uParser.parseM3U("#EXTINF:-1,体育频道\nhttp://example.com/sports.m3u8\n")
        val second = M3uParser.parseM3U("#EXTINF:-1,体育频道\nhttp://example.com/sports.m3u8\n")

        assertEquals(first.channels[0].id, second.channels[0].id)
    }

    @Test
    fun `a Latin name is slugged`() {
        val latin = M3uParser.parseM3U("#EXTINF:-1,Sports Channel\nhttp://example.com/a.m3u8\n")
        assertEquals("sports-channel", latin.channels[0].id)
    }

    @Test
    fun `a tvg-id is preferred`() {
        val withTvg = M3uParser.parseM3U("#EXTINF:-1 tvg-id=\"abc\",体育频道\nhttp://example.com/a.m3u8\n")
        assertEquals("abc", withTvg.channels[0].id)
    }

    // -----------------------------------------------------------------
    // Blank lines and stray entries
    // -----------------------------------------------------------------

    @Test
    fun `blank lines are ignored`() {
        val spaced = M3uParser.parseM3U(
            listOf(
                "#EXTM3U",
                "",
                "#EXTINF:-1,First",
                "",
                "http://example.com/one.m3u8",
                "",
                "",
                "#EXTINF:-1,Second",
                "http://example.com/two.m3u8",
                "",
            ).joinToString("\n"),
        )

        assertEquals(2, spaced.channels.size)
        assertEquals("First", spaced.channels[0].name)
        assertEquals("Second", spaced.channels[1].name)
        assertTrue(spaced.warnings.isEmpty())
    }

    @Test
    fun `an orphan URL is not a channel`() {
        val orphan = M3uParser.parseM3U("#EXTM3U\nhttp://example.com/orphan.m3u8\n")

        assertEquals(0, orphan.channels.size)
        assertEquals(1, orphan.warnings.size)
    }

    @Test
    fun `a dangling entry is not a channel`() {
        val dangling = M3uParser.parseM3U("#EXTM3U\n#EXTINF:-1,Nothing\n")

        assertEquals(0, dangling.channels.size)
        assertEquals(1, dangling.warnings.size)
    }

    // -----------------------------------------------------------------
    // Attributes
    // -----------------------------------------------------------------

    @Test
    fun `the attribute forms are read`() {
        val attributes = M3uParser.parseAttributes(
            "tvg-id=\"one\" tvg-logo='two.png' group-title=\"Three\"",
        )

        assertEquals("one", attributes["tvg-id"])
        assertEquals("two.png", attributes["tvg-logo"])
        assertEquals("Three", attributes["group-title"])
    }

    @Test
    fun `a comma in the name is kept`() {
        val comma = M3uParser.parseM3U(
            "#EXTINF:-1 tvg-id=\"x\",Channel, With Comma\nhttp://example.com/a.m3u8\n",
        )

        assertEquals("Channel, With Comma", comma.channels[0].name)
    }

    @Test
    fun `a quoted comma is kept in the attribute`() {
        val quotedComma = M3uParser.parseM3U(
            "#EXTINF:-1 tvg-logo=\"http://example.com/a,b.png\",Channel Name\n" +
                "http://example.com/a.m3u8\n",
        )

        assertEquals("http://example.com/a,b.png", quotedComma.channels[0].logo)
        assertEquals("Channel Name", quotedComma.channels[0].name)
    }

    // -----------------------------------------------------------------
    // Groups
    // -----------------------------------------------------------------

    @Test
    fun `the distinct groups are listed in order`() {
        val grouped = M3uParser.parseM3U(
            listOf(
                "#EXTM3U",
                "#EXTINF:-1 group-title=\"Sports\",One",
                "http://example.com/one.m3u8",
                "#EXTINF:-1 group-title=\"News\",Two",
                "http://example.com/two.m3u8",
                "#EXTINF:-1 group-title=\"Sports\",Three",
                "http://example.com/three.m3u8",
            ).joinToString("\n"),
        )

        assertEquals(listOf("Sports", "News"), M3uParser.extractGroups(grouped.channels))
    }
}
