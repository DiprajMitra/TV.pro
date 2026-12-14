package tv.pro.player.net

import tv.pro.player.model.ProxyEndpoint
import tv.pro.player.model.ProxyMode
import java.net.URI

/**
 * CORS proxy helpers.
 *
 * A port of the web app's `src/utils/proxy.ts`.
 *
 * The web app needs a proxy because browsers enforce CORS on playlist and
 * segment requests, and most IPTV providers do not send
 * `Access-Control-Allow-Origin`. Android's `OkHttp` does not enforce CORS
 * at all, so the proxy is not strictly required here — but it is still
 * useful, because the proxy also rewrites the URLs inside a playlist so its
 * segments are fetched through it too, and because some providers are
 * geo-restricted to the proxy's region. The same rules therefore apply here.
 */
object Proxy {

    /** Base URL of the deployed Cloudflare Worker. */
    const val PROXY_BASE: String = "https://tv-pro.dipraj-mitra123.workers.dev/"

    /**
     * The proxy bases the app knows about.
     *
     * A module-level set rather than a parameter threaded through every call
     * site: the proxy choice is global app state.
     */
    private var knownProxyBases: List<String> = listOf(normalizeBase(PROXY_BASE)!!)

    /**
     * Registers the proxy bases the app should treat as "already proxied".
     *
     * Replacing the set wholesale (rather than appending) means a removed
     * endpoint stops being recognised as a proxy immediately.
     */
    @Synchronized
    fun setKnownProxyBases(bases: List<String>) {
        val normalized = bases.mapNotNull { normalizeBase(it) }
        knownProxyBases = normalized.ifEmpty { listOf(normalizeBase(PROXY_BASE)!!) }
    }

    /** The proxy bases currently registered. */
    @Synchronized
    fun knownBases(): List<String> = knownProxyBases

