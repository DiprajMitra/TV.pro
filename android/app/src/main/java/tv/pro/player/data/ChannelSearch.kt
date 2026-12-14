package tv.pro.player.data

import tv.pro.player.model.Channel

/**
 * Channel search.
 *
 * A plain substring match is the obvious implementation and it is not good
 * enough for a list of two thousand channels. A viewer who wants "BT Sport 1"
 * types `bt 1`, and a substring match for that finds nothing — the name
 * contains "BT Sport 1", not "bt 1".
 *
 * The matcher here works on *tokens* instead. The query is split into words
 * and every word has to appear somewhere in the channel, in any order.
 *
 * A port of the web app's `src/utils/channelSearch.ts`.
 */
object ChannelSearch {

    /**
     * Punctuation that carries no meaning when matching.
     *
     * Channel names are full of dots, dashes and brackets — "BBC One HD
     * (1080p)", "Sky Sports Main Event", "Sports - Live".
     */
    private val SEPARATORS = Regex("[^a-z0-9]+")

    /**
     * Words that carry no meaning in a query.
     *
     * A viewer searching a channel called "Sports HD" often types "hd
     * sports" or "hd" alone. "HD" is noise — it appears in the name of half
     * the channels and says nothing about which one is wanted.
     */
    private val STOP_WORDS = setOf(
        "hd",
        "sd",
        "fhd",
        "uhd",
        "4k",
        "1080",
        "1080p",
        "720",
        "720p",
        "480",
        "480p",
        "live",
        "tv",
        "channel",
        "the",
    )

    /**
     * Splits a string into lowercase word tokens.
     *
     * Numbers are kept as tokens of their own, so "1" in "BT Sport 1" is
     * searchable on its own.
     */
    fun tokenize(value: String): List<String> {
        if (value.isEmpty()) return emptyList()

        return value.lowercase()
            .split(SEPARATORS)
            .filter { it.isNotEmpty() }
    }

    /**
     * The searchable tokens of a query, with the noise words removed.
     *
     * When every token is noise — a query of only "hd", say — the tokens are
     * kept as they are. An empty query would match everything, which is not
     * what someone who typed "hd" asked for.
     */
    fun queryTokens(query: String): List<String> {
        val tokens = tokenize(query)
        if (tokens.isEmpty()) return emptyList()

        val meaningful = tokens.filter { !STOP_WORDS.contains(it) }
        return if (meaningful.isNotEmpty()) meaningful else tokens
    }

    /**
     * The text a query is matched against.
     *
     * The channel's name and its group are both searched, because a viewer
     * looking for "sports" wants the sports channels whether the word is in
     * the name or in the category.
     */
    private fun searchableText(name: String, group: String): String = "$name $group"

    /**
     * Whether every query token appears in the channel's searchable text.
     *
     * The tokens must appear as *whole words* rather than as substrings, so a
     * query of "1" does not match every channel that has a digit somewhere in
     * its name.
     */
    private fun matchesTokens(tokens: List<String>, textTokens: Set<String>): Boolean {
        for (token in tokens) {
            // An exact whole-word hit is the strongest match.
            if (textTokens.contains(token)) continue

            // A token that is not a whole word still matches when it is a
            // prefix of one — typing "spor" should find "Sport", but typing
            // "port" should not find "Sport" from the other side.
            if (textTokens.any { it.startsWith(token) }) continue

            // No token in the channel can satisfy this one.
            return false
        }

        return true
    }

    /**
     * Scores how well a channel matches a query.
     *
     * A higher score means a better match, and the score is used to order
     * the results so the channel the viewer most likely meant comes first.
     *
     * The ordering rules, in order of weight:
     *
     * 1. An exact match on the whole name beats everything else.
     * 2. A name that *starts* with the query beats one that merely contains it.
     * 3. Every query token present in the name beats a match only in the group.
     * 4. Among equals, the shorter name wins.
     */
    fun score(name: String, group: String, query: String): Int {
        val tokens = queryTokens(query)
        if (tokens.isEmpty()) return 0

        val lowerName = name.lowercase()
        val lowerGroup = group.lowercase()
        val textTokens = tokenize(searchableText(name, group)).toSet()

        if (!matchesTokens(tokens, textTokens)) return -1

        var score = 0

        // The whole query, as one phrase, appearing in the name.
        val phrase = query.trim().lowercase()
        if (phrase.isNotEmpty()) {
            score += when {
                lowerName == phrase -> 1000
                lowerName.startsWith(phrase) -> 500
                lowerName.contains(phrase) -> 120
                else -> 0
            }
        }

        // The query as a phrase, appearing in the group.
        if (phrase.isNotEmpty() && lowerGroup.contains(phrase)) score += 60

        // Every token present in the name itself. This is weighted by how many
        // of them there are, so a channel that matches the whole query beats
        // one that matches a single word of it.
        val nameTokens = tokenize(name).toSet()
        val nameHits = tokens.count { nameTokens.contains(it) }
        if (nameHits == tokens.size) score += 400
        else if (nameHits > 0) score += 120

        // A token that is only in the group is a weaker signal still.
        if (nameHits == 0) score += 40

        // Prefer the shorter name among otherwise equal matches.
        score -= minOf(name.length, 80)

        return score
    }

    /** Scores a channel by its own name and group. */
    fun score(channel: Channel, query: String): Int = score(channel.name, channel.group, query)

    /**
     * Filters and orders a channel list by a query.
     *
     * An empty query returns the list untouched — no reordering, no
     * filtering — so the default view stays in the order the playlist gave it.
     */
    fun search(channels: List<Channel>, query: String): List<Channel> {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return channels

        val tokens = queryTokens(trimmed)
        if (tokens.isEmpty()) return channels

        val scored = channels.mapIndexedNotNull { index, channel ->
            val score = score(channel, trimmed)
            if (score < 0) null else Scored(channel, score, index)
        }

        // A stable sort: equal scores keep the playlist's own order.
        return scored
            .sortedWith(compareByDescending<Scored> { it.score }.thenBy { it.index })
            .map { it.channel }
    }

    /** One scored channel, with the position it had before the sort. */
    private data class Scored(val channel: Channel, val score: Int, val index: Int)
}
