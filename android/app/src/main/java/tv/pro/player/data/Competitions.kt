package tv.pro.player.data

import tv.pro.player.model.SportsLeague

/**
 * A competition the app tracks.
 */
data class Competition(
    /**
     * The canonical key.
     *
     * A stable, lowercase, hyphenated slug — `ucl`, `premier-league`,
     * `la-liga`. This is what the rest of the app compares.
     */
    val key: String,
    /** The full name, e.g. "UEFA Champions League". */
    val name: String,
    /** The short name shown on pills and card tags. */
    val shortName: String,
    /** The compact label, e.g. "UCL". */
    val abbreviation: String,
    /**
     * The ESPN competition slug, when the feed covers it.
     *
     * Empty for a competition the app tracks but the feed does not carry.
     */
    val espnSlug: String,
    /**
     * The position in the order the viewer cares about them.
     */
    val order: Int,
    /**
     * The phrases that mean this competition.
     *
     * The first phrase that appears wins, so the more specific phrase has to
     * come first.
     */
    val aliases: List<String>,
)

/**
 * The competitions the app knows about.
 *
 * A port of the web app's `src/utils/competitions.ts`. The two registries
 * have to agree on the canonical keys, because the web admin dashboard
 * writes `sports-league` tags using them and this app reads those tags.
 */
object Competitions {

