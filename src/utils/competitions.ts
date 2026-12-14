/**
 * The competitions the app knows about.
 *
 * The score feed and the channel list are two different worlds that have to
 * meet: a match belongs to a competition, and a channel *carries* a
 * competition. Without a shared vocabulary they cannot be lined up — the
 * feed says `esp.1` and a channel says "La Liga", and nothing joins them.
 *
 * This module is that vocabulary. Every competition has a canonical key, and
 * both sides are mapped onto it:
 *
 * - the feed's ESPN slug (`esp.1`) becomes a canonical key (`la-liga`)
 * - a channel's name, group or admin tag becomes the same canonical key
 *
 * The key is what everything downstream compares, so "the La Liga match" and
 * "the La Liga channel" are the same thing to the app.
 */

import type { SportsLeague } from '../types/sports'

/**
 * A competition the app tracks.
 */
export interface Competition {
  /**
   * The canonical key.
   *
   * A stable, lowercase, hyphenated slug — `ucl`, `premier-league`,
   * `la-liga`. This is what the rest of the app compares, so it never
   * changes once it is written.
   */
  key: string
  /** The full name, e.g. "UEFA Champions League". */
  name: string
  /** The short name shown on pills and card tags, e.g. "Champions League". */
  shortName: string
  /** The compact label, e.g. "UCL". */
  abbreviation: string
  /**
   * The ESPN competition slug, when the feed covers it.
   *
   * Empty for a competition the app tracks but the feed does not carry —
   * the domestic cups, for instance, which are matched by name only.
   */
  espnSlug: string
  /**
   * The position in the order the viewer cares about them.
   *
   * The Champions League first, then the domestic leagues most viewers
   * watch, then the rest. A list sorted purely by name buries the Premier
   * League between "Paramount" and "Patria", and nobody opening a sports
   * app is looking for "Patria".
   */
  order: number
  /**
   * The phrases that mean this competition.
   *
   * Matched against a channel's name, group or admin tag. The first phrase
   * that appears wins, so the more specific phrase has to come first: a
   * channel named "La Liga 2" should not be filed under the Premier League
   * just because "la liga" appears somewhere in its name.
   */
  aliases: string[]
}

/**
 * The competitions the app tracks, in the order the viewer cares about them.
 *
 * The Champions League leads because it is the competition that crosses
 * borders and brings the biggest audience; the domestic leagues follow in the
 * order they are most watched.
 */
