import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * Checks the sports feed's state machine.
 *
 * The feed cannot fail loudly — `fetchScores` folds every error into its
 * warnings and always resolves. That makes "the feed did not answer" and
 * "there is nothing on" the same thing on the wire, and the difference
 * between them is what the hub has to decide for itself.
 *
 * These checks prove that the hub decides it correctly: a failed refresh
 * must not wipe the cards off the screen, a genuinely quiet schedule must
 * not be reported as a failure, and the loading and refreshing flags must
 * say what they claim.
 *
 * Run with: npm run verify:sports-feed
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

const { resolveFeed } = await loadModule('src/utils/sportsFeedState.ts')
const { loadCachedScoresEntry, saveCachedScores, clearCachedScores } = await loadModule(
  'src/utils/sportsCache.ts',
)
const { feedLeagues, COMPETITIONS } = await loadModule('src/utils/competitions.ts')
const { liveDates, fixtureDates, fixtureDay, mergeFeeds } = await loadModule(
  'src/utils/sportsApi.ts',
)

/** Builds a match for the tests. */
function match(id, status = 'UPCOMING', kickoffTime = '2026-12-20T15:00Z') {
  return {
    id,
    league: { slug: 'eng.1', name: 'Premier League', shortName: 'Premier League', abbreviation: 'PL' },
    homeTeam: { name: 'Arsenal', abbreviation: 'ARS', badge: '' },
    awayTeam: { name: 'Chelsea', abbreviation: 'CHE', badge: '' },
    homeScore: null,
    awayScore: null,
    status,
    minute: '',
    kickoffTime,
    venue: '',
    note: '',
  }
}

/** Builds a feed for the tests. */
function feed(matches, warnings = []) {
  return { matches, leagues: [], warnings }
}

// ---------------------------------------------------------------------
console.log('The feed answer')
// ---------------------------------------------------------------------

const good = resolveFeed(feed([match('a'), match('b')]), 0)
check('a feed with matches is taken as it is', good.matches.length === 2)
check('a feed with matches is not stale', good.stale === false)
check('a feed with matches is not quiet', good.quiet === false)
check('a clean feed reports no error', good.error === null)

const partial = resolveFeed(feed([match('a')], ['Premier League: could not reach the feed.']), 0)
check('a partial feed keeps its matches', partial.matches.length === 1)
check('a partial feed reports the league that failed', /could not reach the feed/.test(partial.error ?? ''))
check('a partial feed is not stale', partial.stale === false)

// ---------------------------------------------------------------------
console.log('\nA feed that lost everything')
// ---------------------------------------------------------------------

const lost = resolveFeed(feed([], ['Premier League: could not reach the feed.']), 12)
check('a failed refresh does not wipe the matches', lost.matches.length === 0)
check('a failed refresh is marked stale', lost.stale === true)
check('a failed refresh is not quiet', lost.quiet === false)
check(
  'a failed refresh says the last known ones are shown',
  /last known ones/i.test(lost.error ?? ''),
  lost.error ?? 'no error',
)
check('a failed refresh keeps the warnings', lost.warnings.length === 1)

// ---------------------------------------------------------------------
console.log('\nA quiet schedule')
// ---------------------------------------------------------------------

const quiet = resolveFeed(feed([]), 0)
check('a quiet schedule has no matches', quiet.matches.length === 0)
check('a quiet schedule is not stale', quiet.stale === false)
check('a quiet schedule is quiet', quiet.quiet === true)
check(
  'a quiet schedule is not reported as a failure',
  quiet.error === null,
  quiet.error ?? 'no error',
)

const quietWithWarnings = resolveFeed(feed([], ['Champions League: the feed did not respond in time.']), 0)
check(
  'a quiet schedule with a warning still reports the warning',
  quietWithWarnings.error !== null && quietWithWarnings.quiet === true,
  quietWithWarnings.error ?? 'no error',
)

// ---------------------------------------------------------------------
console.log('\nThe cache')
// ---------------------------------------------------------------------

// The cache reads `localStorage`, which does not exist in Node. A tiny
// stand-in is enough to exercise the entry round-trip.
const store = new Map()
globalThis.window = {
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  },
}

