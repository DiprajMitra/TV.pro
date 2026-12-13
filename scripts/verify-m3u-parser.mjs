/**
 * Verifies the pure M3U parser.
 *
 * The parser is what decides how many channels a viewer gets out of a
 * playlist, and the playlists in the wild are untidy: the `#EXTINF` line may
 * carry no `tvg-id` and no `tvg-logo`, the name may be in a script that has
 * no Latin characters at all, and blank lines may sit between entries.
 *
 * Keeping the parser free of DOM, React and browser globals means it can be
 * checked in plain Node.
 *
 * Run with: npm run verify:m3u
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const outFile = join(mkdtempSync(join(tmpdir(), 'm3u-')), 'm3uParser.mjs')

execFileSync(
  'npx',
  ['esbuild', 'src/utils/m3uParser.ts', '--bundle', '--format=esm', `--outfile=${outFile}`],
  { stdio: 'inherit' },
)

const { parseM3U, looksLikePlaylist, parseAttributes, extractGroups } = await import(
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

// ---------------------------------------------------------------------
console.log('Recognising a playlist')
// ---------------------------------------------------------------------

check('a playlist with the header is recognised', looksLikePlaylist('#EXTM3U\n'))
check('a playlist with only entries is recognised', looksLikePlaylist('#EXTINF:-1,Channel\n'))
check('a header after blank lines is recognised', looksLikePlaylist('\n\n#EXTM3U\n'))
check('a header behind a byte-order mark is recognised', looksLikePlaylist('﻿#EXTM3U\n'))
check('a playlist served as .txt is recognised', looksLikePlaylist('#EXTM3U\n#EXTINF:-1,A\n'))

check('an HTML page is not a playlist', !looksLikePlaylist('<!doctype html><html></html>'))
check('an empty body is not a playlist', !looksLikePlaylist(''))
check('a body with only #EXTVLCOPT is not a playlist', !looksLikePlaylist('#EXTVLCOPT:http-agent\n'))
check('a plain list of URLs is not a playlist', !looksLikePlaylist('http://example.com/a.m3u8\n'))

// ---------------------------------------------------------------------
console.log('\nA bare #EXTINF')
// ---------------------------------------------------------------------

// The line the user called out: no tvg-id, no tvg-logo, only a group.
const bare = parseM3U(
  '#EXTM3U\n#EXTINF:-1 group-title="Sports",Channel Name\nhttp://example.com/one.m3u8\n',
)

checkEqual('one channel is parsed', bare.channels.length, 1)
checkEqual('the name is read', bare.channels[0]?.name, 'Channel Name')
checkEqual('the group is read', bare.channels[0]?.group, 'Sports')
checkEqual('there is no tvg-id', bare.channels[0]?.tvgId, '')
checkEqual('there is no logo', bare.channels[0]?.logo, '')
checkEqual('the stream URL is read', bare.channels[0]?.url, 'http://example.com/one.m3u8')
checkEqual('nothing is warned about', bare.warnings, [])

// ---------------------------------------------------------------------
console.log('\nNon-Latin channel names')
// ---------------------------------------------------------------------

const utf8 = parseM3U(
  [
    '#EXTM3U',
    '#EXTINF:-1 group-title="Sports",体育频道',
    'http://example.com/sports.m3u8',
    '',
    '#EXTINF:-1,বাংলা চ্যানেল',
    'http://example.com/bangla.m3u8',
    '',
  ].join('\n'),
)

checkEqual('both channels are parsed', utf8.channels.length, 2)
checkEqual('the Chinese name survives', utf8.channels[0]?.name, '体育频道')
checkEqual('the Bangla name survives', utf8.channels[1]?.name, 'বাংলা চ্যানেল')

// A name with no Latin characters cannot be slugged, so the id used to be
// the raw stream URL — unreadable and unstable.
check(
  'a Chinese channel does not get its stream URL as an id',
  utf8.channels[0]?.id !== 'http://example.com/sports.m3u8',
  String(utf8.channels[0]?.id),
)
check(
  'a Bangla channel does not get its stream URL as an id',
  utf8.channels[1]?.id !== 'http://example.com/bangla.m3u8',
  String(utf8.channels[1]?.id),
)
check(
  'the ids are distinct',
  utf8.channels[0]?.id !== utf8.channels[1]?.id,
  `${utf8.channels[0]?.id} / ${utf8.channels[1]?.id}`,
)
check(
  'the ids are stable across parses',
  parseM3U('#EXTINF:-1,体育频道\nhttp://example.com/sports.m3u8\n').channels[0]?.id ===
    utf8.channels[0]?.id,
)

// A Latin name still gets a readable slug.
const latin = parseM3U('#EXTINF:-1,Sports Channel\nhttp://example.com/a.m3u8\n')
checkEqual('a Latin name is slugged', latin.channels[0]?.id, 'sports-channel')

// A tvg-id still wins over everything.
const withTvg = parseM3U('#EXTINF:-1 tvg-id="abc",体育频道\nhttp://example.com/a.m3u8\n')
checkEqual('a tvg-id is preferred', withTvg.channels[0]?.id, 'abc')

// ---------------------------------------------------------------------
console.log('\nBlank lines and stray entries')
// ---------------------------------------------------------------------

const spaced = parseM3U(
  [
    '#EXTM3U',
    '',
    '#EXTINF:-1,First',
    '',
    'http://example.com/one.m3u8',
    '',
    '',
    '#EXTINF:-1,Second',
    'http://example.com/two.m3u8',
    '',
  ].join('\n'),
)

checkEqual('blank lines are ignored', spaced.channels.length, 2)
checkEqual('the first channel is read', spaced.channels[0]?.name, 'First')
checkEqual('the second channel is read', spaced.channels[1]?.name, 'Second')
checkEqual('nothing is warned about', spaced.warnings, [])

// A URL with no #EXTINF behind it is skipped, not mistaken for a channel.
const orphan = parseM3U('#EXTM3U\nhttp://example.com/orphan.m3u8\n')
checkEqual('an orphan URL is not a channel', orphan.channels.length, 0)
checkEqual('the orphan is warned about', orphan.warnings.length, 1)

// A trailing #EXTINF with no URL is warned about, not a crash.
const dangling = parseM3U('#EXTM3U\n#EXTINF:-1,Nothing\n')
checkEqual('a dangling entry is not a channel', dangling.channels.length, 0)
checkEqual('the dangling entry is warned about', dangling.warnings.length, 1)

// ---------------------------------------------------------------------
console.log('\nAttributes')
// ---------------------------------------------------------------------

const attributes = parseAttributes('tvg-id="one" tvg-logo=\'two.png\' group-title="Three"')
checkEqual('a double-quoted value is read', attributes['tvg-id'], 'one')
checkEqual('a single-quoted value is read', attributes['tvg-logo'], 'two.png')
checkEqual('the keys are lower-cased', attributes['group-title'], 'Three')

// A name that contains a comma must not be truncated.
const comma = parseM3U('#EXTINF:-1 tvg-id="x",Channel, With Comma\nhttp://example.com/a.m3u8\n')
checkEqual('a comma in the name is kept', comma.channels[0]?.name, 'Channel, With Comma')

// A comma inside a quoted attribute value must not end the attribute section.
const quotedComma = parseM3U(
  '#EXTINF:-1 tvg-logo="http://example.com/a,b.png",Channel Name\nhttp://example.com/a.m3u8\n',
)
checkEqual('a quoted comma is kept in the attribute', quotedComma.channels[0]?.logo, 'http://example.com/a,b.png')
checkEqual('the name after a quoted comma is read', quotedComma.channels[0]?.name, 'Channel Name')

// ---------------------------------------------------------------------
console.log('\nGroups')
// ---------------------------------------------------------------------

const grouped = parseM3U(
  [
    '#EXTM3U',
    '#EXTINF:-1 group-title="Sports",One',
    'http://example.com/one.m3u8',
    '#EXTINF:-1 group-title="News",Two',
    'http://example.com/two.m3u8',
    '#EXTINF:-1 group-title="Sports",Three',
    'http://example.com/three.m3u8',
  ].join('\n'),
)

checkEqual('the distinct groups are listed in order', extractGroups(grouped.channels), ['Sports', 'News'])

console.log(`\n${passed} passed, ${failed} failed.`)
if (failed > 0) process.exit(1)