export const COMPETITIONS: Competition[] = [
  {
    key: 'ucl',
    name: 'UEFA Champions League',
    shortName: 'Champions League',
    abbreviation: 'UCL',
    espnSlug: 'uefa.champions',
    order: 0,
    aliases: [
      'uefa champions league',
      'champions league',
      'uefa champions',
      'champions league hd',
    ],
  },
  {
    key: 'premier-league',
    name: 'English Premier League',
    shortName: 'Premier League',
    abbreviation: 'PL',
    espnSlug: 'eng.1',
    order: 1,
    aliases: [
      'english premier league',
      'premier league',
      'english premier',
      'premier league hd',
      'epl',
    ],
  },
  {
    key: 'la-liga',
    name: 'Spanish La Liga',
    shortName: 'La Liga',
    abbreviation: 'LaLiga',
    espnSlug: 'esp.1',
    order: 2,
    aliases: [
      'spanish la liga',
      'la liga',
      'laliga',
      'la liga hd',
      'primera division',
      'primera división',
    ],
  },
  {
    key: 'serie-a',
    name: 'Italian Serie A',
    shortName: 'Serie A',
    abbreviation: 'SerieA',
    espnSlug: 'ita.1',
    order: 3,
    aliases: [
      'italian serie a',
      'serie a',
      'serie a hd',
      'calcio',
    ],
  },
  {
    key: 'bundesliga',
    name: 'German Bundesliga',
    shortName: 'Bundesliga',
    abbreviation: 'Bundesliga',
    espnSlug: 'ger.1',
    order: 4,
    aliases: [
      'german bundesliga',
      'bundesliga',
      'bundesliga hd',
    ],
  },
  {
    key: 'uel',
    name: 'UEFA Europa League',
    shortName: 'Europa League',
    abbreviation: 'UEL',
    espnSlug: 'uefa.europa',
    order: 5,
    aliases: [
      'uefa europa league',
      'europa league',
      'uefa europa',
    ],
  },
  {
    key: 'conference-league',
    name: 'UEFA Conference League',
    shortName: 'Conference League',
    abbreviation: 'ECL',
    espnSlug: 'uefa.europa.conf',
    order: 6,
    aliases: ['conference league', 'uefa conference league'],
  },
  {
    key: 'fa-cup',
    name: 'FA Cup',
    shortName: 'FA Cup',
    abbreviation: 'FAC',
    espnSlug: 'eng.fa',
    order: 7,
    aliases: ['fa cup', 'the fa cup', 'fa cup hd'],
  },
  {
    key: 'copa-del-rey',
    name: 'Copa del Rey',
    shortName: 'Copa del Rey',
    abbreviation: 'CDR',
    espnSlug: 'esp.copa_del_rey',
    order: 8,
    aliases: ['copa del rey'],
  },
  {
    key: 'coppa-italia',
    name: 'Coppa Italia',
    shortName: 'Coppa Italia',
    abbreviation: 'CI',
    espnSlug: 'ita.coppa_italia',
    order: 9,
    aliases: ['coppa italia'],
  },
  {
    key: 'dfb-pokal',
    name: 'DFB-Pokal',
    shortName: 'DFB-Pokal',
    abbreviation: 'DFB',
    espnSlug: 'ger.dfb_pokal',
    order: 10,
    aliases: ['dfb pokal', 'dfb-pokal'],
  },
  {
    key: 'ligue-1',
    name: 'French Ligue 1',
    shortName: 'Ligue 1',
    abbreviation: 'L1',
    espnSlug: 'fra.1',
    order: 11,
    aliases: ['french ligue 1', 'ligue 1', 'ligue1'],
  },
  {
    key: 'primeira-liga',
    name: 'Primeira Liga',
    shortName: 'Primeira Liga',
    abbreviation: 'PL2',
    espnSlug: 'por.1',
    order: 12,
    aliases: ['portuguese primeira liga', 'primeira liga', 'campeonato nacional'],
  },
  {
    key: 'ekstraklasa',
    name: 'Polish Ekstraklasa',
    shortName: 'Ekstraklasa',
    abbreviation: 'EKL',
    // ESPN does not cover the Polish league at all — its own league index
    // (220 competitions) has no slug for it — so this competition is
    // matched by channel name only.
    espnSlug: '',
    order: 13,
    aliases: ['ekstraklasa', 'polish ekstraklasa'],
  },
  {
    key: 'libertadores',
    name: 'CONMEBOL Libertadores',
    shortName: 'Libertadores',
    abbreviation: 'LIB',
    espnSlug: 'conmebol.libertadores',
    order: 14,
    aliases: ['conmebol libertadores', 'libertadores', 'copa libertadores'],
  },
  {
    key: 'copa-sudamericana',
    name: 'CONMEBOL Sudamericana',
    shortName: 'Sudamericana',
    abbreviation: 'SUD',
    espnSlug: 'conmebol.sudamericana',
    order: 15,
    aliases: ['conmebol sudamericana', 'sudamericana', 'copa sudamericana'],
  },
  {
    key: 'efl',
    name: 'EFL Championship',
    shortName: 'Championship',
    abbreviation: 'CH',
    espnSlug: 'eng.2',
    order: 16,
    aliases: ['efl championship', 'efl', 'the championship', 'football league championship'],
  },
  {
    key: 'scottish',
    name: 'Scottish Premiership',
    shortName: 'Premiership',
    abbreviation: 'SCO',
    espnSlug: 'sco.1',
    order: 17,
    aliases: ['scottish premiership', 'scottish premier', 'scottish premiership'],
  },
  {
    key: 'superliga',
    name: 'Danish Superliga',
    shortName: 'Superliga',
    abbreviation: 'SL',
    espnSlug: 'den.1',
    order: 18,
    aliases: ['danish superliga', 'superliga'],
  },
  {
    key: 'serbian-superliga',
    name: 'Serbian SuperLiga',
    shortName: 'SuperLiga',
    abbreviation: 'SRB',
    // ESPN does not cover the Serbian league either, so this one is matched
    // by channel name only.
    espnSlug: '',
    order: 19,
    aliases: ['serbian superliga', 'mozartsbet superliga', 'super liga'],
  },
]

/** The competitions, keyed by their canonical key. */
const BY_KEY = new Map(COMPETITIONS.map((competition) => [competition.key, competition]))

/**
 * The ESPN slugs, mapped to their canonical key.
 *
 * The feed is the authority on which competitions it covers; the registry
 * says what they are called here.
 */
const BY_ESPN_SLUG = new Map(
  COMPETITIONS.filter((competition) => competition.espnSlug).map((competition) => [
    competition.espnSlug,
    competition.key,
  ]),
)

/**
 * The competitions, keyed by the first alias that identifies them.
 *
 * The aliases are indexed longest-first so that "premier league" wins over
 * "premier" and "champions league" wins over a bare "champions".
 */