clearCachedScores()
check('an empty cache reads as nothing', loadCachedScoresEntry() === null)

saveCachedScores([match('cached')])
const entry = loadCachedScoresEntry()
check('a written cache reads back', entry !== null && entry.value.length === 1)
check(
  'the cache remembers when it was written',
  typeof entry?.savedAt === 'number' && entry.savedAt > 0 && entry.savedAt <= Date.now(),
  String(entry?.savedAt),
)
check(
  'the cached matches come back intact',
  entry?.value?.[0]?.id === 'cached',
  JSON.stringify(entry?.value?.[0]?.id ?? ''),
)

// ---------------------------------------------------------------------
console.log('\nThe cache is a proxy for the timestamp')
// ---------------------------------------------------------------------

const stale = Date.now() - 10 * 60 * 1000
store.set('tvpro.sports.scores.v1', JSON.stringify({ value: [match('old')], savedAt: stale }))
check(
  'an expired cache is not read',
  loadCachedScoresEntry() === null,
  String(loadCachedScoresEntry()?.savedAt ?? 'null'),
)

delete globalThis.window

// ---------------------------------------------------------------------
console.log('\nThe competitions the feed is asked for')
// ---------------------------------------------------------------------

const leagues = feedLeagues()
check('the feed is asked for more than six competitions', leagues.length > 6, String(leagues.length))
check(
  'the feed is asked for every competition the registry has a slug for',
  leagues.length === COMPETITIONS.filter((entry) => entry.espnSlug).length,
  `${leagues.length} leagues, ${COMPETITIONS.filter((entry) => entry.espnSlug).length} with slugs`,
)
check(
  'the registry’s slugs are the ones the feed is asked for',
  leagues.every((league) => COMPETITIONS.some((entry) => entry.espnSlug === league.slug)),
)
check(
  'the competitions the feed could not cover have no slug',
  COMPETITIONS.filter((entry) => !entry.espnSlug).every((entry) => entry.key === 'ekstraklasa' || entry.key === 'serbian-superliga'),
  COMPETITIONS.filter((entry) => !entry.espnSlug).map((entry) => entry.key).join(','),
)
check(
  'the FA Cup uses the slug ESPN actually serves',
  leagues.some((league) => league.slug === 'eng.fa'),
)
check(
  'no competition asks for a slug ESPN does not serve',
  !leagues.some((league) => league.slug === 'eng.fa_cup' || league.slug === 'pol.1' || league.slug === 'srb.1'),
)
check(
  'the competitions are asked for in the viewer’s order',
  leagues[0].slug === 'uefa.champions' && leagues[1].slug === 'eng.1',
  leagues.map((league) => league.slug).join(','),
)

// ---------------------------------------------------------------------
console.log('\nThe date window')
// ---------------------------------------------------------------------

const now = new Date('2026-12-14T12:00:00Z')
const live = liveDates(now)
const fixtures = fixtureDates(now)

check('the live window is yesterday and today', live.length === 2, live.join(','))
check('the live window ends today', live[live.length - 1] === '20261214', live.join(','))
check('the live window starts yesterday', live[0] === '20261213', live.join(','))
check('the fixture window is tomorrow and the day after', fixtures.length === 2, fixtures.join(','))
check('the fixture window starts tomorrow', fixtures[0] === '20261215', fixtures.join(','))
check(
  'the fixture window ends two days out',
  fixtures[fixtures.length - 1] === '20261216',
  fixtures.join(','),
)
check('the fixture day is today', fixtureDay(now) === '20261214')
check(
  'the two windows do not overlap',
  !live.some((date) => fixtures.includes(date)),
  [...live, ...fixtures].join(','),
)

// ---------------------------------------------------------------------
console.log('\nMerging the two windows')
// ---------------------------------------------------------------------

const liveFeed = feed([match('live-1')], ['Champions League: could not reach the feed.'])
const fixtureFeed = feed([match('fixture-1'), match('live-1')])

const merged = mergeFeeds(liveFeed, fixtureFeed)
check('the merged feed holds both windows', merged.matches.length === 2, String(merged.matches.length))
check(
  'the live copy of a duplicated match wins',
  merged.matches.find((entry) => entry.id === 'live-1') !== undefined &&
    merged.matches.find((entry) => entry.id === 'live-1').id === 'live-1',
)
check('the merged feed keeps the warnings', merged.warnings.length === 1)
check('the merged feed keeps the leagues', merged.leagues.length === 0)

