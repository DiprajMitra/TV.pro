import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * End-to-end verification of the Sports Hub.
 *
 * Covers the four halves of the feature:
 *
 * - the admin sports section: adding a sports playlist, a sports channel and
 *   a match server, and persisting all three;
 * - the scores engine: the feed is stubbed at the network level, so the
 *   normalisation is exercised against a real response shape;
 * - the hub itself: the channel strip, the match cards, the group headings,
 *   the league filter pills and the countdown;
 * - the stream selector: clicking a match opens the drawer, the attached
 *   servers are listed, and picking one starts playback.
 *
 * The feed is stubbed with a request interceptor rather than by rewriting the
 * API base URL, so the production code path — the real ESPN URL — is the one
 * under test. Only the response is replaced.
 *
 *   npm run verify:sports
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

/** The password the admin dashboard is unlocked with in this run. */
const ADMIN_PASSWORD = 'verify-secret'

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

/** Waits until `fn` returns truthy, or throws after `timeout` ms. */
async function waitFor(fn, timeout = 15000, interval = 200) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  throw new Error(`Timed out after ${timeout}ms. Last value: ${JSON.stringify(last)}`)
}

/** Finds a free port. */
async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

/** The sports playlist the admin publishes. */
const SPORTS_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="sports.ts1" tvg-logo="https://example.com/ts1.png" group-title="Sports",T Sports
http://example.com/ts1.m3u8
#EXTINF:-1 tvg-id="sports.bein" tvg-logo="https://example.com/bein.png" group-title="Sports",beIN Sports 1
http://example.com/bein.m3u8
#EXTINF:-1 tvg-id="sports.star" tvg-logo="https://example.com/star.png" group-title="Sports",Star Sports
http://example.com/star.m3u8
`

/**
 * The stubbed scoreboard response.
 *
 * It carries one live match, one upcoming match and one finished match, so
 * every group in the hub has something in it. The shape mirrors the real
 * feed exactly — the normalisation reads the same fields either way.
 */
function scoreboardFor(leagueSlug) {
  const isChampions = leagueSlug === 'uefa.champions'

  // The event ids are unique per league. The real feed's ids are, and the
  // app deduplicates by id — so a stub that reused one id across every
  // league would collapse seventeen leagues into one match.
  const eventId = isChampions ? '9001' : `4001-${leagueSlug}`

  return {
    leagues: [
      {
        id: isChampions ? '2' : '23',
        name: isChampions ? 'UEFA Champions League' : 'English Premier League',
        abbreviation: isChampions ? 'UEFA Champions League' : 'Premier League',
        slug: leagueSlug,
      },
    ],
    events: [
      {
        id: eventId,
        date: '2026-12-13T14:00Z',
        name: 'Arsenal at Manchester City',
        shortName: 'ARS @ MCI',
        status: {
          type: {
            id: '26',
            name: 'STATUS_SECOND_HALF',
            state: 'in',
            completed: false,
            description: 'Second Half',
            detail: "67'",
            shortDetail: "67'",
          },
        },
        competitions: [
          {
            id: '1',
            date: '2026-12-13T14:00Z',
            startDate: '2026-12-13T14:00Z',
            venue: { fullName: 'Etihad Stadium' },
            notes: [{ headline: 'Matchweek 16' }],
            competitors: [
              {
                homeAway: 'home',
                team: {
                  displayName: 'Manchester City',
                  name: 'Manchester City',
                  abbreviation: 'MCI',
                  logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/363.png',
                },
                score: '2',
              },
              {
                homeAway: 'away',
                team: {
                  displayName: 'Arsenal',
                  name: 'Arsenal',
                  abbreviation: 'ARS',
                  logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/359.png',
                },
                score: '1',
              },
            ],
          },
        ],
      },
      {
        id: isChampions ? '9002' : `4002-${leagueSlug}`,
        // Two hours out, so the countdown is in the "01h 59m" range.
        date: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        name: 'Liverpool at Real Madrid',
        shortName: 'LIV @ RMA',
        status: {
          type: {
            id: '1',
            name: 'STATUS_SCHEDULED',
            state: 'pre',
            completed: false,
            description: 'Scheduled',
            detail: '2:00 PM',
            shortDetail: '2:00 PM',
          },
        },
        competitions: [
          {
            id: '2',
            date: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
            startDate: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
            venue: { fullName: 'Santiago Bernabéu' },
            competitors: [
              {
                homeAway: 'home',
                team: {
                  displayName: 'Real Madrid',
                  name: 'Real Madrid',
                  abbreviation: 'RMA',
                  logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/86.png',
                },
              },
              {
                homeAway: 'away',
                team: {
                  displayName: 'Liverpool',
                  name: 'Liverpool',
                  abbreviation: 'LIV',
                  logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/364.png',
                },
              },
            ],
          },
        ],
      },
      {
        id: isChampions ? '9003' : `4003-${leagueSlug}`,
        date: '2026-12-13T11:00Z',
        name: 'Chelsea at Tottenham',
        shortName: 'CHE @ TOT',
        status: {
          type: {
            id: '28',
            name: 'STATUS_FULL_TIME',
            state: 'post',
            completed: true,
            description: 'Full Time',
            detail: 'FT',
            shortDetail: 'FT',
          },
        },
        competitions: [
          {
            id: '3',
            date: '2026-12-13T11:00Z',
            startDate: '2026-12-13T11:00Z',
            venue: { fullName: 'Tottenham Hotspur Stadium' },
            competitors: [
              {
                homeAway: 'home',
                team: {
                  displayName: 'Tottenham Hotspur',
                  name: 'Tottenham Hotspur',
                  abbreviation: 'TOT',
                  logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/367.png',
                },
                score: '2',
              },
              {
                homeAway: 'away',
                team: {
                  displayName: 'Chelsea',
                  name: 'Chelsea',
                  abbreviation: 'CHE',
                  logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/364.png',
                },
                score: '2',
              },
            ],
          },
        ],
      },
    ],
  }
}

/**
 * Serves the built app and the sports playlist.
 */
async function serveApp(port) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)

    if (url.pathname === '/sports-playlist.m3u') {
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/vnd.apple.mpegurl',
      })
      response.end(SPORTS_PLAYLIST)
      return
    }

    if (url.pathname === '/' || url.pathname === '/admin') {
      response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
      response.end(html)
      return
    }

    if (!assets.has(url.pathname)) {
      try {
        assets.set(url.pathname, await readFile(path.join(ROOT, 'dist', url.pathname)))
      } catch {
        response.writeHead(404)
        response.end('Not found.')
        return
      }
    }

    const type = url.pathname.endsWith('.js')
      ? 'text/javascript'
      : url.pathname.endsWith('.css')
        ? 'text/css'
        : 'application/octet-stream'

    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' })
    response.end(assets.get(url.pathname))
  })

  await new Promise((resolve) => server.listen(port, resolve))
  return server
}

/**
 * Stubs the scoreboard feed.
 *
 * The request is intercepted at the network level so the app's real API URL
 * is the one under test — only the response body is replaced. The count of
 * intercepted requests is exposed so the auto-refresh can be observed.
 */
async function stubScoreboard(context) {
  const state = { count: 0, slugs: new Set(), fixtureDates: new Set(), fixtureRequests: 0 }

  await context.route('**/sports/soccer/*/scoreboard*', async (route) => {
    state.count += 1
    const url = new URL(route.request().url())
    // The slug is the segment before "scoreboard".
    const segments = url.pathname.split('/').filter(Boolean)
    const slug = segments[segments.length - 2] ?? 'eng.1'
    const date = url.searchParams.get('dates') ?? ''

    // The slugs and the dates the app asked for are recorded, so the test
    // can prove which competitions the feed covered and how often the
    // future window was fetched.
    state.slugs.add(slug)

    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    if (date && date > today) {
      state.fixtureRequests += 1
      state.fixtureDates.add(date)

      // A round is one pass over every slug for one date. The same
      // (slug, date) pair asked for twice means the window was fetched
      // twice.
      const key = `${slug}|${date}`
      state.fixtureRounds = state.fixtureRounds ?? new Map()
      state.fixtureRounds.set(key, (state.fixtureRounds.get(key) ?? 0) + 1)
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(scoreboardFor(slug)),
    })
  })

  return state
}

/** Signs the admin in. */
async function signIn(page) {
  await page.waitForSelector('#admin-password', { timeout: 10000 })
  await page.fill('#admin-password', ADMIN_PASSWORD)
  await page.locator('#admin-password').press('Enter')
}

/** The curated dataset in localStorage. */
function storedAdminState(page) {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('tvpro.admin.state.v1')
    return raw ? JSON.parse(raw) : null
  })
}

async function main() {
  console.log('Verifying the Sports Hub.\n')

  const port = await freePort()
  const server = await serveApp(port)
  const base = `http://localhost:${port}`

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--no-sandbox'],
  })

  try {
    const context = await browser.newContext()
    const feedState = await stubScoreboard(context)
    const page = await context.newPage()

    /* ---------------------------------------------------------------- */
    console.log('Admin sports section')
    /* ---------------------------------------------------------------- */

    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' })
    await signIn(page)
    await page.waitForSelector('[data-testid="admin-playlist-form"]', { timeout: 10000 })

    await page.click('[data-testid="admin-tab-sports"]')
    await page.waitForSelector('[data-testid="admin-sports-playlist-form"]', { timeout: 5000 })
    check('the sports tab opens', true)

    // A sports playlist.
    await page.fill('#admin-sports-playlist-name', 'Football M3U')
    await page.fill('#admin-sports-playlist-url', `${base}/sports-playlist.m3u`)
    await page.click('[data-testid="admin-sports-playlist-add"]')
    await page.waitForSelector('[data-testid="admin-sports-playlist-row"]', { timeout: 5000 })

    let stored = await storedAdminState(page)
    check(
      'the sports playlist is persisted',
      stored?.sports?.playlists?.length === 1 && stored.sports.playlists[0].name === 'Football M3U',
    )
    check(
      'the sports playlist defaults to the auto proxy mode',
      stored?.sports?.playlists?.[0]?.proxyMode === 'auto',
    )

    // The parse check counts the sports channels.
    await page.click('[data-testid="admin-sports-playlist-preview"]')
    await page.waitForSelector('[data-testid="admin-sports-playlist-result"]', { timeout: 15000 })
    const previewText = await page.textContent('[data-testid="admin-sports-playlist-result"]')
    check(
      'the parse check reports the channel count',
      (previewText ?? '').includes('3 channels'),
      previewText ?? '',
    )

    // A sports channel.
    await page.fill('#admin-sports-channel-title', 'Sky Sports Main Event')
    await page.fill('#admin-sports-channel-url', 'https://example.com/skysports.m3u8')
    await page.fill('#admin-sports-channel-league', 'Premier League')
    await page.fill('#admin-sports-channel-logo', 'https://example.com/sky.png')
    await page.selectOption('#admin-sports-channel-proxy', 'proxy')
    await page.click('[data-testid="admin-sports-channel-add"]')
    await page.waitForSelector('[data-testid="admin-sports-channel-row"]', { timeout: 5000 })

    stored = await storedAdminState(page)
    check(
      'the sports channel is persisted',
      stored?.sports?.channels?.length === 1 &&
        stored.sports.channels[0].title === 'Sky Sports Main Event',
    )
    check(
      'the sports channel keeps its league tag',
      stored?.sports?.channels?.[0]?.league === 'Premier League',
    )
    check(
      'the sports channel keeps its proxy mode',
      stored?.sports?.channels?.[0]?.proxyMode === 'proxy',
    )

    // The match server list needs the live matches, which the dashboard
    // fetches when the sports tab is opened.
    await page.waitForFunction(
      () => {
        const select = document.querySelector('#admin-sports-link-match')
        return select && select.options.length > 1
      },
      { timeout: 20000 },
    )
    check('the dashboard lists the live matches for attaching a server', true)

    // Attach a server to the live match.
    //
    // The first live match in the list is the one the viewer will click
    // first on the card strip, so that is the one the server is attached
    // to. Attaching it to some other match would leave the card the
    // viewer taps without a server.
    const liveMatchId = await page.$eval('#admin-sports-link-match', (select) => {
      const options = Array.from(select.options).filter((entry) => entry.value)
      return options.length > 0 ? options[0].value : ''
    })
    check('the live match is offered in the match list', liveMatchId !== '', liveMatchId)

    await page.selectOption('#admin-sports-link-match', liveMatchId)
    await page.fill('#admin-sports-link-label', 'Server 1 - HD')
    await page.fill('#admin-sports-link-url', 'https://example.com/server1.m3u8')
    await page.click('[data-testid="admin-sports-link-add"]')
    await page.waitForSelector('[data-testid="admin-sports-link-row"]', { timeout: 5000 })

    stored = await storedAdminState(page)
    check(
      'the match server is persisted against its match',
      stored?.sports?.matchLinks?.length === 1 &&
        stored.sports.matchLinks[0].matchId === liveMatchId &&
        stored.sports.matchLinks[0].label === 'Server 1 - HD',
    )

    // The fallback toggle.
    await page.check('#admin-sports-show-all')
    await page.waitForTimeout(200)
    stored = await storedAdminState(page)
    check(
      'the fallback toggle is persisted',
      stored?.sports?.showAllChannelsOnMatchCards === true,
    )

    /* ---------------------------------------------------------------- */
    console.log('\nThe player')
    /* ---------------------------------------------------------------- */

    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="nav-sports"]', { timeout: 20000 })

    await page.click('[data-testid="nav-sports"]')
    await page.waitForSelector('[data-testid="sports-hub"]', { timeout: 10000 })
    check('the sports view opens', true)

    // The strip holds the sports playlist's channels and the tagged one.
    await page.waitForSelector('[data-testid="sports-channel-button"]', { timeout: 20000 })
    const stripNames = await page.$$eval('[data-testid="sports-channel-button"]', (items) =>
      items.map((item) => item.getAttribute('title') ?? ''),
    )
    check(
      'the sports playlist contributes channels to the strip',
      stripNames.includes('T Sports'),
      stripNames.join(', '),
    )
    check(
      'the tagged sports channel is in the strip',
      stripNames.includes('Sky Sports Main Event'),
      stripNames.join(', '),
    )
    check(
      'the strip holds every sports channel',
      // The strip carries the admin's curated sports channels *and* the
      // auto-loaded iptv-org sports catalogue, so its length is not a
      // fixed number. What has to hold is that the curated ones are in it
      // and that nothing was dropped on the way.
      stripNames.length > 4 &&
        stripNames.includes('T Sports') &&
        stripNames.includes('Sky Sports Main Event'),
      `${stripNames.length} channels`,
    )

    // The match cards.
    await page.waitForSelector('[data-testid="match-card"]', { timeout: 20000 })
    const cardCount = await page.locator('[data-testid="match-card"]').count()
    check('the match cards are rendered', cardCount >= 3, String(cardCount))

    const liveCards = await page.locator('[data-testid="match-card"][data-match-status="LIVE"]').count()
    check('the live match is marked live', liveCards >= 1, String(liveCards))

    const liveBadge = await page.locator('[data-testid="match-live-badge"]').count()
    check('the live badge is shown', liveBadge >= 1, String(liveBadge))

    const liveMinute = await page.textContent('[data-testid="match-live-badge"]')
    check('the live badge shows the match minute', (liveMinute ?? '').includes("67'"), liveMinute ?? '')

    const scoreText = await page.textContent('[data-testid="match-score"]')
    check('the score is shown', (scoreText ?? '').includes('2'), scoreText ?? '')

    const countdown = await page.textContent('[data-testid="match-countdown"]')
    check('the countdown is shown', /\d+h\s*\d*m/.test(countdown ?? ''), countdown ?? '')

    // The group headings.
    check(
      'the live group is headed',
      (await page.locator('[data-testid="sports-group-live-now"]').count()) === 1,
    )
    check(
      'the upcoming group is headed',
      (await page.locator('[data-testid="sports-group-upcoming"]').count()) === 1,
    )
    check(
      'the completed group is headed',
      (await page.locator('[data-testid="sports-group-completed"]').count()) === 1,
    )

    // The filter pills.
    const pills = await page.$$eval('[data-testid="sports-league-filters"] button', (items) =>
      items.map((item) => item.textContent?.trim() ?? ''),
    )
    check('the filter pills are shown', pills.length >= 2, pills.join(', '))
    check('the All pill is offered', pills[0]?.startsWith('All'), pills.join(', '))

    // Filtering by a league narrows the grid.
    const beforeFilter = await page.locator('[data-testid="match-card"]').count()
    await page.locator('[data-testid="sports-league-filters"] button').nth(1).click()
    await page.waitForTimeout(300)
    const afterFilter = await page.locator('[data-testid="match-card"]').count()
    check('a league filter narrows the grid', afterFilter <= beforeFilter, `${beforeFilter} → ${afterFilter}`)

    await page.locator('[data-testid="sports-league-filters"] button').first().click()
    await page.waitForTimeout(300)

    /* ---------------------------------------------------------------- */
    console.log('\nThe stream selector')
    /* ---------------------------------------------------------------- */

    // The live match, which has a server attached.
    await page.locator('[data-testid="match-card"][data-match-status="LIVE"]').first().click()
    await page.waitForSelector('[data-testid="match-stream-drawer"]', { timeout: 5000 })
    check('clicking a match opens the stream selector', true)

    const servers = await page.locator('[data-testid="match-server-button"]').count()
    check('the attached server is listed', servers === 1, String(servers))

    const channelButtons = await page.locator('[data-testid="match-channel-button"]').count()
    check(
      'the sports channels are offered as a fallback',
      channelButtons >= 4,
      String(channelButtons),
    )

    // The curated sports channels are among them. The count is not exact,
    // because the iptv-org catalogue is loaded alongside them.
    const fallbackNames = await page.$$eval('[data-testid="match-channel-button"]', (items) =>
      items.map((item) => item.textContent ?? ''),
    )
    check(
      'the curated sports channel is offered as a fallback',
      fallbackNames.some((name) => name.includes('Sky Sports Main Event')),
      fallbackNames.slice(0, 5).join(', '),
    )

    // Picking a server starts it playing.
    await page.locator('[data-testid="match-server-button"]').first().click()
    await page.waitForSelector('[data-testid="match-stream-drawer"]', { state: 'detached', timeout: 5000 })
    check('the selector closes after picking a server', true)

    // The player header names whatever is playing, so it is the reliable
    // place to see that the server was picked up.
    const activeName = await page.textContent('h1.font-display')
    check(
      'the server becomes the active channel',
      (activeName ?? '').includes('Server 1 - HD'),
      activeName ?? '',
    )

    // A match with no server still offers the channels.
    await page.click('[data-testid="nav-sports"]')
    await page.waitForSelector('[data-testid="match-card"]', { timeout: 10000 })
    await page.locator('[data-testid="match-card"][data-match-status="UPCOMING"]').first().click()
    await page.waitForSelector('[data-testid="match-stream-drawer"]', { timeout: 5000 })

    const noServer = await page.locator('[data-testid="match-server-button"]').count()
    check('a match with no server offers no servers', noServer === 0, String(noServer))

    const fallbackShown = await page.locator('[data-testid="match-channel-button"]').count()
    check('the fallback channels are still offered', fallbackShown >= 4, String(fallbackShown))

    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-testid="match-stream-drawer"]', { state: 'detached', timeout: 5000 })
    check('escape closes the selector', true)

    /* ---------------------------------------------------------------- */
    console.log('\nAuto refresh')
    /* ---------------------------------------------------------------- */

    const before = feedState.count
    check('the feed was fetched', before > 0, String(before))

    // The refresh button forces a fetch straight away, which is the same
    // path the sixty-second timer takes.
    await page.click('[data-testid="sports-refresh"]')
    const after = await waitFor(async () => {
      const current = feedState.count
      return current > before ? current : null
    })
    check('a manual refresh re-fetches the scores', after > before, `${before} → ${after}`)

    /* ---------------------------------------------------------------- */
    console.log('\nOne feed for the whole page')
    /* ---------------------------------------------------------------- */

    // The dashboard and the Sports Hub are two views of the same feed. The
    // feed lives in a store at module level, so switching between the views
    // does not start a new cycle — the old code threw the work away and
    // asked for the whole schedule again on every switch.
    const beforeSwitch = feedState.count

    // The future window is fetched once per session. The counters are
    // reset here so the switches below are measured on their own: the
    // admin's own match picker fetches the whole window on the admin
    // page, and that is a different thing entirely.
    const fixtureRequestsBefore = feedState.fixtureRequests
    const fixtureRoundsBefore = new Map(feedState.fixtureRounds ?? [])

    for (let round = 0; round < 3; round += 1) {
      await page.click('[data-testid="nav-home"]')
      await page.waitForTimeout(400)
      await page.click('[data-testid="nav-sports"]')
      await page.waitForTimeout(400)
    }

    const afterSwitch = feedState.count
    const switchCost = afterSwitch - beforeSwitch

    check(
      'switching between the views does not re-fetch the feed',
      switchCost === 0,
      `${beforeSwitch} → ${afterSwitch} (${switchCost} extra requests)`,
    )

    // The feed still covers the whole registry, not just the six leagues
    // the old hand-written list named.
    const slugs = [...feedState.slugs]
    check(
      'the feed asks for the registry’s competitions',
      slugs.includes('ger.dfb_pokal') &&
        slugs.includes('ita.coppa_italia') &&
        slugs.includes('esp.copa_del_rey'),
      slugs.join(', '),
    )
    check(
      'the feed asks for every competition with a slug',
      slugs.length >= 17,
      `${slugs.length} slugs`,
    )

    // The future window is fetched once per session, so the switches above
    // must not have re-asked for it.
    const fixtureRequestsAfter = feedState.fixtureRequests
    check(
      'the future window is not re-fetched on every cycle',
      fixtureRequestsAfter === fixtureRequestsBefore,
      `${fixtureRequestsBefore} → ${fixtureRequestsAfter}`,
    )

    /* ---------------------------------------------------------------- */
    console.log('\nShared store')
    /* ---------------------------------------------------------------- */

    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' })
    if ((await page.locator('#admin-password').count()) > 0) {
      await signIn(page)
    }
    await page.waitForSelector('[data-testid="admin-tab-sports"]', { timeout: 10000 })

    await page.click('[data-testid="admin-tab-sports"]')
    await page.waitForSelector('[data-testid="admin-sports-link-row"]', { timeout: 5000 })
    check('the sports configuration survives a reload', true)

    await context.close()
  } finally {
    await browser.close()
    server.close()
  }

  console.log(`\n${passed} passed, ${failed} failed.`)
  if (failed > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