const BY_ALIAS = (() => {
  const index = new Map<string, string>()
  const aliases = COMPETITIONS.flatMap((competition) =>
    competition.aliases.map((alias) => ({ alias, key: competition.key })),
  )
  // Longest first: a longer phrase is the more specific one, and the more
  // specific one has to be found first.
  aliases.sort((a, b) => b.alias.length - a.alias.length)
  for (const entry of aliases) {
    // The first (longest) alias to claim a phrase wins it.
    if (!index.has(entry.alias)) index.set(entry.alias, entry.key)
  }
  return index
})()

/**
 * The club the channel carries, and the competition it stands for.
 *
 * iptv-org names a channel after the *club* far more often than after the
 * competition — "Bayern TV", "Real Madrid TV", "Sky Sports Arsenal" — so a
 * viewer looking for the Bundesliga expects to find the Bayern channel there.
 *
 * The club is matched as a whole word, so "Bayern" matches "Bayern TV" and
 * "FC Bayern München" but not "Bayernsberg".
 */
const CLUB_COMPETITIONS: Array<[string, string]> = [
  // Premier League
  ['arsenal', 'premier-league'],
  ['chelsea', 'premier-league'],
  ['liverpool', 'premier-league'],
  ['manchester city', 'premier-league'],
  ['manchester united', 'premier-league'],
  ['tottenham', 'premier-league'],
  ['newcastle united', 'premier-league'],
  ['aston villa', 'premier-league'],
  ['brighton', 'premier-league'],
  ['west ham', 'premier-league'],
  ['crystal palace', 'premier-league'],
  ['nottingham forest', 'premier-league'],
  ['leeds united', 'premier-league'],
  ['everton', 'premier-league'],
  ['fulham', 'premier-league'],
  ['wolves', 'premier-league'],
  ['brentford', 'premier-league'],
  ['bournemouth', 'premier-league'],

  // La Liga
  ['real madrid', 'la-liga'],
  ['barcelona', 'la-liga'],
  ['atletico madrid', 'la-liga'],
  ['atleti', 'la-liga'],
  ['athletic club', 'la-liga'],
  ['athletic bilbao', 'la-liga'],
  ['sevilla', 'la-liga'],
  ['real sociedad', 'la-liga'],
  ['real betis', 'la-liga'],
  ['villarreal', 'la-liga'],
  ['valencia', 'la-liga'],
  ['girona', 'la-liga'],
  ['celta vigo', 'la-liga'],
  ['espanyol', 'la-liga'],
  ['getafe', 'la-liga'],
  ['rayo vallecano', 'la-liga'],
  ['mallorca', 'la-liga'],
  ['osasuna', 'la-liga'],
  ['alaves', 'la-liga'],

  // Serie A
  ['juventus', 'serie-a'],
  ['ac milan', 'serie-a'],
  ['inter milan', 'serie-a'],
  ['napoli', 'serie-a'],
  ['roma', 'serie-a'],
  ['lazio', 'serie-a'],
  ['atalanta', 'serie-a'],
  ['fiorentina', 'serie-a'],
  ['bologna', 'serie-a'],
  ['torino', 'serie-a'],
  ['genoa', 'serie-a'],
  ['monza', 'serie-a'],
  ['sampdoria', 'serie-a'],
  ['verona', 'serie-a'],

  // Bundesliga
  ['bayern', 'bundesliga'],
  ['dortmund', 'bundesliga'],
  ['borussia', 'bundesliga'],
  ['leverkusen', 'bundesliga'],
  ['bayern munich', 'bundesliga'],
  ['bayern munchen', 'bundesliga'],
  ['leipzig', 'bundesliga'],
  ['frankfurt', 'bundesliga'],
  ['stuttgart', 'bundesliga'],
  ['wolfsburg', 'bundesliga'],
  ['gladbach', 'bundesliga'],
  ['monchengladbach', 'bundesliga'],
  ['hoffenheim', 'bundesliga'],
  ['werder bremen', 'bundesliga'],
  ['hamburger', 'bundesliga'],

  // Champions League
  ['psg', 'ucl'],
  ['paris saint', 'ucl'],
  ['ajax', 'ucl'],
  ['benfica', 'ucl'],
  ['porto', 'ucl'],
  ['celtic', 'ucl'],
  ['galatasaray', 'ucl'],
  ['shakhtar', 'ucl'],
  ['salzburg', 'ucl'],
  ['copenhagen', 'ucl'],
]

/**
 * The competition a piece of text belongs to.
 *
 * The text is compared against every competition's aliases, longest first, so
 * the most specific phrase wins: "Premier League" is matched before "PL",
 * and "La Liga" before a bare "Liga".
 *
 * @param text The channel name, group or admin tag.
 * @returns The canonical key, or an empty string when nothing matched.
 */
