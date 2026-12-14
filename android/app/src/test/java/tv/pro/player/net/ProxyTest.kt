package tv.pro.player.net

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The proxy URL helpers.
 *
 * These are the same assertions the web app's `verify:proxy-urls` script
 * makes. The rules matter: wrapping a wrapped URL has to be a no-op, or the
 * player ends up fetching a URL that points at itself.
 */
class ProxyTest {

    @Test
    fun `a base is normalised`() {
        assertEquals("https://a.example", Proxy.normalizeBase("https://a.example/"))
    }

    @Test
    fun `a base under a path keeps the path`() {
        assertEquals("https://a.example/proxy", Proxy.normalizeBase("https://a.example/proxy/"))
    }

    @Test
    fun `an empty base is not usable`() {
        assertNull(Proxy.normalizeBase(""))
    }

    @Test
    fun `a non-http base is not usable`() {
        assertNull(Proxy.normalizeBase("ftp://a.example"))
    }

    @Test
    fun `a nonsense base is not usable`() {
        assertNull(Proxy.normalizeBase("not a url"))
    }

    // -----------------------------------------------------------------
    // Wrapping a URL
    // -----------------------------------------------------------------

    @Test
    fun `the URL is wrapped`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val wrapped = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://known.example",
        )

        assertTrue(wrapped.contains("stream.example"))
        assertTrue(wrapped.contains("?url="))
    }

    @Test
    fun `the target survives the encoding`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val wrapped = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://known.example",
        )

        val encoded = wrapped.substringAfter("?url=")
        assertEquals("https://stream.example/live.m3u8", decodeUrlComponent(encoded))
    }

    @Test
    fun `a URL is not wrapped when the proxy is off`() {
        assertEquals(
            "https://a.example/x",
            Proxy.getProxiedUrl("https://a.example/x", false),
        )
    }

    @Test
    fun `an empty URL is left alone`() {
        assertEquals("", Proxy.getProxiedUrl("", true))
    }

    // -----------------------------------------------------------------
    // Wrapping is idempotent
    // -----------------------------------------------------------------

    @Test
    fun `a wrapped URL is recognised`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val wrapped = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://known.example",
        )

        assertTrue(Proxy.isProxiedUrl(wrapped))
    }

    @Test
    fun `wrapping a wrapped URL changes nothing`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val wrapped = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://known.example",
        )

        assertEquals(wrapped, Proxy.getProxiedUrl(wrapped, true, "https://known.example"))
    }

    @Test
    fun `the wrapped URL unwraps to the original`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val wrapped = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://known.example",
        )

        assertEquals("https://stream.example/live.m3u8", Proxy.unwrapProxiedUrl(wrapped))
    }

    @Test
    fun `an unwrapped URL does not unwrap`() {
        assertNull(Proxy.unwrapProxiedUrl("https://stream.example/x"))
    }

    // -----------------------------------------------------------------
    // An unregistered base
    // -----------------------------------------------------------------

    @Test
    fun `an unregistered base still wraps the URL`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val unregistered = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://unregistered.example",
        )

        assertTrue(unregistered.contains("unregistered.example"))
    }

    @Test
    fun `an unregistered base is still recognised as a proxy`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val unregistered = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://unregistered.example",
        )

        assertTrue(Proxy.isProxiedUrl(unregistered, "https://unregistered.example"))
    }

    @Test
    fun `wrapping through an unregistered base twice changes nothing`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val unregistered = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://unregistered.example",
        )

        assertEquals(
            unregistered,
            Proxy.getProxiedUrl(unregistered, true, "https://unregistered.example"),
        )
    }

    @Test
    fun `without the base the unregistered proxy is not recognised`() {
        Proxy.setKnownProxyBases(listOf("https://known.example"))

        val unregistered = Proxy.getProxiedUrl(
            "https://stream.example/live.m3u8",
            true,
            "https://unregistered.example",
        )

        assertFalse(Proxy.isProxiedUrl(unregistered))
    }

    // -----------------------------------------------------------------
    // Several bases at once
    // -----------------------------------------------------------------

    @Test
    fun `both bases wrap the URL`() {
        Proxy.setKnownProxyBases(listOf("https://one.example", "https://two.example"))

        val throughOne = Proxy.getProxiedUrl("https://stream.example/a.m3u8", true, "https://one.example")
        val throughTwo = Proxy.getProxiedUrl("https://stream.example/a.m3u8", true, "https://two.example")

        assertTrue(throughOne != throughTwo)
    }

    @Test
    fun `both bases are recognised`() {
        Proxy.setKnownProxyBases(listOf("https://one.example", "https://two.example"))

        val throughOne = Proxy.getProxiedUrl("https://stream.example/a.m3u8", true, "https://one.example")
        val throughTwo = Proxy.getProxiedUrl("https://stream.example/a.m3u8", true, "https://two.example")

        assertTrue(Proxy.isProxiedUrl(throughOne))
        assertTrue(Proxy.isProxiedUrl(throughTwo))
    }

    @Test
    fun `a URL wrapped through one base is not re-wrapped through another`() {
        Proxy.setKnownProxyBases(listOf("https://one.example", "https://two.example"))

        val throughOne = Proxy.getProxiedUrl("https://stream.example/a.m3u8", true, "https://one.example")

        assertEquals(
            throughOne,
            Proxy.getProxiedUrl(throughOne, true, "https://two.example"),
        )
    }

    /**
     * Decodes a percent-encoded query component.
     *
     * `java.net.URLDecoder` is form-decoding — it turns `+` into a space —
     * and the proxy's encoding is not form encoding, so the two are not the
     * same and the decoder is written out here.
     */
    private fun decodeUrlComponent(value: String): String {
        val bytes = java.io.ByteArrayOutputStream()
        var index = 0

        while (index < value.length) {
            val char = value[index]
            if (char == '%' && index + 2 < value.length) {
                bytes.write(value.substring(index + 1, index + 3).toInt(16))
                index += 3
            } else {
                bytes.write(char.code)
                index += 1
            }
        }

        return bytes.toString("UTF-8")
    }
}
