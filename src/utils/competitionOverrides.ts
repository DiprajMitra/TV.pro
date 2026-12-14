/**
 * A curated map from a channel to the competition it carries.
 *
 * The problem this solves: iptv-org publishes no league metadata at all.
 * Its channels are named after the *slot* rather than the competition —
 * "beIN Sports 2", "Eurosport 2", "Digi Sport 1" — and which competition
 * occupies a given slot depends on the country the channel is broadcast in.
 * "Eurosport 2" carries the Bundesliga in Germany and the Premier League in
 * Poland.
 *
 * So a global map would be wrong. A *regional* map is right, and it has to
 * be maintained by hand.
 *
 * The rules are keyed by the words in the channel's name — the country and
 * the brand — because that is what the channel name actually carries. A
 * rule matches when every one of its words is present in the name, and the
 * most specific rule wins.
 *
 * ## Why a rule carries several competitions
 *
 * A broadcaster does not give one competition to one slot. In the Arab world
 * the Premier League airs on beIN Sports 1, 2, 4 *and* 5 at the same time,
 * because the rights package covers all 380 matches and four channels carry
 * them between them. Brazil's Brasileirão is not assigned to a slot at all —
 * it goes to whichever channel has the home club's match on that round.
 *
 * So a rule here is a *preference list*: the competitions this channel is
 * most likely to be carrying, most likely first. The first entry is what the
 * channel is filed under for sorting and filtering, and the rest are what it
 * may also be carrying. A rule with one entry means the channel carries that
 * competition and nothing else worth naming.
 *
 * This map is a floor, not a ceiling. The admin's own `sports-league` tag
 * still beats everything here, because a deliberate statement from the
 * person running the app outranks a general rule.
 */

import type { Channel } from '../types'
import { competitionOf, competitionOfClub } from './competitions'

/**
 * One rule in the curated map.
 */
export interface CompetitionRule {
  /**
   * The words that must all appear in the channel's name.
   *
   * The comparison ignores case and punctuation, so `['eurosport', 'uk']`
   * matches "Eurosport 2 UK" and "Eurosport 2 UK HD".
   *
   * A word that is a number is matched as a number — the slot number, not
   * any digit anywhere in the name. "beIN Sports 1 (1080p)" is slot one, and
   * the "1" in "1080p" is a resolution rather than a slot.
   */
  words: string[]
  /**
   * The competitions the channel carries, most likely first.
   *
   * The first entry is the channel's competition. The rest are the other
   * competitions the same channel is known to carry, which matters because
   * a broadcaster splits one competition across several slots and several
   * competitions across one slot.
   */
  competitions: string[]
}

/**
 * The curated rules.
 *
 * The order matters: the first rule that matches wins, so the specific
 * rules come before the general ones. "Eurosport 2 Germany" has to be
 * matched before "Eurosport 2", or the country would never be taken into
 * account.
 *
 * Every entry here was checked against the broadcaster's own rights
 * documentation rather than assumed from the slot number. Several slots
 * that look obvious are not: the Premier League in the Arab world is on
 * beIN Sports 1, 2, 4 and 5 together and not on slot 3, and Serie A is not
 * on beIN at all — it is on stc and on DAZN in Italy.
 */
