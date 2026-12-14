package tv.pro.player.data

import tv.pro.player.model.Channel
import tv.pro.player.model.ParsedPlaylist
import tv.pro.player.model.StreamSource

/**
 * Parser for extended M3U / M3U8 playlists.
 *
 * A direct port of the web app's `src/utils/m3uParser.ts`. The two must
 * agree: the shared store publishes channel ids derived from this parser, and
 * an id that differs between the two apps would make a published channel
 * unrecognisable on one of them.
 */
object M3uParser {

    /** Attribute that appears before the comma in an `#EXTINF` line. */
    private val ATTR_PATTERN = Regex(
        """([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"|([a-zA-Z0-9_-]+)\s*=\s*'([^']*)'|([a-zA-Z0-9_-]+)\s*=\s*([^\s,]+)""",
    )

    /** Strips a UTF-8 BOM and normalises line endings. */
    private fun normaliseInput(raw: String): String =
        raw.removePrefix("﻿").replace("\r\n", "\n").replace('\r', '\n')

    /**
     * Extracts `key="value"` pairs from the attribute section of an `#EXTINF`
     * line. Keys are lower-cased so lookups stay predictable.
     */
    fun parseAttributes(attrString: String): Map<String, String> {
        val attributes = mutableMapOf<String, String>()
        if (attrString.isEmpty()) return attributes

        for (match in ATTR_PATTERN.findAll(attrString)) {
            val key = (match.groupValues[1].ifEmpty { match.groupValues[3] }
                .ifEmpty { match.groupValues[5] }).lowercase()
            val value = match.groupValues[2].ifEmpty { match.groupValues[4] }
                .ifEmpty { match.groupValues[6] }
            if (key.isNotEmpty()) attributes[key] = value.trim()
        }

        return attributes
    }

    /**
     * Finds the index of the first comma that is not inside a quoted value.
     *
     * Attribute values may legitimately contain commas (e.g. a `tvg-logo` data
     * URI), so a naive `indexOf(',')` would truncate the attribute section and
     * corrupt the channel name.
     */
    private fun findUnquotedComma(value: String): Int {
        var quote: Char? = null

        for (index in value.indices) {
            val char = value[index]

            if (quote != null) {
                if (char == quote) quote = null
                continue
            }

            if (char == '"' || char == '\'') {
                quote = char
                continue
            }

            if (char == ',') return index
        }

        return -1
    }

    /** The attribute section and the display name of one `#EXTINF` line. */
    data class ExtInf(
        val duration: Double,
        val attributes: Map<String, String>,
        val name: String,
    )

    /**
     * Splits an `#EXTINF` line into its attribute section and its display name.
     *
     * `#EXTINF:-1 tvg-id="a" tvg-logo="l.png",Channel Name` yields
     * `{ attributes: { 'tvg-id': 'a', 'tvg-logo': 'l.png' }, name: 'Channel Name' }`.
     */
    fun parseExtInf(line: String): ExtInf {
        // Everything after the `#EXTINF:` marker.
        val body = line.substringAfter(':')

        // The duration is the first token; it is usually "-1" for live streams.
        val durationMatch = Regex("""^\s*(-?\d+(?:\.\d+)?)""").find(body)
        val duration = durationMatch?.groupValues?.get(1)?.toDoubleOrNull() ?: -1.0

        val remainder = if (durationMatch != null) {
            body.substring(durationMatch.value.length)
        } else {
            body
        }

        // The display name is whatever follows the first comma outside of quotes.
        val commaIndex = findUnquotedComma(remainder)
        val attrString = if (commaIndex == -1) remainder else remainder.substring(0, commaIndex)
        val name = if (commaIndex == -1) "" else remainder.substring(commaIndex + 1).trim()

        return ExtInf(duration, parseAttributes(attrString), name)
    }

    /**
     * A short, stable digest of a string.
     *
     * Used to derive an id for channels whose name contains no Latin
     * characters — a Chinese or Bangla name slugs to the empty string, and
     * the raw stream URL would make an unreadable and unstable id.
     *
     * FNV-1a: small, dependency-free and deterministic across runs. The
     * arithmetic is forced to 32 bits, because Kotlin's `Int` already is one
     * and an overflowing `Int` would not match the TypeScript's `>>> 0`.
     */
    private fun shortHash(value: String): String {
        var hash = 0x811c9dc5.toInt()
        for (index in value.indices) {
            hash = hash xor value[index].code
            hash = (hash * 0x01000193)
        }
        return (hash.toLong() and 0xFFFFFFFFL).toString(36).padStart(7, '0')
    }