    /**
     * The competitions the app tracks, in the order the viewer cares about them.
     */
    val ALL: List<Competition> = listOf(
        Competition(
            key = "ucl",
            name = "UEFA Champions League",
            shortName = "Champions League",
            abbreviation = "UCL",
            espnSlug = "uefa.champions",
            order = 0,
            aliases = listOf(
                "uefa champions league",
                "champions league",
                "uefa champions",
                "champions league hd",
            ),
        ),
        Competition(
            key = "premier-league",
            name = "English Premier League",
            shortName = "Premier League",
            abbreviation = "PL",
            espnSlug = "eng.1",
            order = 1,
            aliases = listOf(
                "english premier league",
                "premier league",
                "english premier",
                "premier league hd",
                "epl",
            ),
        ),
        Competition(
            key = "la-liga",
            name = "Spanish La Liga",
            shortName = "La Liga",
            abbreviation = "LaLiga",
            espnSlug = "esp.1",
            order = 2,
            aliases = listOf(
                "spanish la liga",
                "la liga",
                "laliga",
                "la liga hd",
                "primera division",
                "primera división",
            ),
        ),
        Competition(
            key = "serie-a",
            name = "Italian Serie A",
            shortName = "Serie A",
            abbreviation = "SerieA",
            espnSlug = "ita.1",
            order = 3,
            aliases = listOf("italian serie a", "serie a", "serie a hd", "calcio"),
        ),
        Competition(
            key = "bundesliga",
            name = "German Bundesliga",
            shortName = "Bundesliga",
            abbreviation = "Bundesliga",
            espnSlug = "ger.1",
            order = 4,
            aliases = listOf("german bundesliga", "bundesliga", "bundesliga hd"),
        ),
        Competition(
            key = "uel",
            name = "UEFA Europa League",
            shortName = "Europa League",
            abbreviation = "UEL",
            espnSlug = "uefa.europa",
            order = 5,
            aliases = listOf("uefa europa league", "europa league", "uefa europa"),
        ),
        Competition(
            key = "conference-league",
            name = "UEFA Conference League",
            shortName = "Conference League",
            abbreviation = "ECL",
            espnSlug = "uefa.europa.conf",
            order = 6,
            aliases = listOf("conference league", "uefa conference league"),
        ),
        Competition(
            key = "fa-cup",
            name = "FA Cup",
            shortName = "FA Cup",
            abbreviation = "FAC",
            espnSlug = "eng.fa",
            order = 7,
            aliases = listOf("fa cup", "the fa cup", "fa cup hd"),
        ),
        Competition(
            key = "copa-del-rey",
            name = "Copa del Rey",
            shortName = "Copa del Rey",
            abbreviation = "CDR",
            espnSlug = "esp.copa_del_rey",
            order = 8,
            aliases = listOf("copa del rey"),
        ),
        Competition(
            key = "coppa-italia",
            name = "Coppa Italia",
            shortName = "Coppa Italia",
            abbreviation = "CI",
            espnSlug = "ita.coppa_italia",
            order = 9,
            aliases = listOf("coppa italia"),
        ),
        Competition(
            key = "dfb-pokal",
            name = "DFB-Pokal",
            shortName = "DFB-Pokal",
            abbreviation = "DFB",
            espnSlug = "ger.dfb_pokal",
            order = 10,
            aliases = listOf("dfb pokal", "dfb-pokal"),
        ),
        Competition(
            key = "ligue-1",
            name = "French Ligue 1",
            shortName = "Ligue 1",
            abbreviation = "L1",
            espnSlug = "fra.1",
            order = 11,
            aliases = listOf("french ligue 1", "ligue 1", "ligue1"),
        ),
        Competition(
            key = "primeira-liga",
            name = "Primeira Liga",
            shortName = "Primeira Liga",
            abbreviation = "PL2",
            espnSlug = "por.1",
            order = 12,
            aliases = listOf("portuguese primeira liga", "primeira liga", "campeonato nacional"),
        ),
        Competition(
            key = "ekstraklasa",
            name = "Polish Ekstraklasa",
            shortName = "Ekstraklasa",
            abbreviation = "EKL",
            // ESPN does not cover the Polish league at all, so this
            // competition is matched by channel name only.
            espnSlug = "",
            order = 13,
            aliases = listOf("ekstraklasa", "polish ekstraklasa"),
        ),
        Competition(
            key = "libertadores",
            name = "CONMEBOL Libertadores",
            shortName = "Libertadores",
            abbreviation = "LIB",
            espnSlug = "conmebol.libertadores",
            order = 14,
            aliases = listOf("conmebol libertadores", "libertadores", "copa libertadores"),
        ),
        Competition(
            key = "copa-sudamericana",
            name = "CONMEBOL Sudamericana",
            shortName = "Sudamericana",
            abbreviation = "SUD",
            espnSlug = "conmebol.sudamericana",
            order = 15,
            aliases = listOf("conmebol sudamericana", "sudamericana", "copa sudamericana"),
        ),
        Competition(
            key = "efl",
            name = "EFL Championship",
            shortName = "Championship",
            abbreviation = "CH",
            espnSlug = "eng.2",
            order = 16,
            aliases = listOf("efl championship", "efl", "the championship", "football league championship"),
        ),
        Competition(
            key = "scottish",
            name = "Scottish Premiership",
            shortName = "Premiership",
            abbreviation = "SCO",
            espnSlug = "sco.1",
            order = 17,
            aliases = listOf("scottish premiership", "scottish premier", "scottish premiership"),
        ),
        Competition(
            key = "superliga",
            name = "Danish Superliga",
            shortName = "Superliga",
            abbreviation = "SL",
            espnSlug = "den.1",
            order = 18,
            aliases = listOf("danish superliga", "superliga"),
        ),
        Competition(
            key = "serbian-superliga",
            name = "Serbian SuperLiga",
            shortName = "SuperLiga",
            abbreviation = "SRB",
            // ESPN does not cover the Serbian league either, so this one is
            // matched by channel name only.
            espnSlug = "",
            order = 19,
            aliases = listOf("serbian superliga", "mozartsbet superliga", "super liga"),
        ),
    )

    /**
     * The number of patterns compiled so far.
     *
     * It is declared first, because the matchers below are built from it
     * and a Kotlin object's properties are initialised in the order they
     * are written.
     */
    private val patternCount = java.util.concurrent.atomic.AtomicInteger(0)

    /** The competitions, keyed by their canonical key. */
    private val BY_KEY: Map<String, Competition> = ALL.associateBy { it.key }

    /**
     * The ESPN slugs, mapped to their canonical key.
     */
    private val BY_ESPN_SLUG: Map<String, String> =
        ALL.filter { it.espnSlug.isNotEmpty() }.associate { it.espnSlug to it.key }

    /**
     * The alias matchers, in the order they are tried.
     *
     * The patterns are compiled once, here, rather than on every comparison.
     * Compiling a regex is far more expensive than running one, and this
     * lookup runs for every alias and every club against every channel in the
     * catalogue — so compiling per call costs tens of thousands of
     * compilations for a single pass over the sports catalogue, which on a
     * mid-range phone is several seconds of blocked main thread.
     *
     * The list is ordered longest-alias-first, so the most specific phrase
     * still wins: "premier league" over "premier", "champions league" over a
     * bare "champions".
     */
    private val ALIAS_MATCHERS: List<Pair<Regex, String>> = buildMap {
        val aliases = ALL.flatMap { competition ->
            competition.aliases.map { alias -> alias to competition.key }
        }.sortedByDescending { it.first.length }

        for ((alias, key) in aliases) {
            // The first (longest) alias to claim a phrase wins it.
            if (!containsKey(alias)) put(alias, key)
        }
    }.map { (alias, key) -> wordPattern(alias) to key }