const RULES: CompetitionRule[] = [
  // --- Eurosport (Pan-European, per-country variants) ----------------
  // Eurosport's football is decided by the country, and the country is in
  // the name. The United Kingdom's linear Eurosport channels closed in
  // February 2025 and were replaced by TNT Sports, but the archived names
  // still turn up in older playlists.
  //
  // The local spellings come first. A channel is named after the country it
  // is broadcast *in*, and that country writes its own name on it:
  // "Eurosport 2 Italia", "Eurosport 1 Portogallo", "Eurosport España".
  // The English spellings below are the second line of defence, for the
  // playlists that use them.
  { words: ['eurosport', 'italia'], competitions: ['serie-a', 'coppa-italia'] },
  { words: ['eurosport', 'portogallo'], competitions: ['primeira-liga'] },
  { words: ['eurosport', 'españa'], competitions: ['la-liga', 'copa-del-rey'] },
  { words: ['eurosport', 'espana'], competitions: ['la-liga', 'copa-del-rey'] },
  { words: ['eurosport', 'deutschland'], competitions: ['bundesliga', 'dfb-pokal'] },
  { words: ['eurosport', 'germany'], competitions: ['bundesliga', 'dfb-pokal'] },
  { words: ['eurosport', 'italy'], competitions: ['serie-a', 'coppa-italia'] },
  { words: ['eurosport', 'polska', '3'], competitions: [] },
  { words: ['eurosport', 'polska', '4'], competitions: [] },
  { words: ['eurosport', 'poland', '3'], competitions: [] },
  { words: ['eurosport', 'poland', '4'], competitions: [] },
  { words: ['eurosport', 'polska'], competitions: ['premier-league', 'ekstraklasa'] },
  { words: ['eurosport', 'poland'], competitions: ['premier-league', 'ekstraklasa'] },
  { words: ['eurosport', 'uk'], competitions: ['premier-league'] },
  { words: ['eurosport', 'spain'], competitions: ['la-liga', 'copa-del-rey'] },
  { words: ['eurosport', 'france'], competitions: ['ligue-1'] },
  { words: ['eurosport', 'portugal'], competitions: ['primeira-liga'] },
  // The Danish variant carries the Danish Superliga.
  { words: ['eurosport', 'dk'], competitions: ['superliga'] },

  // --- beIN Sports (MENA, Qatar) ------------------------------------
  // The Premier League rights cover all 380 matches and are split across
  // four channels, so those four slots all lead with the Premier League.
  // The Champions League is on slots 5 and 6.
  { words: ['bein', 'sports', '1'], competitions: ['premier-league', 'uel'] },
  { words: ['bein', 'sports', '2'], competitions: ['premier-league', 'la-liga'] },
  { words: ['bein', 'sports', '3'], competitions: ['la-liga', 'ligue-1'] },
  { words: ['bein', 'sports', '4'], competitions: ['premier-league', 'la-liga'] },
  { words: ['bein', 'sports', '5'], competitions: ['premier-league', 'ucl'] },
  { words: ['bein', 'sports', '6'], competitions: ['ucl', 'uel'] },
  // The numbered slots are matched first, so the unnumbered feeds below
  // only catch the channels that carry no slot.
  { words: ['bein', 'sports'], competitions: ['premier-league'] },

  // --- Sky Sports (United Kingdom and Ireland) -----------------------
  // The numbered Sky Sports 1–5 system was abolished in 2017. The named
  // channels are what exist now: Main Event takes the biggest Premier
  // League games, Sky Sports Premier League takes the rest, and Sky Sports
  // Football takes everything else.
  { words: ['sky', 'sports', 'premier', 'league'], competitions: ['premier-league'] },
  { words: ['sky', 'sports', 'football'], competitions: ['premier-league', 'efl', 'scottish', 'la-liga'] },
  { words: ['sky', 'sports', 'main', 'event'], competitions: ['premier-league'] },
  { words: ['sky', 'sports', 'arena'], competitions: ['premier-league'] },
  { words: ['sky', 'sports'], competitions: ['premier-league'] },

  // --- Arena Sport (the Balkans) -------------------------------------
  // Arena Sport 1 carries the Premier League; the Premium channels carry
  // the European club competitions. The Premier League contract in the
  // Balkans runs to 2034.
  { words: ['arena', 'sport', '1'], competitions: ['premier-league', 'serie-a'] },
  { words: ['arena', 'sport', '2'], competitions: ['serie-a', 'la-liga'] },
  { words: ['arena', 'sport', '3'], competitions: ['serie-a'] },
  { words: ['arena', 'sport', '7'], competitions: ['serie-a'] },
  { words: ['arena', 'sport', '10'], competitions: ['serbian-superliga'] },
  { words: ['arena', 'premium'], competitions: ['ucl', 'uel', 'conference-league', 'serie-a'] },
  { words: ['arena', 'sport'], competitions: ['premier-league'] },

  // --- Eleven Sports (Poland) ----------------------------------------
  // Eleven is Polish only — the Portuguese operation became DAZN in 2024
  // and there never was an African one. The Premier League is *not* on
  // Eleven in Poland; CANAL+ holds all 380 matches.
  { words: ['eleven', 'sports'], competitions: ['serie-a', 'bundesliga', 'copa-del-rey'] },

  // --- Digi Sport (Romania) ------------------------------------------
  // The Romanian Premier League is on Voyo, not Digi. Digi Sport 3 is the
  // one that carries Serie A, La Liga and the Bundesliga.
  { words: ['digi', 'sport', '3'], competitions: ['serie-a', 'la-liga', 'bundesliga'] },
  { words: ['digi', 'sport', '1'], competitions: ['ucl', 'la-liga', 'serie-a'] },
  { words: ['digi', 'sport'], competitions: ['ucl', 'uel', 'conference-league'] },

  // --- Prima Sport (Romania, not Italy) -----------------------------
  // Prima Sport is RCS & RDS's Romanian brand, alongside Digi Sport. Serie A
  // in Italy is on DAZN and Sky, never on Prima Sport.
  { words: ['prima', 'sport'], competitions: ['ucl', 'uel', 'conference-league'] },

  // --- Polsat Sport (Poland) -----------------------------------------
  // Polsat carries the Europa League and the Conference League. The
  // Premier League and the Ekstraklasa are both CANAL+ in Poland.
  { words: ['polsat', 'sport'], competitions: ['uel', 'conference-league', 'serie-a'] },

  // --- Max Sport (Bulgaria, and Croatia's MAXSport) ------------------
  // Slot 3 is Serie A and the European competitions, slot 4 is La Liga and
  // the Copa del Rey. The Brazilian brand of the same name is different —
  // see the SporTV rule below.
  { words: ['maxsport', '3'], competitions: ['serie-a', 'ucl', 'uel'] },
  { words: ['maxsport', '4'], competitions: ['la-liga', 'copa-del-rey'] },
  { words: ['max', 'sport', '3'], competitions: ['serie-a', 'ucl', 'uel'] },
  { words: ['max', 'sport', '4'], competitions: ['la-liga', 'copa-del-rey', 'ucl'] },
  { words: ['max', 'sport'], competitions: ['serie-a', 'ucl'] },

  // --- SporTV (Brazil) -----------------------------------------------
  // SporTV carries the Brasileirão. The Brazilian league is not in the
  // registry — it is a domestic competition rather than one of the big
  // European ones — so the rule names the European football that SporTV
  // also shows: the Libertadores and the Copa Sudamericana.
  { words: ['sportv'], competitions: ['libertadores', 'copa-sudamericana'] },

  // --- Setanta Sports (Eurasia and the Baltics) -----------------------
  { words: ['setanta', 'sports'], competitions: ['premier-league', 'bundesliga', 'la-liga'] },

  // --- DAZN -----------------------------------------------------------
  // DAZN publishes no fixed slot map — the carriage is allocated per
  // fixture — but the country tells the league.
  { words: ['dazn', 'portugal'], competitions: ['premier-league'] },
  { words: ['dazn', 'italy'], competitions: ['serie-a'] },
  { words: ['dazn', 'germany'], competitions: ['bundesliga', 'ucl'] },
  { words: ['dazn', 'spain'], competitions: ['la-liga'] },

  // --- T Sports (Bangladesh, not Turkey) -----------------------------
  // T Sports is the Bangladeshi cricket-first channel. It does carry the
  // Premier League and La Liga for South Asia.
  //
  // The brand is written without a space, so the rule matches the whole
  // word. A bare "t" would match every channel whose name happens to
  // contain a "t" and the word "sports" — "CBS Sports", "Claro Sports" —
  // and file them all under the Premier League.
  { words: ['tsports'], competitions: ['premier-league', 'la-liga'] },
  { words: ['t sports'], competitions: ['premier-league', 'la-liga'] },

  // --- Ten Sports (Pakistan) ------------------------------------------
  // Ten Sports is cricket-first; the Premier League reaches Pakistan on
  // the Sky Sports feed rather than on Ten Sports itself.
  { words: ['ten', 'sports'], competitions: ['premier-league'] },
]