    /**
     * Builds a deterministic identifier for a channel.
     *
     * Prefers `tvg-id`, falls back to a slug of the channel name. A name that
     * already exists is given a numeric suffix, so two channels with the same
     * `tvg-id` do not collide.
     */
    private fun buildId(
        name: String,
        url: String,
        tvgId: String,
        taken: MutableSet<String>,
    ): String {
        val slug = name.lowercase()
            .replace(Regex("[^a-z0-9]+"), "-")
            .trim('-')

        val base = when {
            tvgId.isNotEmpty() -> tvgId
            slug.isNotEmpty() -> slug
            else -> "ch-${shortHash(name.ifEmpty { url })}"
        }

        var id = base
        var suffix = 2
        while (taken.contains(id)) {
            id = "$base-$suffix"
            suffix++
        }
        taken.add(id)
        return id
    }

    /**
     * Whether a blob of text looks like an M3U playlist.
     *
     * Deliberately checks for the two markers that actually carry channel
     * data — `#EXTM3U` (the header) and `#EXTINF` (an entry) — rather than
     * the loose `#EXT` prefix, which also matches `#EXTVLCOPT` and friends.
     *
     * The check is on the *content*, never on the URL's extension.
     */
    fun looksLikePlaylist(text: String): Boolean {
        if (text.isEmpty()) return false

        // A byte-order mark is stripped first. JavaScript's `\s` matches
        // `\uFEFF` and the web app's check therefore finds the header behind
        // one; Java's `\s` is ASCII-only and would not, so the mark is
        // removed rather than worked around in the pattern.
        val body = text.removePrefix("﻿")

        val options = setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE)