    /**
     * The club the channel carries, and the competition it stands for.
     *
     * iptv-org names a channel after the *club* far more often than after
     * the competition — "Bayern TV", "Real Madrid TV", "Sky Sports Arsenal".
     */
    private val CLUB_COMPETITIONS: List<Pair<String, String>> = listOf(
        // Premier League
        "arsenal" to "premier-league",
        "chelsea" to "premier-league",
        "liverpool" to "premier-league",
        "manchester city" to "premier-league",
        "manchester united" to "premier-league",
        "tottenham" to "premier-league",
        "newcastle united" to "premier-league",
        "aston villa" to "premier-league",
        "brighton" to "premier-league",
        "west ham" to "premier-league",
        "crystal palace" to "premier-league",
        "nottingham forest" to "premier-league",
        "leeds united" to "premier-league",
        "everton" to "premier-league",
        "fulham" to "premier-league",
        "wolves" to "premier-league",
        "brentford" to "premier-league",
        "bournemouth" to "premier-league",

        // La Liga
        "real madrid" to "la-liga",
        "barcelona" to "la-liga",
        "atletico madrid" to "la-liga",
        "atleti" to "la-liga",
        "athletic club" to "la-liga",
        "athletic bilbao" to "la-liga",
        "sevilla" to "la-liga",
        "real sociedad" to "la-liga",
        "real betis" to "la-liga",
        "villarreal" to "la-liga",
        "valencia" to "la-liga",
        "girona" to "la-liga",
        "celta vigo" to "la-liga",
        "espanyol" to "la-liga",
        "getafe" to "la-liga",
        "rayo vallecano" to "la-liga",
        "mallorca" to "la-liga",
        "osasuna" to "la-liga",
        "alaves" to "la-liga",

        // Serie A
        "juventus" to "serie-a",
        "ac milan" to "serie-a",
        "inter milan" to "serie-a",
        "napoli" to "serie-a",
        "roma" to "serie-a",
        "lazio" to "serie-a",
        "atalanta" to "serie-a",
        "fiorentina" to "serie-a",
        "bologna" to "serie-a",
        "torino" to "serie-a",
        "genoa" to "serie-a",
        "monza" to "serie-a",
        "sampdoria" to "serie-a",
        "verona" to "serie-a",

        // Bundesliga
        "bayern" to "bundesliga",
        "dortmund" to "bundesliga",
        "borussia" to "bundesliga",
        "leverkusen" to "bundesliga",
        "bayern munich" to "bundesliga",
        "bayern munchen" to "bundesliga",
        "leipzig" to "bundesliga",
        "frankfurt" to "bundesliga",
        "stuttgart" to "bundesliga",
        "wolfsburg" to "bundesliga",
        "gladbach" to "bundesliga",
        "monchengladbach" to "bundesliga",
        "hoffenheim" to "bundesliga",
        "werder bremen" to "bundesliga",
        "hamburger" to "bundesliga",

        // Champions League
        "psg" to "ucl",
        "paris saint" to "ucl",
        "ajax" to "ucl",
        "benfica" to "ucl",
        "porto" to "ucl",
        "celtic" to "ucl",
        "galatasaray" to "ucl",
        "shakhtar" to "ucl",
        "salzburg" to "ucl",
        "copenhagen" to "ucl",
    )

    /**
     * Clubs whose bare name collides with something else.
     *
     * "Inter" is an MLS club when it is followed by a city, and "Milan" is a
     * shopping channel when it is followed by an unrelated word.
     */
    private val EXACT_CLUB_COMPETITIONS: List<Pair<String, String>> = listOf(
        "inter" to "serie-a",
        "milan" to "serie-a",
    )

    /**
     * The club matchers, compiled once.
     *
     * See [ALIAS_MATCHERS] for why the patterns are built here rather than
     * per comparison.
     */
    private val CLUB_MATCHERS: List<Pair<Regex, String>> =
        CLUB_COMPETITIONS.map { (club, key) -> wordPattern(club) to key }

