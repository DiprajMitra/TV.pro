/**
 * Verifies the channel search.
 *
 * The search is what a viewer reaches for when the list is too long to
 * scroll, and a plain substring match is not enough: "BT Sport 1" does not
 * contain "bt 1", so the query that a viewer actually types finds nothing.
 *
 * Keeping the matcher free of DOM, React and browser globals means it can be
 * checked in plain Node.
 *
 * Run with: npm run verify:search
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const outFile = join(mkdtempSync(join(tmpdir(), 'search-')), 'channelSearch.mjs')

execFileSync(
  'npx',
  ['esbuild', 'src/utils/channelSearch.ts', '--bundle', '--format=esm', `--outfile=${outFile}`],
  { stdio: 'inherit' },
)

const { searchChannels, tokenize, queryTokens, scoreChannel } = await import(
  pathToFileURL(outFile).href
)

let passed = 0
let failed = 0

/** Records the outcome of one assertion. */
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failed += 1
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

/** Asserts that two values are equal. */
function checkEqual(name, actual, expected) {
  check(
    name,
    JSON.stringify(actual) === JSON.stringify(expected),
    `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
  )
}

/** The names of the results, for a compact assertion. */
const names = (results) => results.map((channel) => channel.name)

// ---------------------------------------------------------------------
console.log('Tokenizing')
// ---------------------------------------------------------------------

checkEqual('a name splits into words', tokenize('Sky Sports Main Event'), [
  'sky',
  'sports',
  'main',
  'event',
])

checkEqual('punctuation separates words', tokenize('BBC One (1080p) - HD'), [
  'bbc',
  'one',
  '1080p',
  'hd',
])

checkEqual('an empty string has no tokens', tokenize(''), [])

// ---------------------------------------------------------------------
console.log('Noise words')
// ---------------------------------------------------------------------

checkEqual('"hd" is dropped from a query', queryTokens('hd sports'), ['sports'])
checkEqual('"live" is dropped from a query', queryTokens('live sport 1'), ['sport', '1'])
checkEqual('"1080p" is dropped from a query', queryTokens('1080p sport'), ['sport'])
checkEqual('a query of only noise keeps its tokens', queryTokens('hd'), ['hd'])
checkEqual('an empty query has no tokens', queryTokens('   '), [])

// ---------------------------------------------------------------------
console.log('Matching')
// ---------------------------------------------------------------------

const playlist = [
  { name: 'BT Sport 1', group: 'Sports' },
  { name: 'BT Sport 2', group: 'Sports' },
  { name: 'BT Sport 1 HD Extra', group: 'Sports' },
  { name: 'Sky Sports Main Event', group: 'Sports' },
  { name: 'Sky Sports F1', group: 'Sports' },
  { name: 'BBC One', group: 'Entertainment' },
  { name: 'BBC Two', group: 'Entertainment' },
  { name: 'CNN International', group: 'News' },
]

check(
  'a token query finds the channel',
  names(searchChannels(playlist, 'bt 1')).includes('BT Sport 1'),
  names(searchChannels(playlist, 'bt 1')).join(', '),
)

check(
  'the tokens may be given in any order',
  names(searchChannels(playlist, '1 bt')).includes('BT Sport 1'),
  names(searchChannels(playlist, '1 bt')).join(', '),
)

check(
  'the best match comes first',
  searchChannels(playlist, 'bt 1')[0]?.name === 'BT Sport 1',
  names(searchChannels(playlist, 'bt 1')).join(', '),
)

check(
  'a partial word still matches',
  names(searchChannels(playlist, 'spor')).includes('Sky Sports Main Event'),
  names(searchChannels(playlist, 'spor')).join(', '),
)

check(
  'a group is searched too',
  names(searchChannels(playlist, 'news')).includes('CNN International'),
  names(searchChannels(playlist, 'news')).join(', '),
)

check(
  'a token that appears nowhere finds nothing',
  searchChannels(playlist, 'zzz').length === 0,
)

check(
  'a single digit does not match every channel',
  !names(searchChannels(playlist, '1')).includes('BBC One'),
  names(searchChannels(playlist, '1')).join(', '),
)

check(
  'an empty query returns everything, in order',
  JSON.stringify(names(searchChannels(playlist, ''))) === JSON.stringify(names(playlist)),
)

check(
  'a query of only noise still filters',
  searchChannels(playlist, 'hd').length < playlist.length,
)

// ---------------------------------------------------------------------
console.log('Ordering')
// ---------------------------------------------------------------------

const ordered = searchChannels(playlist, 'sky')
check(
  'the shortest matching name wins',
  ordered[0]?.name === 'Sky Sports F1',
  names(ordered).join(', '),
)

check(
  'an exact name match beats a partial one',
  searchChannels(playlist, 'bbc one')[0]?.name === 'BBC One',
  names(searchChannels(playlist, 'bbc one')).join(', '),
)

checkEqual(
  'a name match outranks a group-only match',
  names(searchChannels(playlist, 'sport')).slice(0, 2),
  ['BT Sport 1', 'BT Sport 2'],
)

// ---------------------------------------------------------------------
console.log('Scoring')
// ---------------------------------------------------------------------

check(
  'a channel that does not match scores below zero',
  scoreChannel({ name: 'BBC One', group: 'Entertainment' }, 'zzz') < 0,
)

check(
  'an exact match scores higher than a partial one',
  scoreChannel({ name: 'BBC One', group: 'News' }, 'bbc one') >
    scoreChannel({ name: 'BBC One Extra', group: 'News' }, 'bbc one'),
)

check(
  'a name match scores higher than a group-only match',
  scoreChannel({ name: 'Sky Sports', group: 'Other' }, 'sky') >
    scoreChannel({ name: 'Channel Nine', group: 'Sky' }, 'sky'),
)

// ---------------------------------------------------------------------
console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL'))
console.log(`${passed} passed, ${failed} failed.`)

process.exit(failed === 0 ? 0 : 1)