    /**
     * Trims a proxy base URL into the form used for building and comparing URLs.
     *
     * The trailing slash is removed so that a base and a base-with-slash
     * produce the same result. Returns null when the value is not a usable
     * absolute URL.
     */
    fun normalizeBase(base: String): String? {
        val trimmed = base.trim()
        if (trimmed.isEmpty()) return null

        return try {
            val url = URI(trimmed)
            val scheme = url.scheme?.lowercase()
            // Only http(s) proxies can be fetched.
            if (scheme != "http" && scheme != "https") return null
            val path = (url.path ?: "").replace(Regex("/+$"), "")
            val authority = buildString {
                append(url.scheme.lowercase())
                append("://")
                append(url.host ?: "")
                if (url.port != -1) append(":").append(url.port)
            }
            "$authority$path"
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Wraps a target URL in the CORS proxy.
     *
     * Idempotent: a URL that already points at a known proxy is returned
     * unchanged. The worker rewrites the URLs inside an `.m3u8` playlist, so
     * wrapping one twice produces a self-referential URL that 404s.
     *
     * @param streamUrl Absolute URL of the playlist, manifest or segment.
     * @param useProxy  When false the URL is returned unchanged.
     * @param base      The proxy base to route through. Defaults to the first
     *                  known proxy.
     */
    fun getProxiedUrl(streamUrl: String, useProxy: Boolean, base: String? = null): String {
        if (!useProxy) return streamUrl
        if (streamUrl.isEmpty()) return streamUrl

        // The idempotence check has to know the base that is about to be used.
        if (isProxiedUrl(streamUrl, base)) return streamUrl

        val target = base?.let { normalizeBase(it) } ?: knownProxyBases.firstOrNull()
        if (target == null) return streamUrl

        // The target is appended as a query parameter. The trailing slash is
        // harmless for both a root-mounted proxy and one under a path.
        return "$target/?url=${encodeUrlComponent(streamUrl)}"
    }

    /**
     * Returns true when a URL is already pointing at a known proxy.
     *
     * Used to avoid double-wrapping. The check is against every configured
     * proxy, not just the default one.
     */
    fun isProxiedUrl(url: String, base: String? = null): Boolean {
        val normalized = normalizeBase(url) ?: return false

        val bases = if (base != null) {
            knownProxyBases + listOfNotNull(normalizeBase(base))
        } else {
            knownProxyBases
        }

        return bases.any { candidate ->
            // The URL must be the proxy itself, optionally with a query string
            // — not merely a path that starts with the same characters.
            val withoutQuery = normalized.substringBefore('?')
            withoutQuery == candidate || withoutQuery.startsWith("$candidate/")
        }
    }

    /**
     * Unwraps a proxied URL back to its original target.
     *
     * Returns null when the URL was not produced by a known proxy.
     */
    fun unwrapProxiedUrl(url: String): String? {
        if (!isProxiedUrl(url)) return null

        return try {
            val query = URI(url).rawQuery ?: return null
            val match = Regex("""(?:^|&)url=([^&]*)""").find(query) ?: return null
            java.net.URLDecoder.decode(match.groupValues[1], "UTF-8")
        } catch (_: Exception) {
            null
        }
    }

    /**
     * The proxy endpoint to route a playlist's requests through.
     *
     * A playlist's own pin wins over the global selection.
     */
    fun resolveProxyBase(
        endpoints: List<ProxyEndpoint>,
        activeId: String,
        pinnedId: String? = null,
    ): String? {
        val pinned = pinnedId?.let { id -> endpoints.firstOrNull { it.id == id } }
        if (pinned != null) return pinned.url

        val active = endpoints.firstOrNull { it.id == activeId }
        return active?.url ?: endpoints.firstOrNull()?.url
    }
}

/**
 * Percent-encodes a URL for use as a query parameter value.
 *
 * `URLEncoder` is the wrong tool here: it implements `application/x-www-form-
 * urlencoded`, which encodes a space as `+` and leaves `/` alone. The proxy
 * reads the value as a URL, so the encoding has to be the URI one — a space
 * becomes `%20` and a path separator stays a path separator.
 */
private fun encodeUrlComponent(value: String): String {
    val out = StringBuilder(value.length)
    for (byte in value.toByteArray(Charsets.UTF_8)) {
        val code = byte.toInt() and 0xFF
        val char = code.toChar()
        if (char in 'A'..'Z' || char in 'a'..'z' || char in '0'..'9' ||
            char == '-' || char == '_' || char == '.' || char == '~' ||
            char == '/' || char == ':' || char == '?' || char == '=' ||
            char == '&' || char == '#' || char == '!' || char == '$' ||
            char == '\'' || char == '(' || char == ')' || char == '*' ||
            char == '+' || char == ',' || char == ';' || char == '@'
        ) {
            out.append(char)
        } else {
            out.append('%')
            out.append(HEX[code shr 4])
            out.append(HEX[code and 0x0F])
        }
    }
    return out.toString()
}

private const val HEX = "0123456789ABCDEF"

/**
 * Fetches a playlist as text, retrying through the proxy when the direct
 * request fails.
 *
 * The URL's extension is never consulted: playlists are routinely served as
 * `.txt` (GitHub Gist raw links) or from an extensionless path, so the body
 * is read as text and judged by its content.
 */
suspend fun fetchPlaylistText(
    url: String,
    mode: ProxyMode,
    base: String? = null,
    client: HttpClient = HttpClient.instance,
): Pair<String, Boolean> {
    if (mode == ProxyMode.DIRECT) {
        return client.getString(url) to false
    }

    if (mode == ProxyMode.PROXY) {
        return client.getString(Proxy.getProxiedUrl(url, true, base)) to true
    }

    return try {
        client.getString(url) to false
    } catch (_: Exception) {
        // The direct request failed — most often CORS, since the provider did
        // not send `Access-Control-Allow-Origin`. The proxy is the fallback.
        client.getString(Proxy.getProxiedUrl(url, true, base)) to true
    }
}
