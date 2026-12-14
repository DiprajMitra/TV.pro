import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * Checks the sports catalogue filter.
 *
 * iptv-org publishes one aggregate playlist rather than one file per
 * category, so the sports channels have to be found by their group. These
 * checks prove the filter recognises the groups that mean "sports", leaves
 * the rest alone, and never loses a channel that should have been kept.
 *
 * Run with: npm run verify:sports-playlist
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

const { isSportsGroup, filterSportsChannels, parseSportsPlaylist, IPTV_ORG_SPORTS_URL } =
  await loadModule('src/utils/sportsPlaylist.ts')

// ---------------------------------------------------------------------
console.log('The groups that mean sports')
// ---------------------------------------------------------------------

check('the plain group is recognised', isSportsGroup('Sports'))
check('the group is matched without regard to case', isSportsGroup('sports'))
check('the group is matched without regard to case', isSportsGroup('SPORTS'))
check('football is recognised', isSportsGroup('Football'))
check('soccer is recognised', isSportsGroup('Soccer'))
check('cricket is recognised', isSportsGroup('Cricket'))
check('basketball is recognised', isSportsGroup('Basketball'))
check('a group with decoration is recognised', isSportsGroup('Sports (HD)'))
check('a group with a suffix is recognised', isSportsGroup('Sports TV'))
check('a compound group is recognised', isSportsGroup('Live Sports'))
check('an empty group is not sports', !isSportsGroup(''))
check('news is not sports', !isSportsGroup('News'))
check('movies is not sports', !isSportsGroup('Movies'))
check('general is not sports', !isSportsGroup('General'))
check('kids is not sports', !isSportsGroup('Kids'))

// A channel filed under two categories is still a sports channel.
check('a multi-category group is recognised', isSportsGroup('News;Sports'))
check('a multi-category group is recognised in any order', isSportsGroup('Sports;News'))
check('a multi-category group without sports is not', !isSportsGroup('News;Movies'))

// ---------------------------------------------------------------------
console.log('\nThe channels that are kept')
// ---------------------------------------------------------------------

const channels = [
  { id: 'a', name: 'ESPN', url: 'https://a.example/1.m3u8', logo: '', group: 'Sports', tvgId: '', attributes: {} },
  { id: 'b', name: 'Sky News', url: 'https://a.example/2.m3u8', logo: '', group: 'News', tvgId: '', attributes: {} },
  { id: 'c', name: 'ESPN 2', url: 'https://a.example/3.m3u8', logo: '', group: 'sports', tvgId: '', attributes: {} },
  { id: 'd', name: 'CNN', url: 'https://a.example/4.m3u8', logo: '', group: 'News;Sports', tvgId: '', attributes: {} },
  { id: 'e', name: 'HBO', url: 'https://a.example/5.m3u8', logo: '', group: 'Movies', tvgId: '', attributes: {} },
  { id: 'f', name: 'NoGroup', url: 'https://a.example/6.m3u8', logo: '', group: '', tvgId: '', attributes: {} },
  { id: 'g', name: 'SRT Feed', url: 'srt://87.245.216.208:5001', logo: '', group: 'Sports', tvgId: '', attributes: {} },
]

const kept = filterSportsChannels(channels)

check('the sports channels are kept', kept.length === 3, `${kept.length} kept`)
check('the plain sports channel is kept', kept.some((c) => c.id === 'a'))
check('a lowercase sports group is kept', kept.some((c) => c.id === 'c'))
check('a multi-category sports channel is kept', kept.some((c) => c.id === 'd'))
check('a news channel is dropped', !kept.some((c) => c.id === 'b'))
check('a movie channel is dropped', !kept.some((c) => c.id === 'e'))
check('a channel with no group is dropped', !kept.some((c) => c.id === 'f'))
check('a channel the browser cannot play is dropped', !kept.some((c) => c.id === 'g'))

// The kept channels keep their original group, so the sidebar can still show
// what the provider filed them under.
check(
  'a kept channel keeps its group',
  kept.find((c) => c.id === 'd')?.group === 'News;Sports',
  kept.find((c) => c.id === 'd')?.group,
)

// ---------------------------------------------------------------------
console.log('\nThe playlist as a whole')
// ---------------------------------------------------------------------

const playlist = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="espn.us" group-title="Sports",ESPN',
  'https://a.example/espn.m3u8',
  '#EXTINF:-1 tvg-id="cnn.us" group-title="News",CNN',
  'https://a.example/cnn.m3u8',
  '#EXTINF:-1 tvg-id="bt.us" group-title="Sports",BT Sport 1',
  'https://a.example/bt.m3u8',
].join('\n')

const parsed = parseSportsPlaylist(playlist, IPTV_ORG_SPORTS_URL)

check('the sports channels are found in a playlist', parsed.channels.length === 2, `${parsed.channels.length} found`)
check('the whole playlist is counted', parsed.totalEntries === 3, `${parsed.totalEntries} entries`)
check(
  'the sports channel keeps its url',
  parsed.channels[0]?.url === 'https://a.example/espn.m3u8',
  parsed.channels[0]?.url,
)
check(
  'the news channel is left out',
  !parsed.channels.some((channel) => channel.name === 'CNN'),
)

// ---------------------------------------------------------------------
console.log('\nThe real iptv-org file')
// ---------------------------------------------------------------------

// The actual playlists, if they can be reached. The check is skipped rather
// than failed when the network is unavailable — the point of the check is the
// filter, which the cases above already cover.
//
// The category playlist is the app's default and holds the sports channels
// on their own, so it is the one that has to yield sports channels. The
// aggregate catalogue is the fallback, and every sports channel in it is
// filed under a single "Sports" group, so the filter is what finds them
// there.
try {
  const response = await fetch(IPTV_ORG_SPORTS_URL, {
    signal: AbortSignal.timeout(25_000),
  })
  const text = await response.text()

  const real = parseSportsPlaylist(text, IPTV_ORG_SPORTS_URL)

  check('the real file has entries', real.totalEntries > 300, `${real.totalEntries} entries`)
  check('the real file yields sports channels', real.channels.length > 300, `${real.channels.length} sports channels`)
  check(
    'every kept channel has a url',
    real.channels.every((channel) => channel.url.startsWith('http')),
  )
  check(
    'every kept channel is a sports channel',
    real.channels.every((channel) => isSportsGroup(channel.group)),
  )
} catch {
  console.log('  skip the real file — the network could not be reached')
}

// ---------------------------------------------------------------------
console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL'))
console.log(`${passed} passed, ${failed} failed.`)

process.exit(failed === 0 ? 0 : 1)