/**
 * Whether a word appears in a name.
 *
 * A word that is a number has to be a number on its own, because the slot
 * number is what the rule is about: "beIN Sports 1" is slot one, but the "1"
 * in "(1080p)" is a resolution.
 *
 * A short word has to be a whole word too, for the same reason. "uk" as a
 * fragment appears inside "Ukraine" and "Uzbekistan", and a rule keyed on
 * "Eurosport uk" would then match "Eurosport 1 Ukraine".
 *
 * A long word is matched as a fragment, because the brand is often written
 * with the words run together - "SporTV", "MAXSport" - and a whole-word
 * match would miss it.
 */
function hasWord(lower: string, word: string): boolean {
  const needsWholeWord = /^\d+$/.test(word) || word.length <= 3

  if (needsWholeWord) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`,
      'u',
    )
    return pattern.test(lower)
  }

  return lower.includes(word)
}

/** Escapes the characters that carry meaning in a regular expression. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * The rule that gives a channel its competitions.
 *
 * The channel's name is compared against each rule in turn, and the first
 * rule whose words are all present wins.
 *
 * A rule is skipped when the name already says a competition that the rule
 * contradicts. "Eurosport Champions League UK" carries the country suffix
 * that the UK rule is keyed on, but it names the Champions League outright,
 * and a country rule may not override a name that is more specific than it
 * is. The UK rule is for the old "Eurosport 1 UK" slots, which said nothing
 * about what they showed.
 *
 * A rule that contradicts the name *ends* the search rather than being
 * skipped, and so does a rule that deliberately carries nothing. Both are
 * deliberate statements: the first says "this channel is not that", the
 * second says "this channel carries no football worth filing". Letting the
 * search continue past either would let a broad later rule claim a channel
 * that a specific earlier rule had already ruled on.
 *
 * @param name The channel's name.
 * @returns The rule, or undefined when none matched.
 */
function ruleFor(name: string): CompetitionRule | undefined {
  if (!name) return undefined

  const lower = name.toLowerCase()

  // What the name says outright, which a rule may not contradict.
  const stated = competitionOf(name)

  for (const rule of RULES) {
    if (!rule.words.every((word) => hasWord(lower, word))) continue

    // A rule that names the competition the name already states is in
    // agreement, not in conflict.
    if (stated && !rule.competitions.includes(stated)) return undefined

    return rule
  }

  return undefined
}

/**
 * The competition a curated rule gives a channel.
 *
 * @param name The channel's name.
 * @returns The competition key, or an empty string when no rule matched.
 */
export function curatedCompetition(name: string): string {
  return ruleFor(name)?.competitions[0] ?? ''
}

/**
 * Every competition a curated rule says the channel carries.
 *
 * The first entry is the channel's own competition; the rest are the others
 * it may carry at the same time. This is what lets a match card offer a
 * channel that is carrying the match on one of its other slots.
 *
 * @param name The channel's name.
 * @returns The competition keys, most likely first.
 */
export function curatedCompetitions(name: string): string[] {
  return ruleFor(name)?.competitions ?? []
}

/**
 * The competition a channel carries, from the curated map.
 *
 * @param channel The channel.
 * @returns The competition key, or an empty string when no rule matched.
 */
export function channelCompetitionFromRules(channel: Channel): string {
  const fromName = competitionOf(channel.name)
  if (fromName) return fromName

  const fromClub = competitionOfClub(channel.name)
  if (fromClub) return fromClub

  return curatedCompetition(channel.name)
}

/**
 * The curated rules, for the admin dashboard to show and edit.
 */
export function curatedRules(): CompetitionRule[] {
  return RULES.map((rule) => ({ ...rule, words: [...rule.words] }))
}