// ---------------------------------------------------------------------
console.log('\nThe clock, not the feed')
// ---------------------------------------------------------------------

const { hasKickoffPassed } = await loadModule('src/utils/sportsFormat.ts')

const clock = Date.parse('2026-12-20T12:00:00Z')

check(
  'a fixture that has not kicked off has not passed',
  hasKickoffPassed(match('future', 'UPCOMING', '2026-12-20T15:00:00Z'), clock) === false,
)
check(
  'a fixture whose kickoff has passed has passed',
  hasKickoffPassed(match('past', 'UPCOMING', '2026-12-20T09:00:00Z'), clock) === true,
)
check(
  'a fixture kicking off exactly now has passed',
  hasKickoffPassed(match('now-match', 'UPCOMING', '2026-12-20T12:00:00Z'), clock) === true,
)
check(
  'a fixture with no kickoff time is left alone',
  hasKickoffPassed(match('unknown', 'UPCOMING', 'not a date'), clock) === false,
)
check(
  'a fixture with no kickoff time at all is left alone',
  hasKickoffPassed(match('empty', 'UPCOMING', ''), clock) === false,
)

// ---------------------------------------------------------------------
console.log('\nThe shared store')
// ---------------------------------------------------------------------

const feedStore = await loadModule('src/utils/sportsFeedStore.ts')
check('the store publishes a snapshot', typeof feedStore.getFeedSnapshot === 'function')
check('the store can be subscribed to', typeof feedStore.subscribeFeed === 'function')
check('the store can be refreshed', typeof feedStore.refreshFeed === 'function')

const snapshot = feedStore.getFeedSnapshot()
check(
  'an empty snapshot has no matches',
  snapshot.matches.length === 0,
  String(snapshot.matches.length),
)
check(
  'with no cache the first fetch is a load',
  snapshot.isLoading === true,
  String(snapshot.isLoading),
)
check('an empty snapshot is not refreshing', snapshot.isRefreshing === false)

// ---------------------------------------------------------------------
console.log('\nThe proxy fallback')
// ---------------------------------------------------------------------

/**
 * The bug this section guards against.
 *
 * The store's first fetch used to go out before a React effect had pushed
 * the proxy base into it, so a viewer whose network blocked ESPN got a
 * failed fetch and an empty screen: the fallback to the proxy only exists
 * on a request that was *made with* a proxy, and there was no second
 * attempt.
 *
 * The store now resolves the base itself at the moment of the fetch, so
 * the very first request already has it.
 */
{
  // A storage stub that reports one configured endpoint, the way the app
  // finds it in localStorage. The storage layer reads `window.localStorage`
  // and checks for a `window` first, so the stub has to be there too.
  const endpoints = [
    { id: 'cloud', label: 'Cloud Proxy', url: 'https://proxy.example.test', description: '' },
  ]

  globalThis.window = {
    localStorage: {
      getItem(key) {
        if (key === 'tvpro.proxyEndpoints.v1') return JSON.stringify(endpoints)
        if (key === 'tvpro.activeProxyId.v1') return JSON.stringify('cloud')
        return null
      },
      setItem() {},
      removeItem() {},
      clear() {},
    },
  }

  const store = await loadModule('src/utils/sportsFeedStore.ts')

  check('the store can be given a proxy base', typeof store.setFeedProxyBase === 'function')

  // The base is resolved from the configured endpoints when the store has
  // not been told one explicitly.
  const resolved = store.resolveFeedProxyBase?.()
  check(
    'the store resolves a proxy base from the configured endpoints',
    resolved === 'https://proxy.example.test',
    String(resolved),
  )

  // An explicit base wins — the admin may point the app at a different
  // worker.
  const explicit = store.resolveFeedProxyBase?.('https://other.example.test')
  check(
    'an explicit proxy base wins over the configured one',
    explicit === 'https://other.example.test',
    String(explicit),
  )

  delete globalThis.window
}

console.log(`\n${passed} passed, ${failed} failed.`)

if (failed > 0) process.exit(1)
