package tv.pro.player.data

import tv.pro.player.model.Channel

/**
 * One rule in the curated map.
 */
data class CompetitionRule(
    /**
     * The words that must all appear in the channel's name.
     *
     * The comparison ignores case and punctuation, so `["eurosport", "uk"]`
     * matches "Eurosport 2 UK" and "Eurosport 2 UK HD".
     */
    val words: List<String>,
    /**
     * The competitions the channel carries, most likely first.
     *
     * The first entry is the channel's competition. The rest are the other
     * competitions the same channel is known to carry.
     */
    val competitions: List<String>,
)

/**
 * A curated map from a channel to the competition it carries.
 *
 * The problem this solves: iptv-org publishes no league metadata at all.
 * Its channels are named after the *slot* rather than the competition —
 * "beIN Sports 2", "Eurosport 2", "Digi Sport 1" — and which competition
 * occupies a given slot depends on the country the channel is broadcast in.
 *
 * So a global map would be wrong. A *regional* map is right, and it has to
 * be maintained by hand.
 *
 * A port of the web app's `src/utils/competitionOverrides.ts`.
 */
object CompetitionOverrides {

    /**
     * The curated rules.
     *
     * The order matters: the first rule that matches wins, so the specific
     * rules come before the general ones. "Eurosport 2 Germany" has to be
     * matched before "Eurosport 2".
     */
    private val RULES: List<CompetitionRule> = listOf(
        // --- Eurosport (Pan-European, per-country variants) ----------------
        CompetitionRule(
            listOf("eurosport", "italia"),
            listOf("serie-a", "coppa-italia"),
        ),
        CompetitionRule(
            listOf("eurosport", "portogallo"),
            listOf("primeira-liga"),
        ),
        CompetitionRule(
            listOf("eurosport", "españa"),
            listOf("la-liga", "copa-del-rey"),
        ),
        CompetitionRule(
            listOf("eurosport", "espana"),
            listOf("la-liga", "copa-del-rey"),
        ),
        CompetitionRule(
            listOf("eurosport", "deutschland"),
            listOf("bundesliga", "dfb-pokal"),
        ),
        CompetitionRule(
            listOf("eurosport", "germany"),
            listOf("bundesliga", "dfb-pokal"),
        ),
        CompetitionRule(
            listOf("eurosport", "italy"),
            listOf("serie-a", "coppa-italia"),
        ),
        CompetitionRule(listOf("eurosport", "polska", "3"), emptyList()),
        CompetitionRule(listOf("eurosport", "polska", "4"), emptyList()),
        CompetitionRule(listOf("eurosport", "poland", "3"), emptyList()),
        CompetitionRule(listOf("eurosport", "poland", "4"), emptyList()),
        CompetitionRule(
            listOf("eurosport", "polska"),
            listOf("premier-league", "ekstraklasa"),
        ),
        CompetitionRule(
            listOf("eurosport", "poland"),
            listOf("premier-league", "ekstraklasa"),
        ),
        CompetitionRule(listOf("eurosport", "uk"), listOf("premier-league")),
        CompetitionRule(
            listOf("eurosport", "spain"),
            listOf("la-liga", "copa-del-rey"),
        ),
        CompetitionRule(listOf("eurosport", "france"), listOf("ligue-1")),
        CompetitionRule(listOf("eurosport", "portugal"), listOf("primeira-liga")),
        // The Danish variant carries the Danish Superliga.
        CompetitionRule(listOf("eurosport", "dk"), listOf("superliga")),

        // --- beIN Sports (MENA, Qatar) ------------------------------------
        CompetitionRule(
            listOf("bein", "sports", "1"),
            listOf("premier-league", "uel"),
        ),
        CompetitionRule(
            listOf("bein", "sports", "2"),
            listOf("premier-league", "la-liga"),
        ),
        CompetitionRule(
            listOf("bein", "sports", "3"),
            listOf("la-liga", "ligue-1"),
        ),
        CompetitionRule(
            listOf("bein", "sports", "4"),
            listOf("premier-league", "la-liga"),
        ),
        CompetitionRule(
            listOf("bein", "sports", "5"),
            listOf("premier-league", "ucl"),
        ),
        CompetitionRule(listOf("bein", "sports", "6"), listOf("ucl", "uel")),
        CompetitionRule(listOf("bein", "sports"), listOf("premier-league")),

        // --- Sky Sports (United Kingdom and Ireland) -----------------------
        CompetitionRule(
            listOf("sky", "sports", "premier", "league"),
            listOf("premier-league"),
        ),
        CompetitionRule(
            listOf("sky", "sports", "football"),
            listOf("premier-league", "efl", "scottish", "la-liga"),
        ),
        CompetitionRule(
            listOf("sky", "sports", "main", "event"),
            listOf("premier-league"),
        ),
        CompetitionRule(listOf("sky", "sports", "arena"), listOf("premier-league")),
        CompetitionRule(listOf("sky", "sports"), listOf("premier-league")),

        // --- Arena Sport (the Balkans) -------------------------------------
        CompetitionRule(
            listOf("arena", "sport", "1"),
            listOf("premier-league", "serie-a"),
        ),
        CompetitionRule(listOf("arena", "sport", "2"), listOf("serie-a", "la-liga")),
        CompetitionRule(listOf("arena", "sport", "3"), listOf("serie-a")),
        CompetitionRule(listOf("arena", "sport", "7"), listOf("serie-a")),
        CompetitionRule(listOf("arena", "sport", "10"), listOf("serbian-superliga")),
        CompetitionRule(
            listOf("arena", "premium"),
            listOf("ucl", "uel", "conference-league", "serie-a"),
        ),
        CompetitionRule(listOf("arena", "sport"), listOf("premier-league")),

        // --- Eleven Sports (Poland) ----------------------------------------
        CompetitionRule(
            listOf("eleven", "sports"),
            listOf("serie-a", "bundesliga", "copa-del-rey"),
        ),

        // --- Digi Sport (Romania) ------------------------------------------
        CompetitionRule(
            listOf("digi", "sport", "3"),
            listOf("serie-a", "la-liga", "bundesliga"),
        ),
        CompetitionRule(
            listOf("digi", "sport", "1"),
            listOf("ucl", "la-liga", "serie-a"),
        ),
        CompetitionRule(
            listOf("digi", "sport"),
            listOf("ucl", "uel", "conference-league"),
        ),

        // --- Prima Sport (Romania, not Italy) -----------------------------
        CompetitionRule(
            listOf("prima", "sport"),
            listOf("ucl", "uel", "conference-league"),
        ),

        // --- Polsat Sport (Poland) -----------------------------------------
        CompetitionRule(
            listOf("polsat", "sport"),
            listOf("uel", "conference-league", "serie-a"),
        ),

        // --- Max Sport (Bulgaria, and Croatia's MAXSport) ------------------
        CompetitionRule(listOf("maxsport", "3"), listOf("serie-a", "ucl", "uel")),
        CompetitionRule(listOf("maxsport", "4"), listOf("la-liga", "copa-del-rey")),
        CompetitionRule(listOf("max", "sport", "3"), listOf("serie-a", "ucl", "uel")),
        CompetitionRule(
            listOf("max", "sport", "4"),
            listOf("la-liga", "copa-del-rey", "ucl"),
        ),
        CompetitionRule(listOf("max", "sport"), listOf("serie-a", "ucl")),

        // --- SporTV (Brazil) -----------------------------------------------
        CompetitionRule(
            listOf("sportv"),
            listOf("libertadores", "copa-sudamericana"),
        ),

        // --- Setanta Sports (Eurasia and the Baltics) -----------------------
        CompetitionRule(
            listOf("setanta", "sports"),
            listOf("premier-league", "bundesliga", "la-liga"),
        ),

        // --- DAZN -----------------------------------------------------------
        CompetitionRule(listOf("dazn", "portugal"), listOf("premier-league")),
        CompetitionRule(listOf("dazn", "italy"), listOf("serie-a")),
        CompetitionRule(listOf("dazn", "germany"), listOf("bundesliga", "ucl")),
        CompetitionRule(listOf("dazn", "spain"), listOf("la-liga")),

        // --- T Sports (Bangladesh, not Turkey) -----------------------------
        CompetitionRule(
            listOf("tsports"),
            listOf("premier-league", "la-liga"),
        ),
        CompetitionRule(
            listOf("t sports"),
            listOf("premier-league", "la-liga"),
        ),

        // --- Ten Sports (Pakistan) ------------------------------------------
        CompetitionRule(listOf("ten", "sports"), listOf("premier-league")),
    )

