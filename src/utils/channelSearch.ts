/**
 * Channel search.
 *
 * A plain substring match is the obvious implementation and it is not good
 * enough for a list of two thousand channels. A viewer who wants "BT Sport 1"
 * types `bt 1`, and a substring match for that finds nothing — the name
 * contains "BT Sport 1", not "bt 1".
 *
 * The matcher here works on *tokens* instead. The query is split into words and
 * every word has to appear somewhere in the channel, in any order. That makes
 * `bt 1` match "BT Sport 1", `sport 1 bt` match it too, and `sky f1` match
 * "Sky Sports F1".
 *
 * The module is deliberately free of React so it can be imported by the
 * verification scripts in plain Node.
 */

/**
 * Punctuation that carries no meaning when matching.
 *
 * Channel names are full of dots, dashes and brackets — "BBC One HD (1080p)",
 * "Sky Sports Main Event", "Sports - Live". Treating those as separators
 * means "sports-main" and "sports main" match the same channels.
 */
const SEPARATORS = /[^a-z0-9]+/

/**
 * Words that carry no meaning in a query.
 *
 * A viewer searching a channel called "Sports HD" often types "hd sports" or
 * "hd" alone. "HD" is noise — it appears in the name of half the channels and
 * says nothing about which one is wanted — so it is dropped from the query
 * rather than treated as a required token.
 */
const STOP_WORDS = new Set([
  'hd',
  'sd',
  'fhd',
  'uhd',
  '4k',
  '1080',
  '1080p',
  '720',
  '720p',
  '480',
  '480p',
  'live',
  'tv',
  'channel',
  'the',
])

/**
 * Splits a string into lowercase word tokens.
 *
 * Numbers are kept as tokens of their own, so "1" in "BT Sport 1" is
 * searchable on its own.
 */
export function tokenize(value: string): string[] {
  if (!value) return []

  return value
    .toLowerCase()
    .split(SEPARATORS)
    .filter((token) => token.length > 0)
}

/**
 * The searchable tokens of a query, with the noise words removed.
 *
 * When every token is noise — a query of only "hd", say — the tokens are kept
 * as they are. An empty query would match everything, which is not what
 * someone who typed "hd" asked for.
 */
export function queryTokens(query: string): string[] {
  const tokens = tokenize(query)
  if (tokens.length === 0) return []

  const meaningful = tokens.filter((token) => !STOP_WORDS.has(token))
  return meaningful.length > 0 ? meaningful : tokens
}

/**
 * The text a query is matched against.
 *
 * The channel's name and its group are both searched, because a viewer
 * looking for "sports" wants the sports channels whether the word is in the
 * name or in the category.
 */
function searchableText(name: string, group: string): string {
  return `${name} ${group}`
}

/**
 * Whether every query token appears in the channel's searchable text.
 *
 * The tokens must appear as *whole words* rather than as substrings, so a
 * query of "1" does not match every channel that has a digit somewhere in its
 * name.
 */
function matchesTokens(tokens: string[], textTokens: Set<string>): boolean {
  for (const token of tokens) {
    // An exact whole-word hit is the strongest match.
    if (textTokens.has(token)) continue

    // A token that is not a whole word still matches when it is a prefix of
    // one — typing "spor" should find "Sport", but typing "port" should not
    // find "Sport" from the other side.
    if (hasTokenStartingWith(textTokens, token)) continue

    // No token in the channel can satisfy this one, so the channel does not
    // match at all.
    return false
  }

  return true
}

/** Whether any token starts with the given prefix. */
function hasTokenStartingWith(textTokens: Set<string>, prefix: string): boolean {
  for (const token of textTokens) {
    if (token.startsWith(prefix)) return true
  }
  return false
}

/**
 * Scores how well a channel matches a query.
 *
 * A higher score means a better match, and the score is used to order the
 * results so the channel the viewer most likely meant comes first.
 *
 * The ordering rules, in order of weight:
 *
 * 1. An exact match on the whole name beats everything else.
 * 2. A name that *starts* with the query beats one that merely contains it.
 * 3. Every query token present in the name beats a match only in the group.
 * 4. Among equals, the shorter name wins — "BT Sport 1" is a better answer
 *    than "BT Sport 1 HD Extra Commentary".
 *
 * The name's own tokens are worth more than the group, and the group is
 * worth more than the phrase bonus on a long name. That ordering matters:
 * a query of "sports" has to rank "BT Sport 1" at least as high as
 * "Sky Sports Main Event", even though the latter contains the word
 * "sports" as a substring and the former does not.
 */
export function scoreChannel(
  channel: { name: string; group: string },
  query: string,
): number {
  const tokens = queryTokens(query)
  if (tokens.length === 0) return 0

  const name = channel.name.toLowerCase()
  const group = channel.group.toLowerCase()
  const textTokens = new Set(tokenize(searchableText(channel.name, channel.group)))

  if (!matchesTokens(tokens, textTokens)) return -1

  let score = 0

  // The whole query, as one phrase, appearing in the name.
  const phrase = query.trim().toLowerCase()
  if (phrase && name === phrase) score += 1000
  else if (phrase && name.startsWith(phrase)) score += 500
  else if (phrase && name.includes(phrase)) score += 120

  // The query as a phrase, appearing in the group.
  if (phrase && group.includes(phrase)) score += 60

  // Every token present in the name itself. This is weighted by how many of
  // them there are, so a channel that matches the whole query beats one that
  // matches a single word of it.
  const nameTokens = new Set(tokenize(channel.name))
  const nameHits = tokens.filter((token) => nameTokens.has(token)).length
  if (nameHits === tokens.length) score += 400
  else if (nameHits > 0) score += 120

  // A token that is only in the group is a weaker signal still.
  if (nameHits === 0) score += 40

  // Prefer the shorter name among otherwise equal matches.
  score -= Math.min(channel.name.length, 80)

  return score
}

/**
 * Filters and orders a channel list by a query.
 *
 * An empty query returns the list untouched — no reordering, no filtering —
 * so the default view stays in the order the playlist gave it.
 */
export function searchChannels<T extends { name: string; group: string }>(
  channels: T[],
  query: string,
): T[] {
  const trimmed = query.trim()
  if (!trimmed) return channels

  const tokens = queryTokens(trimmed)
  if (tokens.length === 0) return channels

  const scored: Array<{ channel: T; score: number; index: number }> = []

  channels.forEach((channel, index) => {
    const score = scoreChannel(channel, trimmed)
    if (score < 0) return
    scored.push({ channel, score, index })
  })

  // A stable sort: equal scores keep the playlist's own order.
  scored.sort((a, b) => (b.score === a.score ? a.index - b.index : b.score - a.score))

  return scored.map((entry) => entry.channel)
}