export function competitionOf(text: string): string {
  if (!text) return ''

  const lower = text.toLowerCase()

  for (const [alias, key] of BY_ALIAS) {
    if (includesWord(lower, alias)) return key
  }

  return ''
}

/**
 * Clubs whose bare name collides with something else.
 *
 * "Inter" is an MLS club when it is followed by a city, and "Milan" is a
 * shopping channel when it is followed by a word that has nothing to do
 * with football. Both are common enough in real playlists to be worth
 * handling, and both are handled by requiring the bare word to stand
 * alone or to name the channel outright.
 *
 * These are checked before the general list, because the general list
 * matches the bare word anywhere in the name.
 */
const EXACT_CLUB_COMPETITIONS: Array<[string, string]> = [
  ['inter', 'serie-a'],
  ['milan', 'serie-a'],
]

/**
 * The competition a club's channel stands for.
 *
 * @param text The channel name.
 * @returns The canonical key, or an empty string when no club matched.
 */
export function competitionOfClub(text: string): string {
  if (!text) return ''

  const lower = text.toLowerCase()

  for (const [club, key] of EXACT_CLUB_COMPETITIONS) {
    // The bare word has to stand alone, or name the channel outright with
    // one of the suffixes a broadcaster adds. "Inter Miami" and "Milan
    // Fashion" fail both tests, so they are not clubs.
    const pattern = new RegExp(
      `^${escapeRegExp(club)}(\\s+(tv|channel|hd|f1|4k))?$`,
      'u',
    )
    if (pattern.test(lower.trim())) return key
  }

  for (const [club, key] of CLUB_COMPETITIONS) {
    if (includesWord(lower, club)) return key
  }

  return ''
}

/**
 * The canonical key for an ESPN competition slug.
 *
 * @param slug The feed's slug, e.g. `esp.1`.
 * @returns The canonical key, or an empty string when the feed covers a
 *          competition the app does not track.
 */
export function competitionForEspnSlug(slug: string): string {
  return BY_ESPN_SLUG.get(slug) ?? ''
}

/**
 * The competition a canonical key names.
 *
 * @param key The canonical key.
 * @returns The competition, or undefined when the key is unknown.
 */
export function competitionByKey(key: string): Competition | undefined {
  return BY_KEY.get(key)
}

/**
 * The competitions, ordered the way the viewer cares about them.
 *
 * @returns A copy, so a caller cannot reorder the registry.
 */
export function competitionsInOrder(): Competition[] {
  return [...COMPETITIONS].sort((a, b) => a.order - b.order)
}

/**
 * The competitions the score feed is asked for.
 *
 * Derived from the registry rather than hand-written, because a hand-written
 * list and a registry of twenty competitions drift apart: fourteen of the
 * registry's slugs were never requested, so a competition the app knew about
 * — the DFB-Pokal, the Copa del Rey, the Libertadores — could never have a
 * fixture card, and the curated map went on offering channels for
 * competitions whose fixtures did not exist.
 *
 * A competition with no slug is still tracked; it is matched by channel name
 * only, which is how it already works.
 *
 * @returns The leagues to ask the feed for, in the viewer's order.
 */
export function feedLeagues(): SportsLeague[] {
  return COMPETITIONS.filter((competition) => competition.espnSlug)
    .sort((a, b) => a.order - b.order)
    .map((competition) => ({
      slug: competition.espnSlug,
      name: competition.name,
      shortName: competition.shortName,
      abbreviation: competition.abbreviation,
    }))
}

/**
 * The position of a competition in the viewer's order.
 *
 * A competition the app does not track comes after every one it does, and
 * the ones it does not track are ordered among themselves by name.
 *
 * @param key The canonical key.
 * @returns The rank. Lower comes first.
 */
export function competitionRank(key: string): number {
  const competition = BY_KEY.get(key)
  if (!competition) return COMPETITIONS.length

  // The competitions are not contiguous in `order` once the registry grows,
  // so the rank is the count of the competitions that come first.
  return COMPETITIONS.filter((entry) => entry.order < competition.order).length
}

/**
 * Whether a text contains a phrase as a whole word.
 *
 * The phrase is matched on word boundaries, so "Bayern" matches "Bayern TV"
 * and "FC Bayern München" but not "Bayernsberg".
 */
function includesWord(text: string, phrase: string): boolean {
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(phrase)}($|[^\\p{L}\\p{N}])`, 'u')
  return pattern.test(text)
}

/** Escapes the characters that carry meaning in a regular expression. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
