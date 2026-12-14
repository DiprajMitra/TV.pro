import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * Checks the channel ordering and the category pills.
 *
 * The viewer opens the app and wants the match that is on right now at the
 * top, then the big competitions, then everything else by name. These checks
 * prove that is what actually happens — including the awkward cases: a
 * channel that names three competitions at once, a channel with no league
 * tag at all, and a group string that lists four categories.
 *
 * Run with: npm run verify:channel-sort
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

let passed = 0
let failed = 0

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failed += 1
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

/** Bundles a module so it can be exercised without a browser. */
async function loadModule(entry) {
  const result = await build({
    entryPoints: [path.join(ROOT, entry)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'node20',
  })

  const code = result.outputFiles[0].text
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

const {
  sortChannels,
  categoryPills,
  categoryCounts,
  splitGroups,
  channelIsInCategory,
  CHANNEL_SORT_LABELS,
} = await loadModule('src/utils/channelSort.ts')

/** Builds a channel for the tests. */
function channel(id, name, group, attributes = {}, sources) {
  return {
    id,
    name,
    url: `https://a.example/${id}.m3u8`,
    logo: '',
    group,
    tvgId: '',
    attributes,
    ...(sources ? { sources } : {}),
  }
}

// ---------------------------------------------------------------------
console.log('The sort options')
// ---------------------------------------------------------------------

check('there are four sort options', Object.keys(CHANNEL_SORT_LABELS).length === 4)
check(
  'every sort option has a label',
  Object.values(CHANNEL_SORT_LABELS).every((label) => label.trim().length > 0),
)

// ---------------------------------------------------------------------
console.log('\nSorting by name')
// ---------------------------------------------------------------------

const named = [
  channel('1', 'Zulu Sports', 'Sports'),
  channel('2', 'Alpha Sports', 'Sports'),
  channel('3', 'Mike Sports', 'Sports'),
]

const byName = sortChannels(named, 'name').map((entry) => entry.name)
check('the channels are in alphabetical order', byName.join(',') === 'Alpha Sports,Mike Sports,Zulu Sports', byName.join(','))

// The caller's list must not be reordered underneath them.
const original = [...named]
sortChannels(named, 'name')
check(
  'the caller’s list is not reordered in place',
  named.map((entry) => entry.id).join(',') === original.map((entry) => entry.id).join(','),
)

check(
  'the comparison ignores case',
  sortChannels(
    [channel('1', 'banana', 'Sports'), channel('2', 'Apple', 'Sports')],
    'name',
  )[0].name === 'Apple',
)

// ---------------------------------------------------------------------
console.log('\nSorting by league')
// ---------------------------------------------------------------------

const leagues = [
  channel('1', 'Sky Sports Premier League', 'Sports'),
  channel('2', 'Real Madrid TV', 'Sports'),
  channel('3', 'Bayern TV', 'Sports'),
  channel('4', 'Zulu Sports', 'Sports'),
  channel('5', 'Uefa Champions League TV', 'Sports'),
]

const byLeague = sortChannels(leagues, 'league').map((entry) => entry.name)
check(
  'the Champions League comes first',
  byLeague[0] === 'Uefa Champions League TV',
  byLeague.join(','),
)
check(
  'the Premier League comes next',
  byLeague[1] === 'Sky Sports Premier League',
  byLeague.join(','),
)
check(
  'the La Liga follows',
  byLeague[2] === 'Real Madrid TV',
  byLeague.join(','),
)
check(
  'the Bundesliga follows',
  byLeague[3] === 'Bayern TV',
  byLeague.join(','),
)
check(
  'a channel with no league comes last',
  byLeague[4] === 'Zulu Sports',
  byLeague.join(','),
)

// The league is read from the tag when there is one.
const tagged = sortChannels(
  [
    channel('1', 'Plain', 'Sports'),
    channel('2', 'Tagged', 'Sports', { 'sports-league': 'Premier League' }),
  ],
  'league',
)
check('the league tag wins over the group', tagged[0].name === 'Tagged', tagged.map((e) => e.name).join(','))

// A group that names the competition in the middle of a phrase is matched.
const embedded = sortChannels(
  [
    channel('1', 'Plain', 'Sports'),
    channel('2', 'Embedded', 'UK | Premier League | Sports'),
  ],
  'league',
)
check('a competition named inside a phrase is matched', embedded[0].name === 'Embedded', embedded.map((e) => e.name).join(','))

// The competition named in the channel's own name is matched.
const namedLeague = sortChannels(
  [
    channel('1', 'Plain', 'Sports'),
    channel('2', 'Sky Sports Premier League', 'Sports'),
  ],
  'league',
)
check('a competition named in the channel name is matched', namedLeague[0].name === 'Sky Sports Premier League', namedLeague.map((e) => e.name).join(','))

// A club name stands for its competition.
const byClub = sortChannels(
  [
    channel('1', 'Plain', 'Sports'),
    channel('2', 'Bayern TV', 'Sports'),
    channel('3', 'Real Madrid TV', 'Sports'),
    channel('4', 'Juventus TV', 'Sports'),
  ],
  'league',
)
check('a club name stands for its competition', byClub[0].name === 'Real Madrid TV', byClub.map((e) => e.name).join(','))
check('the club’s competition is respected', byClub.map((e) => e.name).join(',') === 'Real Madrid TV,Juventus TV,Bayern TV,Plain', byClub.map((e) => e.name).join(','))

// The club is matched on word boundaries, so a name that merely contains the
// letters is not filed under the competition.
const notAClub = sortChannels(
  [channel('1', 'Bayernsberg Sport', 'Sports'), channel('2', 'Real Madrid TV', 'Sports')],
  'league',
)
check('a club name is matched on word boundaries', notAClub[0].name === 'Real Madrid TV', notAClub.map((e) => e.name).join(','))

// ---------------------------------------------------------------------
console.log('\nSorting by featured')
// ---------------------------------------------------------------------

const featured = sortChannels(
  [
    channel('1', 'Plain One', 'Sports'),
    channel('2', 'Curated', 'Featured / Live Matches', { 'admin-featured': 'true' }),
    channel('3', 'Plain Two', 'Sports'),
  ],
  'featured',
)
check('the curated streams come first', featured[0].name === 'Curated', featured.map((e) => e.name).join(','))

// A channel carrying a match id is a live match stream, so it leads too.
const withMatchId = sortChannels(
  [
    channel('1', 'Plain', 'Sports'),
    channel('2', 'Match Stream', 'Sports', { 'sports-match-id': '4001' }),
  ],
  'featured',
)
check('a channel carrying a match id leads', withMatchId[0].name === 'Match Stream', withMatchId.map((e) => e.name).join(','))

// ---------------------------------------------------------------------
console.log('\nSorting by server count')
// ---------------------------------------------------------------------

const withServers = sortChannels(
  [
    channel('1', 'One Server', 'Sports'),
    channel('2', 'Three Servers', 'Sports', {}, [
      { url: 'https://a.example/1.m3u8', label: 'Server 1', order: 0 },
      { url: 'https://a.example/2.m3u8', label: 'Server 2', order: 1 },
      { url: 'https://a.example/3.m3u8', label: 'Server 3', order: 2 },
    ]),
  ],
  'servers',
)
check('the channel with the most servers comes first', withServers[0].name === 'Three Servers', withServers.map((e) => e.name).join(','))

// A channel with no server list still counts as one server.
const single = sortChannels(
  [
    channel('1', 'No List', 'Sports'),
    channel('2', 'Two List', 'Sports', {}, [
      { url: 'https://a.example/x.m3u8', label: 'Server 1', order: 0 },
      { url: 'https://a.example/y.m3u8', label: 'Server 2', order: 1 },
    ]),
  ],
  'servers',
)
check('a channel with no server list counts as one', single[0].name === 'Two List', single.map((e) => e.name).join(','))

// ---------------------------------------------------------------------
console.log('\nThe category pills')
// ---------------------------------------------------------------------

const groups = [
  channel('1', 'One', 'Sports'),
  channel('2', 'Two', 'News;Sports'),
  channel('3', 'Three', 'News'),
  channel('4', 'Four', 'Culture;Entertainment;Sports;Travel'),
  channel('5', 'Five', 'Featured / Live Matches'),
]

const pills = categoryPills(groups)
check('the sports category is offered', pills.includes('Sports'), pills.join(', '))
check('the news category is offered', pills.includes('News'), pills.join(', '))
check('the culture category is offered', pills.includes('Culture'), pills.join(', '))
check('the travel category is offered', pills.includes('Travel'), pills.join(', '))
check(
  'a compound group is not offered as one pill',
  !pills.some((pill) => pill.includes(';')),
  pills.join(', '),
)
check(
  'the featured group is offered whole',
  pills.includes('Featured / Live Matches'),
  pills.join(', '),
)
check('the featured group is pinned to the top', pills[0] === 'Featured / Live Matches', pills.join(', '))

const counts = categoryCounts(groups)
check('the sports count includes the compound channels', counts.get('Sports') === 3, String(counts.get('Sports')))
check('the news count is right', counts.get('News') === 2, String(counts.get('News')))

// ---------------------------------------------------------------------
console.log('\nMatching a channel to a category')
// ---------------------------------------------------------------------

check('a channel in the category matches', channelIsInCategory(groups[0], 'Sports'))
check('a channel in two categories matches both', channelIsInCategory(groups[1], 'News'))
check('a channel not in the category does not match', !channelIsInCategory(groups[0], 'News'))
check('an empty category matches everything', channelIsInCategory(groups[0], ''))

// ---------------------------------------------------------------------
console.log('\nSplitting a group')
// ---------------------------------------------------------------------

check('a plain group is one part', splitGroups('Sports').join(',') === 'Sports')
check('a semicolon group is split', splitGroups('News;Sports').join(',') === 'News,Sports')
check('a comma group is split', splitGroups('News,Sports').join(',') === 'News,Sports')
check('the parts are trimmed', splitGroups('News ; Sports').join(',') === 'News,Sports')
check('empty parts are dropped', splitGroups('News;;Sports').join(',') === 'News,Sports')
check('an empty group has no parts', splitGroups('').length === 0)
check('a whitespace group has no parts', splitGroups('   ').length === 0)

// ---------------------------------------------------------------------
console.log('\nAn empty list')
// ---------------------------------------------------------------------

check('an empty list sorts to an empty list', sortChannels([], 'featured').length === 0)
check('an empty list has no pills', categoryPills([]).length === 0)

console.log(`\n${passed} passed, ${failed} failed.`)
if (failed > 0) process.exit(1)
