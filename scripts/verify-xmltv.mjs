/**
 * Verifies the pure XMLTV parser.
 *
 * The parser is the part of the electronic programme guide that decides which
 * programme belongs to which channel and what is on now — getting it wrong
 * shows the viewer the wrong programme title. Keeping it free of DOM, React
 * and browser globals means it can be checked in plain Node.
 *
 * Run with: npm run verify:xmltv
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const outFile = join(mkdtempSync(join(tmpdir(), 'xmltv-')), 'xmltvParser.mjs')

execFileSync(
  'npx',
  ['esbuild', 'src/utils/xmltvParser.ts', '--bundle', '--format=esm', `--outfile=${outFile}`],
  { stdio: 'inherit' },
)

const {
  parseXmltv,
  decodeXmlEntities,
  parseXmltvTime,
  normalizeEpgId,
  indexProgrammes,
  selectNowNext,
  formatEpgTimestamp,
  formatEpgTimestampLong,
} = await import(pathToFileURL(outFile).href)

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
console.log('Entity decoding')
// ---------------------------------------------------------------------

checkEqual('a named entity is decoded', decodeXmlEntities('Tom &amp; Jerry'), 'Tom & Jerry')
checkEqual('angle brackets are decoded', decodeXmlEntities('&lt;b&gt;bold&lt;/b&gt;'), '<b>bold</b>')
checkEqual('a numeric reference is decoded', decodeXmlEntities('caf&#233;'), 'café')
checkEqual('a hex reference is decoded', decodeXmlEntities('&#x41;BC'), 'ABC')
checkEqual('an unknown entity is left as written', decodeXmlEntities('&unknown;'), '&unknown;')
checkEqual('plain text is untouched', decodeXmlEntities('plain'), 'plain')
checkEqual('an unterminated entity is left alone', decodeXmlEntities('Q&amp;'), 'Q&')
checkEqual('text with no ampersand short-circuits', decodeXmlEntities('a & b'), 'a & b')

// ---------------------------------------------------------------------
console.log('\nTimestamps')
// ---------------------------------------------------------------------

const HOUR = 3600_000

checkEqual(
  'a UTC timestamp is read as UTC',
  parseXmltvTime('20261213120000 +0000'),
  Date.UTC(2026, 11, 13, 12, 0, 0),
)
checkEqual(
  'a positive offset is subtracted',
  parseXmltvTime('20261213120000 +0100'),
  Date.UTC(2026, 11, 13, 11, 0, 0),
)
checkEqual(
  'a negative offset is added',
  parseXmltvTime('20261213120000 -0500'),
  Date.UTC(2026, 11, 13, 17, 0, 0),
)
checkEqual(
  'a missing offset is treated as UTC',
  parseXmltvTime('20261213120000'),
  Date.UTC(2026, 11, 13, 12, 0, 0),
)
checkEqual(
  'missing seconds are zero',
  parseXmltvTime('202612131200 +0000'),
  Date.UTC(2026, 11, 13, 12, 0, 0),
)
checkEqual(
  'a date on its own starts at midnight',
  parseXmltvTime('20261213 +0000'),
  Date.UTC(2026, 11, 13),
)
checkEqual('garbage is rejected', parseXmltvTime('not a time'), null)
checkEqual('a month of 13 is rejected', parseXmltvTime('20261313120000 +0000'), null)
checkEqual('an hour of 25 is rejected', parseXmltvTime('20261213250000 +0000'), null)
checkEqual('a minute of 60 is rejected', parseXmltvTime('20261213126000 +0000'), null)
checkEqual('an empty value is rejected', parseXmltvTime(''), null)

// ---------------------------------------------------------------------
console.log('\nId normalisation')
// ---------------------------------------------------------------------

checkEqual('surrounding space is trimmed', normalizeEpgId('  BBC  One '), 'bbc one')
checkEqual('an internal run collapses to one space', normalizeEpgId('BBC   One'), 'bbc one')
checkEqual('the case is folded', normalizeEpgId('SPORT.1'), 'sport.1')
checkEqual('BBC1 and BBC 1 stay different', normalizeEpgId('BBC1'), 'bbc1')

// ---------------------------------------------------------------------
console.log('\nTime formatting')
// ---------------------------------------------------------------------

checkEqual(
  "a time is shown in the guide's own offset",
  formatEpgTimestamp('20261213120000 +0100'),
  '12:00',
)
checkEqual(
  'a time without an offset is shown as written',
  formatEpgTimestamp('20261213134500'),
  '13:45',
)
checkEqual(
  'the long form carries the date',
  formatEpgTimestampLong('20261213120000 +0000'),
  '13 Dec 2026, 12:00',
)
checkEqual('an unreadable timestamp formats as empty', formatEpgTimestamp('nope'), '')

// ---------------------------------------------------------------------
console.log('\nThe scanner')
// ---------------------------------------------------------------------

const FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE tv SYSTEM "xmltv.dtd">
<tv generator-info-name="test">
  <!-- a comment that should be ignored -->
  <channel id="sport.1">
    <display-name>Sport One</display-name>
    <icon src="http://example.com/logo.png"/>
  </channel>
  <channel id="news.1">
    <display-name>News &amp; Talk</display-name>
  </channel>
  <programme start="20261213120000 +0000" stop="20261213130000 +0000" channel="sport.1">
    <title>Match &amp; Highlights</title>
    <sub-title>Round 12</sub-title>
    <desc>The big match &lt;live&gt;</desc>
    <category>Sports</category>
  </programme>
  <programme start="20261213130000 +0000" stop="20261213150000 +0000" channel="sport.1">
    <title>Analysis</title>
  </programme>
  <programme start="20261213120000 +0000" stop="20261213130000 +0000" channel="news.1" />
  <programme start="20261213120000 +0000" stop="20261213130000 +0000">
    <title>No channel attribute</title>
  </programme>
</tv>
`

const parsed = parseXmltv(FIXTURE)

checkEqual('the programmes are parsed', parsed.programmes.length, 3)
checkEqual('the skipped programme is counted', parsed.totalEntries, 4)
checkEqual('one warning is recorded', parsed.warnings.length, 1)
checkEqual('the channels are parsed', parsed.channels.size, 2)

checkEqual(
  'a channel keeps its display name',
  parsed.channels.get('sport.1')?.name,
  'Sport One',
)
checkEqual(
  'a channel name is entity-decoded',
  parsed.channels.get('news.1')?.name,
  'News & Talk',
)

const first = parsed.programmes[0]
checkEqual('the title is entity-decoded', first?.title, 'Match & Highlights')
checkEqual('the subtitle is read', first?.subtitle, 'Round 12')
checkEqual('the description is entity-decoded', first?.description, 'The big match <live>')
checkEqual('the category is read', first?.category, 'Sports')
checkEqual('the channel id is read', first?.channelId, 'sport.1')
checkEqual(
  'the start is parsed',
  first?.start,
  Date.UTC(2026, 11, 13, 12, 0, 0),
)
checkEqual(
  'the raw start is kept for display',
  first?.startRaw,
  '20261213120000 +0000',
)

const selfClosing = parsed.programmes.find((programme) => programme.channelId === 'news.1')
check('a self-closing programme is parsed', selfClosing !== undefined)
checkEqual('a self-closing programme has no title', selfClosing?.title, '')
checkEqual(
  'a self-closing programme keeps its times',
  selfClosing?.stop,
  Date.UTC(2026, 11, 13, 13, 0, 0),
)

// --- CDATA ----------------------------------------------------------

const cdata = parseXmltv(
  `<tv><programme start="20261213120000 +0000" stop="20261213130000 +0000" channel="c1"><title><![CDATA[Raw & unparsed]]></title></programme></tv>`,
)
checkEqual(
  'CDATA content is taken literally',
  cdata.programmes[0]?.title,
  'Raw & unparsed',
)

// --- Malformed input ------------------------------------------------

checkEqual('an empty document parses to nothing', parseXmltv('').programmes.length, 0)
checkEqual('plain text parses to nothing', parseXmltv('not xml at all').programmes.length, 0)

const badTimes = parseXmltv(
  '<tv><programme start="x" stop="y" channel="c"><title>Bad</title></programme></tv>',
)
checkEqual('a programme with bad times is skipped', badTimes.programmes.length, 0)
check('a programme with bad times is warned about', badTimes.warnings.length > 0)

const backwards = parseXmltv(
  '<tv><programme start="20261213130000 +0000" stop="20261213120000 +0000" channel="c"/></tv>',
)
checkEqual('a programme that ends before it starts is skipped', backwards.programmes.length, 0)

let threw = false
try {
  parseXmltv('<tv><channel id="x"><display-name>Unclosed</tv>')
} catch {
  threw = true
}
check('an unclosed tag does not throw', !threw)

threw = false
try {
  parseXmltv('</foo><tv></tv>')
} catch {
  threw = true
}
check('a stray closing tag does not throw', !threw)

// ---------------------------------------------------------------------
console.log('\nNow and next')
// ---------------------------------------------------------------------

const T0 = Date.UTC(2026, 11, 13, 12, 0, 0)

const programmes = [
  { channelId: 'c1', title: 'Past', subtitle: '', description: '', category: '', start: T0, stop: T0 + HOUR, startRaw: '', stopRaw: '' },
  { channelId: 'c1', title: 'Now', subtitle: '', description: '', category: '', start: T0 + HOUR, stop: T0 + 2 * HOUR, startRaw: '', stopRaw: '' },
  { channelId: 'c1', title: 'Next', subtitle: '', description: '', category: '', start: T0 + 2 * HOUR, stop: T0 + 3 * HOUR, startRaw: '', stopRaw: '' },
]

const atStart = selectNowNext(programmes, T0 + HOUR)
checkEqual('the programme on now is found', atStart.now?.title, 'Now')
checkEqual('the following programme is found', atStart.next?.title, 'Next')
checkEqual('a programme on now is not a gap', atStart.isGap, false)

checkEqual(
  'the stop is exclusive',
  selectNowNext(programmes, T0 + 2 * HOUR).now?.title,
  'Next',
)
checkEqual(
  'the last programme has nothing after it',
  selectNowNext(programmes, T0 + 2 * HOUR).next,
  null,
)

const gap = selectNowNext(programmes, T0 + 4 * HOUR)
checkEqual('a gap with nothing left reports no programme', gap.now ?? null, null)
checkEqual('a gap with nothing left is not flagged as upcoming', gap.isGap, false)

const upcoming = selectNowNext(
  [
    { channelId: 'c1', title: 'Later', subtitle: '', description: '', category: '', start: T0 + 5 * HOUR, stop: T0 + 6 * HOUR, startRaw: '', stopRaw: '' },
  ],
  T0,
)
checkEqual('an upcoming programme is reported', upcoming.now?.title, 'Later')
checkEqual('an upcoming programme is flagged as a gap', upcoming.isGap, true)

// ---------------------------------------------------------------------
console.log('\nIndexing')
// ---------------------------------------------------------------------

const index = indexProgrammes(programmes)
checkEqual('the programmes are indexed by channel', index.get('c1')?.length, 3)
checkEqual(
  'the index is sorted by start time',
  index.get('c1')?.[0]?.title,
  'Past',
)

// ---------------------------------------------------------------------
console.log('\nMatching')
// ---------------------------------------------------------------------

const matchIndex = indexProgrammes(parsed.programmes, parsed.channels)
check('a tvg-id finds its programmes', (matchIndex.get('sport.1')?.length ?? 0) === 2)
check(
  'a display name finds its programmes',
  (matchIndex.get('news & talk')?.length ?? 0) === 1,
)
check(
  'a display name is a key of its own',
  (matchIndex.get('sport one')?.length ?? 0) === 2,
  'the display name indexes the same programmes',
)

// A channel whose id and display name are identical must not be filed twice.
const sameName = parseXmltv(
  '<tv><channel id="sport.1"><display-name>sport.1</display-name></channel>' +
    '<programme start="20261213120000 +0000" stop="20261213130000 +0000" channel="sport.1"/></tv>',
)
const sameNameIndex = indexProgrammes(sameName.programmes, sameName.channels)
checkEqual(
  'an identical id and display name is not filed twice',
  sameNameIndex.get('sport.1')?.length,
  1,
)

console.log(`\n${passed} passed, ${failed} failed.`)
process.exit(failed === 0 ? 0 : 1)
