package tv.pro.player.data

import tv.pro.player.model.Channel

/**
 * How the channel list is ordered.
 */
enum class ChannelOrder(val label: String) {
    FEATURED("Featured"),
    LEAGUE("By league"),
    NAME("A – Z"),
    SERVERS("Most servers"),
}

/**
 * The channel list's ordering and its category pills.
 *
 * A port of the web app's `src/utils/channelSort.ts`.
 */
object ChannelSorter {

    /**
     * The competition a channel belongs to.
     *
     * The channel is asked in the order of how reliable each answer is:
     *
     * 1. The admin's own `sports-league` tag — the only deliberate statement
     *    about the channel, so it always wins.
     * 2. The channel's group — a provider that files a channel under "La
     *    Liga" is telling us what it carries.
     * 3. The channel's name — "Sky Sports Premier League", "beIN Sports 2 La
     *    Liga" and "Eurosport Bundesliga" all name the competition.
     * 4. The club the channel is named after — "Bayern TV" stands for the
     *    Bundesliga.
     * 5. The curated regional map — a numbered slot such as "Eurosport 2
     *    UK" says nothing on its own, but the brand and the country together
     *    say exactly one competition.
     *
     * @return The canonical competition key, or an empty string when the
     *         channel says nothing about what it carries.
     */
    fun channelCompetition(channel: Channel): String {
        val tagged = channel.attributes["sports-league"] ?: ""
        if (tagged.isNotEmpty()) {
            // The tag is written by hand in the admin, so it may be spelled
            // any way the admin spelled it.
            val fromTag = Competitions.of(tagged)
            if (fromTag.isNotEmpty()) return fromTag
            // An unrecognised tag is still the admin's statement, so it is
            // kept as a lowercased key rather than thrown away.
            return tagged.lowercase().trim()
        }

        val fromGroup = Competitions.of(channel.group)
        if (fromGroup.isNotEmpty()) return fromGroup

        val fromName = Competitions.of(channel.name)
        if (fromName.isNotEmpty()) return fromName

        val fromClub = Competitions.ofClub(channel.name)
        if (fromClub.isNotEmpty()) return fromClub

        // The name's own competition and its club have both been ruled out,
        // so only the curated map can still answer.
        return CompetitionOverrides.curatedCompetition(channel.name)
    }

    /**
     * The position of a channel's competition in the viewer's order.
     */
    private fun leagueRank(channel: Channel): Int =
        Competitions.rank(channelCompetition(channel))

    /** Whether a channel is one of the curated streams the admin pinned. */
    internal fun isFeatured(channel: Channel): Boolean =
        channel.attributes["admin-featured"] == "true" ||
            channel.attributes.containsKey("sports-match-id")

    /** How many servers a channel has. */
    private fun serverCount(channel: Channel): Int = channel.sources?.size ?: 1

    /**
     * A channel together with the things the sort needs to know about it.
     *
     * The competition lookup is the expensive part of a sort, and the
     * comparator would otherwise ask for it again on every comparison — an
     * O(n log n) number of lookups instead of one per channel. It is
     * resolved once here, up front.
     */
    private class Sortable(val channel: Channel) {
        val leagueRank: Int = Competitions.rank(
            ChannelSorter.channelCompetition(channel),
        )
        val featured: Boolean = ChannelSorter.isFeatured(channel)
        val serverCount: Int = channel.sources?.size ?: 1
    }

    /**
     * Orders a channel list.
     *
     * The sort is stable in the ways that matter: channels in the same league
     * keep their relative order, so the provider's own ordering survives.
     *
     * The copy is made rather than the list sorted in place, because the
     * caller may be holding a list it still needs in its original order.
     */
    fun sort(channels: List<Channel>, sort: ChannelOrder): List<Channel> {
        // The competition and the rank are resolved once per channel, and
        // the channels are sorted as decorated pairs rather than looked up in
        // a map — hashing a whole channel is more expensive than the sort
        // itself.
        val decorated = channels.mapTo(mutableListOf()) { Sortable(it) }

        val comparator: Comparator<Sortable> = when (sort) {
            ChannelOrder.LEAGUE -> compareBy<Sortable> { it.leagueRank }
                .thenBy(String.CASE_INSENSITIVE_ORDER) { it.channel.name }

            ChannelOrder.NAME -> compareBy(String.CASE_INSENSITIVE_ORDER) { it.channel.name }

            ChannelOrder.SERVERS -> compareByDescending<Sortable> { it.serverCount }
                .thenBy(String.CASE_INSENSITIVE_ORDER) { it.channel.name }

            ChannelOrder.FEATURED ->
                // The curated streams come first — a live match that is on
                // right now is worth more than two thousand catalogue
                // entries.
                compareByDescending<Sortable> { if (it.featured) 1 else 0 }
                    .thenBy { it.leagueRank }
                    .thenBy(String.CASE_INSENSITIVE_ORDER) { it.channel.name }
        }

        decorated.sortWith(comparator)

        return decorated.map { it.channel }
    }

    /**
     * The categories offered as filter pills.
     *
     * A provider's group can name several categories at once — iptv-org
     * writes "Culture;Entertainment;Sports;Travel" for a channel that fits
     * all four. Offering that whole string as a pill of its own would put a
     * dozen near-identical, unreadable pills on the strip.
     *
     * So the categories are the individual names, split on the separator, and
     * a channel is filed under each of them.
     *
     * The list is ordered by size, so the categories with the most channels
     * come first. The featured group is pinned to the top whatever its size.
     */
    fun categoryPills(channels: List<Channel>): List<String> {
        val counts = LinkedHashMap<String, Int>()

        for (channel in channels) {
            for (group in splitGroups(channel.group)) {
                counts[group] = (counts[group] ?: 0) + 1
            }
        }

        return counts.entries
            .sortedWith(
                compareByDescending<Map.Entry<String, Int>> { entry ->
                    if (entry.key == FEATURED_GROUP) Int.MAX_VALUE else entry.value
                }.thenBy { it.key },
            )
            .map { it.key }
    }

    /**
     * The individual categories a channel belongs to.
     *
     * A group that names several categories is split into them, so a channel
     * filed under "News;Sports" is in both the News and the Sports category.
     */
    fun splitGroups(group: String): List<String> {
        val trimmed = group.trim()
        if (trimmed.isEmpty()) return emptyList()

        return trimmed.split(';', ',')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
    }

    /**
     * Whether a channel belongs to a category.
     */
    fun isInCategory(channel: Channel, category: String): Boolean {
        if (category.isEmpty()) return true
        return splitGroups(channel.group).contains(category)
    }

    /**
     * The count of channels in each category.
     */
    fun categoryCounts(channels: List<Channel>): Map<String, Int> {
        val counts = LinkedHashMap<String, Int>()

        for (channel in channels) {
            for (group in splitGroups(channel.group)) {
                counts[group] = (counts[group] ?: 0) + 1
            }
        }

        return counts
    }

    /** The group the curated live matches are filed under. */
    const val FEATURED_GROUP = "Featured / Live Matches"
}