    /**
     * The exact-club matchers, compiled once.
     *
     * These match only when the bare word stands alone or names the channel
     * outright with one of the suffixes a broadcaster adds.
     */
    private val EXACT_CLUB_MATCHERS: List<Pair<Regex, String>> =
        EXACT_CLUB_COMPETITIONS.map { (club, key) ->
            counted(
                "^${Regex.escape(club)}(\\s+(tv|channel|hd|f1|4k))?$",
                RegexOption.IGNORE_CASE,
            ) to key
        }

    /**
     * The competition a piece of text belongs to.
     *
     * The text is compared against every competition's aliases, longest
     * first, so the most specific phrase wins.
     *
     * @param text The channel name, group or admin tag.
     * @returns The canonical key, or an empty string when nothing matched.
     */
    fun of(text: String): String {
        if (text.isEmpty()) return ""

        val lower = text.lowercase()

        for ((pattern, key) in ALIAS_MATCHERS) {
            if (pattern.containsMatchIn(lower)) return key
        }

        return ""
    }

    /**
     * The competition a club's channel stands for.
     */
    fun ofClub(text: String): String {
        if (text.isEmpty()) return ""

        val lower = text.lowercase().trim()

        // The bare word has to stand alone, or name the channel outright
        // with one of the suffixes a broadcaster adds. "Inter Miami" and
        // "Milan Fashion" fail both tests, so they are not clubs.
        for ((pattern, key) in EXACT_CLUB_MATCHERS) {
            if (pattern.matches(lower)) return key
        }

        for ((pattern, key) in CLUB_MATCHERS) {
            if (pattern.containsMatchIn(lower)) return key
        }

        return ""
    }

    /**
     * The canonical key for an ESPN competition slug.
     */
    fun forEspnSlug(slug: String): String = BY_ESPN_SLUG[slug] ?: ""

    /**
     * The competition a canonical key names.
     */
    fun byKey(key: String): Competition? = BY_KEY[key]

    /**
     * The competitions, ordered the way the viewer cares about them.
     */
    fun inOrder(): List<Competition> = ALL.sortedBy { it.order }

    /**
     * The competitions the score feed is asked for.
     *
     * Derived from the registry rather than hand-written, because a
     * hand-written list and a registry of twenty competitions drift apart.
     */
    fun feedLeagues(): List<SportsLeague> =
        ALL.filter { it.espnSlug.isNotEmpty() }
            .sortedBy { it.order }
            .map {
                SportsLeague(
                    slug = it.espnSlug,
                    name = it.name,
                    shortName = it.shortName,
                    abbreviation = it.abbreviation,
                )
            }

    /**
     * The position of a competition in the viewer's order.
     *
     * A competition the app does not track comes after every one it does.
     */
    fun rank(key: String): Int = RANKS[key] ?: ALL.size

    /**
     * The competitions' positions, resolved once.
     *
     * The rank used to be counted from the registry on every call, which
     * made it a linear scan inside a sort's comparator.
     */
    private val RANKS: Map<String, Int> = buildMap {
        for (competition in ALL) {
            put(competition.key, ALL.count { it.order < competition.order })
        }
    }

    /**
     * The pattern that matches a phrase as a whole word.
     *
     * The phrase is matched on word boundaries, so "Bayern" matches
     * "Bayern TV" but not "Bayernsberg".
     *
     * The pattern is built once per phrase and reused, because compiling a
     * regex costs far more than running one — and these patterns are run
     * against every channel in the catalogue.
     */
    private fun wordPattern(phrase: String): Regex =
        counted(
            "(^|[^\\p{L}\\p{N}])${Regex.escape(phrase)}($|[^\\p{L}\\p{N}])",
            null,
        )

    /**
     * How many patterns have been compiled since the last count.
     *
     * The lookup is supposed to compile its patterns once and reuse them.
     * This counter is how the tests prove it: the count must not move when
     * the lookup is used, no matter how many channels it is asked about.
     */
    internal fun compiledPatternCount(): Int = patternCount.get()

    /**
     * Compiles a pattern and counts it.
     *
     * Every pattern in the lookup goes through here, so the counter is a
     * true measure of how much regex compilation the lookup has caused.
     */
    private fun counted(pattern: String, option: RegexOption? = null): Regex {
        patternCount.incrementAndGet()
        return if (option == null) Regex(pattern) else Regex(pattern, option)
    }
}