        return Regex("""^\s*#EXTM3U""", options).containsMatchIn(body) ||
            Regex("""^\s*#EXTINF:""", options).containsMatchIn(body)
    }

    /**
     * Parses a raw M3U/M3U8 playlist into a strongly typed channel list.
     *
     * @param raw    The full playlist text.
     * @param source Optional base URL used to resolve relative stream/logo paths.
     */
    fun parseM3U(raw: String, source: String? = null): ParsedPlaylist {
        val channels = mutableListOf<Channel>()
        val warnings = mutableListOf<String>()
        val takenIds = mutableSetOf<String>()

        val text = normaliseInput(raw)
        var pending: PendingEntry? = null
        var pendingGroup = ""
        var totalEntries = 0

        for (rawLine in text.split('\n')) {
            val line = rawLine.trim()
            if (line.isEmpty()) continue

            if (line.startsWith("#")) {
                if (line.startsWith("#EXTINF:")) {
                    totalEntries++
                    val parsed = parseExtInf(line)
                    // `#EXTGRP` may appear before or after the `#EXTINF` line it
                    // applies to, so the group is carried on the pending entry.
                    pending = PendingEntry(parsed.attributes, parsed.name, pendingGroup)
                    pendingGroup = ""
                } else if (line.startsWith("#EXTGRP:")) {
                    // `#EXTGRP:Group Name` overrides the group of the next entry.
                    pendingGroup = line.removePrefix("#EXTGRP:").trim()
                    if (pending != null) pending = pending!!.copy(group = pendingGroup)
                }
                // #EXTM3U, #EXTVLCOPT, #KODIPROP and friends carry no channel
                // data we need.
                continue
            }

            // A bare line is a stream URL.
            val url = resolveUrl(line, source)

            if (pending == null) {
                warnings.add("Skipped URL with no #EXTINF entry: ${truncate(line)}")
                continue
            }

            val entry = pending!!
            val attributes = entry.attributes.toMutableMap()
            val group = entry.group.ifEmpty {
                attributes["group-title"] ?: attributes["group"] ?: ""
            }
            val name = entry.name.ifEmpty { attributes["tvg-name"] ?: "Unnamed channel" }
            val tvgId = attributes["tvg-id"] ?: ""

            // `tvg-id` and `tvg-logo` have dedicated fields, and `group-title`
            // and `group` become the channel's group — so only those are dropped.
            // `tvg-name` is kept: the EPG guide uses it to match a channel that
            // has no `tvg-id`.
            val rest = attributes.filterKeys { key ->
                key !in setOf("tvg-id", "tvg-logo", "group-title", "group")
            }

            channels.add(
                Channel(
                    id = buildId(name, url, tvgId, takenIds),
                    name = name,
                    url = url,
                    logo = resolveUrl(attributes["tvg-logo"] ?: "", source),
                    group = group,
                    tvgId = tvgId,
                    attributes = rest,
                ),
            )

            pending = null
            pendingGroup = ""
        }

        if (pending != null) {
            warnings.add("Playlist ended with an #EXTINF entry that had no stream URL.")
        }

        return ParsedPlaylist(channels, totalEntries, warnings)
    }

    /** The entry an `#EXTINF` line is still waiting for its URL. */
    private data class PendingEntry(
        val attributes: Map<String, String>,
        val name: String,
        val group: String,
    )

    /** Resolves a possibly relative URL against the playlist's base URL. */
    fun resolveUrl(value: String, base: String?): String {
        if (value.isEmpty()) return ""
        if (base.isNullOrEmpty()) return value
        return try {
            java.net.URI(base).resolve(value).toString()
        } catch (_: Exception) {
            value
        }
    }

    private fun truncate(value: String, max: Int = 60): String =
        if (value.length > max) "${value.take(max)}…" else value

    /**
     * Extracts the distinct, non-empty groups from a channel list,
     * ordered by first appearance.
     */
    fun extractGroups(channels: List<Channel>): List<String> {
        val groups = mutableListOf<String>()
        val seen = mutableSetOf<String>()

        for (channel in channels) {
            val group = channel.group.trim()
            if (group.isEmpty() || seen.contains(group)) continue
            seen.add(group)
            groups.add(group)
        }

        return groups
    }

    /**
     * The key two entries must share to be treated as the same channel.
     *
     * The name is matched case-insensitively and without its decoration,
     * because providers spell the same channel several ways: "Sky Sports Main
     * Event", "Sky Sports Main Event HD", "SKY SPORTS MAIN EVENT".
     */
    private fun serverGroupKey(name: String): String {
        val withoutDecoration = Regex(
            """\b(uhd|fhd|hd|sd|4k|1080p?|720p?|576p?|480p?|raw|backup|feed|alternative|alt)\b""",
            RegexOption.IGNORE_CASE,
        ).replace(name, " ")

        // The TypeScript keeps every letter and digit of any script, so a
        // Chinese or Bangla name still groups by its own characters.
        val lettersAndDigits = Regex("""[^\p{L}\p{N}]+""").replace(withoutDecoration, " ")
        return lettersAndDigits.trim()
    }

    /**
     * Groups channels that share a name into one channel with several servers.
     *
     * Providers publish the same channel on more than one URL — an HD rendition
     * and an SD one, or the same feed on two CDNs. Listed separately, the
     * viewer sees a channel list padded with near-duplicates and has to guess
     * which one to open; listed together, the player can fall back to the next
     * server when the first one fails.
     *
     * The first entry seen wins the position, logo and group, so the order the
     * provider published is preserved.
     */
    fun mergeServers(channels: List<Channel>): List<Channel> {
        /** The merged channel for each group key. */
        val merged = LinkedHashMap<String, Channel>()
        /** The order the groups were first seen in. */
        val order = mutableListOf<String>()

        for (channel in channels) {
            // A channel that already carries a server list is a curated one —
            // the admin attached those servers on purpose, and merging it away
            // would throw away that curation.
            if (!channel.sources.isNullOrEmpty()) {
                val key = " curated:${channel.id}"
                merged[key] = channel
                order.add(key)
                continue
            }

            val key = serverGroupKey(channel.name)
            val existing = merged[key]

            if (existing == null) {
                merged[key] = channel
                order.add(key)
                continue
            }

            // The same channel on a second URL: keep the first one's identity
            // and record the new URL as another server.
            val sources = sourcesOf(existing).toMutableList()
            val alreadyListed = sources.any { it.url == channel.url }

            if (!alreadyListed) {
                sources.add(
                    StreamSource(
                        url = channel.url,
                        label = "Server ${sources.size + 1}",
                        proxyMode = null,
                        order = sources.size,
                    ),
                )
            }

            merged[key] = existing.copy(sources = sources)
        }

        return order.mapNotNull { merged[it] }
    }

    /**
     * The channel's server list, or a single-entry list built from its URL.
     *
     * Used so the caller never has to handle both shapes.
     */
    fun sourcesOf(channel: Channel): List<StreamSource> =
        if (!channel.sources.isNullOrEmpty()) {
            channel.sources
        } else {
            listOf(StreamSource(url = channel.url, label = "Server 1", proxyMode = null, order = 0))
        }
}