    /**
     * Whether a word appears in a name.
     *
     * A word that is a number has to be a number on its own, because the slot
     * number is what the rule is about: "beIN Sports 1" is slot one, but the
     * "1" in "(1080p)" is a resolution.
     *
     * A short word has to be a whole word too. "uk" as a fragment appears
     * inside "Ukraine" and "Uzbekistan".
     *
     * A long word is matched as a fragment, because the brand is often
     * written with the words run together — "SporTV", "MAXSport".
     */
    private fun hasWord(lower: String, word: String): Boolean {
        val needsWholeWord = NUMERIC.matches(word) || word.length <= 3

        if (needsWholeWord) {
            return wholeWordPattern(word).containsMatchIn(lower)
        }

        return lower.contains(word)
    }

    /**
     * The pattern that matches a word on its own.
     *
     * The patterns are compiled once per word and cached, because this runs
     * for every word of every rule against every channel — compiling a
     * regex on each call is orders of magnitude more expensive than running
     * one, and it blocked the main thread for seconds on a mid-range phone.
     */
    private fun wholeWordPattern(word: String): Regex =
        WHOLE_WORD_PATTERNS.getOrPut(word) {
            Regex("(?<![\\p{L}\\p{N}])${Regex.escape(word)}(?![\\p{L}\\p{N}])")
        }

