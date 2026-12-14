import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * Checks the multi-server stream model.
 *
 * A channel is not one URL. Providers publish the same channel on several
 * servers — an HD rendition, an SD fallback, a second CDN — and the server
 * that works from one viewer's connection is often the one that fails from
 * another's. These checks prove the parser groups those into one channel
 * with a server list, that it does not merge channels that only look alike,
 * and that the grouping never loses a URL.
 *
 * Run with: npm run verify:servers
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

/** Bundles the parser so it can be exercised without a browser. */
async function loadParser() {
  const result = await build({
    entryPoints: [path.join(ROOT, 'src/utils/m3uParser.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'node20',
  })

  const code = result.outputFiles[0].text
  const module = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
  return module
}

/** Builds a playlist with the given entries. */
function playlist(entries) {
  return ['#EXTM3U', ...entries.flatMap((entry) => [`#EXTINF:-1 ${entry.attrs ?? ''},${entry.name}`, entry.url])].join('\n')
}

const { parseM3U, mergeServers, sourcesOf } = await loadParser()

// ---------------------------------------------------------------------
console.log('The server list')
// ---------------------------------------------------------------------

const single = parseM3U(
  playlist([
    { name: 'ESPN', attrs: 'tvg-id="espn.us"', url: 'https://a.example/espn.m3u8' },
  ]),
).channels

check('a lone channel parses', single.length === 1, `${single.length} channels`)
check('a lone channel has no server list', single[0].sources === undefined)
check(
  'a lone channel still has its url',
  single[0].url === 'https://a.example/espn.m3u8',
  single[0].url,
)
check(
  'the fallback source list holds one entry',
  sourcesOf(single[0]).length === 1,
  `${sourcesOf(single[0]).length} sources`,
)

// ---------------------------------------------------------------------
console.log('\nThe same channel on two servers')
// ---------------------------------------------------------------------

const dual = parseM3U(
  playlist([
    { name: 'ESPN', attrs: 'tvg-id="espn.us"', url: 'https://a.example/espn.m3u8' },
    { name: 'ESPN', attrs: 'tvg-id="espn.us"', url: 'https://b.example/espn.m3u8' },
  ]),
).channels

const merged = mergeServers(dual)

check('two servers become one channel', merged.length === 1, `${merged.length} channels`)
check('the merged channel has two servers', merged[0].sources?.length === 2, `${merged[0].sources?.length} sources`)
check(
  'the primary url is the first server',
  merged[0].url === 'https://a.example/espn.m3u8',
  merged[0].url,
)
check(
  'the first server matches the primary url',
  merged[0].sources?.[0]?.url === 'https://a.example/espn.m3u8',
)
check(
  'the second server keeps its url',
  merged[0].sources?.[1]?.url === 'https://b.example/espn.m3u8',
)
check(
  'the servers are labelled in order',
  merged[0].sources?.[0]?.label === 'Server 1' &&
    merged[0].sources?.[1]?.label === 'Server 2',
  `${merged[0].sources?.[0]?.label} / ${merged[0].sources?.[1]?.label}`,
)
check(
  'the server order matches the array order',
  merged[0].sources?.[0]?.order === 0 && merged[0].sources?.[1]?.order === 1,
)
check(
  'a merged channel has no proxy mode of its own',
  merged[0].sources?.[0]?.proxyMode === null,
)

// ---------------------------------------------------------------------
console.log('\nThe decoration around the name')
// ---------------------------------------------------------------------

const decorated = mergeServers(
  parseM3U(
    playlist([
      { name: 'Sky Sports Main Event', url: 'https://a.example/sky.m3u8' },
      { name: 'Sky Sports Main Event HD', url: 'https://b.example/sky-hd.m3u8' },
      { name: 'SKY SPORTS MAIN EVENT', url: 'https://c.example/sky-upper.m3u8' },
    ]),
  ).channels,
)

check(
  'a resolution suffix does not make a new channel',
  decorated.length === 1,
  `${decorated.length} channels`,
)
check('the three renditions are all servers', decorated[0].sources?.length === 3, `${decorated[0].sources?.length} servers`)

// ---------------------------------------------------------------------
console.log('\nThe channels that must not be merged')
// ---------------------------------------------------------------------

const distinct = mergeServers(
  parseM3U(
    playlist([
      { name: 'ESPN', url: 'https://a.example/espn.m3u8' },
      { name: 'ESPN 2', url: 'https://a.example/espn2.m3u8' },
      { name: 'Sky Sports', url: 'https://a.example/sky.m3u8' },
    ]),
  ).channels,
)

check('different channels stay apart', distinct.length === 3, `${distinct.length} channels`)
check(
  'a merged-away channel keeps no server list',
  distinct.every((channel) => channel.sources === undefined),
)

// Two channels whose names differ only in a word must not merge — "Sport 1"
// and "Sport 2" are different channels, not two servers of one.
const numbered = mergeServers(
  parseM3U(
    playlist([
      { name: 'Sport 1', url: 'https://a.example/s1.m3u8' },
      { name: 'Sport 2', url: 'https://a.example/s2.m3u8' },
    ]),
  ).channels,
)
check('numbered variants stay apart', numbered.length === 2, `${numbered.length} channels`)

// ---------------------------------------------------------------------
console.log('\nNothing is lost')
// ---------------------------------------------------------------------

const many = mergeServers(
  parseM3U(
    playlist([
      { name: 'Alpha', url: 'https://a.example/alpha.m3u8' },
      { name: 'Alpha', url: 'https://b.example/alpha.m3u8' },
      { name: 'Beta', url: 'https://c.example/beta.m3u8' },
      { name: 'Alpha', url: 'https://d.example/alpha.m3u8' },
    ]),
  ).channels,
)

const urls = many.flatMap((channel) => sourcesOf(channel).map((source) => source.url))
check(
  'every url survives the grouping',
  urls.length === 4,
  `${urls.length} urls`,
)
check(
  'no url is duplicated',
  new Set(urls).size === urls.length,
  `${new Set(urls).size} distinct of ${urls.length}`,
)
check(
  'the first channel keeps its position',
  many[0]?.name === 'Alpha',
  many[0]?.name,
)

// ---------------------------------------------------------------------
console.log('\nA channel that already has servers')
// ---------------------------------------------------------------------

const curated = mergeServers([
  {
    id: 'curated-1',
    name: 'ESPN',
    url: 'https://curated.example/espn.m3u8',
    sources: [
      { url: 'https://curated.example/espn.m3u8', label: 'Primary', proxyMode: 'proxy', order: 0 },
      { url: 'https://backup.example/espn.m3u8', label: 'Backup', proxyMode: null, order: 1 },
    ],
    logo: '',
    group: 'Sports',
    tvgId: '',
    attributes: {},
  },
  {
    id: 'plain-1',
    name: 'ESPN',
    url: 'https://plain.example/espn.m3u8',
    logo: '',
    group: 'Sports',
    tvgId: '',
    attributes: {},
  },
])

check('a curated channel is never merged away', curated.length === 2, `${curated.length} channels`)
check(
  'the curated channel keeps its own servers',
  curated[0].sources?.length === 2,
  `${curated[0].sources?.length} servers`,
)
check(
  'the curated channel keeps its own proxy mode',
  curated[0].sources?.[0]?.proxyMode === 'proxy',
  String(curated[0].sources?.[0]?.proxyMode),
)

// ---------------------------------------------------------------------
console.log('\nThe same url twice')
// ---------------------------------------------------------------------

const repeated = mergeServers(
  parseM3U(
    playlist([
      { name: 'ESPN', url: 'https://a.example/espn.m3u8' },
      { name: 'ESPN', url: 'https://a.example/espn.m3u8' },
    ]),
  ).channels,
)

check(
  'the same url is not listed twice',
  repeated[0]?.sources?.length === 1,
  `${repeated[0]?.sources?.length} servers`,
)

// ---------------------------------------------------------------------
console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL'))
console.log(`${passed} passed, ${failed} failed.`)

process.exit(failed === 0 ? 0 : 1)