    /**
     * The rule that gives a channel its competitions.
     *
     * The channel's name is compared against each rule in turn, and the first
     * rule whose words are all present wins.
     *
     * A rule is skipped when the name already says a competition that the
     * rule contradicts. A rule that contradicts the name *ends* the search
     * rather than being skipped, and so does a rule that deliberately carries
     * nothing.
     */
    private fun ruleFor(name: String): CompetitionRule? {
        if (name.isEmpty()) return null

        val lower = name.lowercase()

        // What the name says outright, which a rule may not contradict.
        val stated = Competitions.of(name)

        for (rule in RULES) {
            if (!rule.words.all { hasWord(lower, it) }) continue

            // A rule that names the competition the name already states is in
            // agreement, not in conflict.
            if (stated.isNotEmpty() && !rule.competitions.contains(stated)) return null

            return rule
        }

        return null
    }

    /**
     * The competition a curated rule gives a channel.
     */
    fun curatedCompetition(name: String): String =
        ruleFor(name)?.competitions?.firstOrNull() ?: ""

    /**
     * Every competition a curated rule says the channel carries.
     */
    fun curatedCompetitions(name: String): List<String> =
        ruleFor(name)?.competitions ?: emptyList()

    /**
     * The competition a channel carries, from the curated map.
     *
     * The name's own competition and its club are consulted first, because a
     * name that says outright what it carries needs no rule — and the
     * registry lookup is the expensive one, so it is done once.
     */
    fun channelCompetitionFromRules(channel: Channel): String {
        val fromName = Competitions.of(channel.name)
        if (fromName.isNotEmpty()) return fromName

        val fromClub = Competitions.ofClub(channel.name)
        if (fromClub.isNotEmpty()) return fromClub

        return curatedCompetition(channel.name)
    }

    /**
     * The curated rules, for a future admin screen to show and edit.
     */
    fun curatedRules(): List<CompetitionRule> = RULES

    /** Whether a word is a number. */
    private val NUMERIC = Regex("^\\d+$")

    /** The whole-word patterns, compiled once per word. */
    private val WHOLE_WORD_PATTERNS = mutableMapOf<String, Regex>()
}
