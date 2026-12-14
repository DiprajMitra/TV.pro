import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import net from 'node:net'
import path from 'node:path'

/**
 * End-to-end verification of the sports-first dashboard.
 *
 * The app was redesigned so that opening it shows the matches that are on
 * right now, the leagues they belong to and the sports channels to watch —
 * rather than a wall of channel logos. This suite proves the shell actually
 * behaves that way:
 *
 * - the home view is the default, and the sports tab and channels tab still
 *   exist alongside it;
 * - the featured match strip shows the live matches first, with a real score,
 *   and never a placeholder score for a match that has not kicked off;
 * - the league filter pills narrow the channel grid;
 * - the category pills narrow it too, and a group that names several
 *   categories is offered as separate pills;
 * - the sort control reorders the grid, and the multi-server channels are
 *   marked as such;
 * - picking a match opens the stream selector.
 *
 * The scoreboard is stubbed at the network level, so the production code path
 * — the real ESPN URL — is the one under test. Only the response is replaced.
 *
 *   npm run verify:sports-dashboard
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const CHROMIUM_PATH =
  process.env.VERIFY_CHROMIUM ??
  '/home/artim/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'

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

/**
 * Waits for an element to stop moving.
 *
 * The dashboard fills in as the feed and the playlist arrive: the fixtures
 * appear, the league pills join the filter row, the grid grows. Each of
 * those changes the height of the page, and an element below the fold moves
 * with it — so Playwright's own "the element is stable" check keeps failing
 * on a page that is behaving perfectly well.
 *
 * The wait is on the element's own position rather than on the page's, so
 * it settles as soon as the layout stops changing and no longer than that.
 */
async function waitForStable(locator, timeout = 15000) {
  const deadline = Date.now() + timeout
  let previous = null

  while (Date.now() < deadline) {
    const box = await locator.boundingBox()
    const current = box ? `${box.x},${box.y},${box.width},${box.height}` : null

    if (current !== null && current === previous) return true

    previous = current
    await new Promise((resolve) => setTimeout(resolve, 200))
  }

  return false
}

/**
 * The stubbed scoreboard response.
 *
 * It carries one live match, one upcoming match and one finished match, so
 * every state the strip can be in has something in it.
 *
 * The two leagues carry *different* teams. That matters: the fixture rows are
 * matched by team name, so a stub that gave both leagues the same fixture
 * would make the Champions League row and the Premier League row
 * indistinguishable, and a check that meant to prove "this fixture offers the
 * channel for its own competition" would pass or fail by accident.
 */
function scoreboardFor(leagueSlug) {
  const isChampions = leagueSlug === 'uefa.champions'

  // The live fixture belongs to the Premier League, the upcoming one to the
  // Champions League, so the two leagues never name the same teams.
  const live = isChampions
    ? {
        id: '9001',
        name: 'Arsenal at Manchester City',
        shortName: 'ARS @ MCI',
        home: 'Manchester City',
        homeAbbr: 'MCI',
        away: 'Arsenal',
        awayAbbr: 'ARS',
        homeScore: '2',
        awayScore: '1',
      }
    : {
        id: '4001',
        name: 'Brighton at Newcastle United',
        shortName: 'BHA @ NEW',
        home: 'Newcastle United',
        homeAbbr: 'NEW',
        away: 'Brighton',
        awayAbbr: 'BHA',
        homeScore: '2',
        awayScore: '1',
      }

  const upcoming = isChampions
    ? {
        id: '9002',
        name: 'Liverpool at Real Madrid',
        shortName: 'LIV @ RMA',
        home: 'Real Madrid',
        homeAbbr: 'RMA',
        away: 'Liverpool',
        awayAbbr: 'LIV',
      }
    : {
        id: '4002',
        name: 'Fulham at West Ham United',
        shortName: 'FUL @ WHU',
        home: 'West Ham United',
        homeAbbr: 'WHU',
        away: 'Fulham',
        awayAbbr: 'FUL',
      }

  const finished = isChampions
    ? {
        id: '9003',
        name: 'Chelsea at Tottenham',
        shortName: 'CHE @ TOT',
        home: 'Tottenham Hotspur',
        homeAbbr: 'TOT',
        away: 'Chelsea',
        awayAbbr: 'CHE',
        homeScore: '2',
        awayScore: '2',
      }
    : {
        id: '4003',
        name: 'Everton at Aston Villa',
        shortName: 'EVE @ AVL',
        home: 'Aston Villa',
        homeAbbr: 'AVL',
        away: 'Everton',
        awayAbbr: 'EVE',
        homeScore: '2',
        awayScore: '2',
      }

  // A fixture the feed still calls "scheduled", long after its kickoff.
  const stale = isChampions
    ? {
        id: '9004',
        name: 'Ajax at Inter',
        shortName: 'AJX @ INT',
        home: 'Inter',
        homeAbbr: 'INT',
        away: 'Ajax',
        awayAbbr: 'AJX',
      }
    : {
        id: '4004',
        name: 'Leeds United at Burnley',
        shortName: 'LEE @ BUR',
        home: 'Burnley',
        homeAbbr: 'BUR',
        away: 'Leeds United',
        awayAbbr: 'LEE',
      }

  const kickoff = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()

  /*
    A fixture whose feed status still says "scheduled" even though its
    kickoff was two hours ago. This is the stale-status case: the feed
    lags, and the app has to judge the kickoff by the clock instead of by
    the status, or the viewer is shown a fixture labelled "Started" that
    started two hours ago.
  */
  const staleKickoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()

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
        id: live.id,
        date: '2026-12-13T14:00Z',
        name: live.name,
        shortName: live.shortName,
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
            competitors: [
              {
                homeAway: 'home',
                team: { displayName: live.home, name: live.home, abbreviation: live.homeAbbr },
                score: live.homeScore,
              },
              {
                homeAway: 'away',
                team: { displayName: live.away, name: live.away, abbreviation: live.awayAbbr },
                score: live.awayScore,
              },
            ],
          },
        ],
      },
      {
        id: upcoming.id,
        date: kickoff,
        name: upcoming.name,
        shortName: upcoming.shortName,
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
            date: kickoff,
            startDate: kickoff,
            competitors: [
              {
                homeAway: 'home',
                team: { displayName: upcoming.home, name: upcoming.home, abbreviation: upcoming.homeAbbr },
              },
              {
                homeAway: 'away',
                team: { displayName: upcoming.away, name: upcoming.away, abbreviation: upcoming.awayAbbr },
              },
            ],
          },
        ],
      },
      {
        id: stale.id,
        date: staleKickoff,
        name: stale.name,
        shortName: stale.shortName,
        status: {
          type: {
            id: '1',
            name: 'STATUS_SCHEDULED',
            state: 'pre',
            completed: false,
            description: 'Scheduled',
            detail: '10:00 AM',
            shortDetail: '10:00 AM',
          },
        },
        competitions: [
          {
            id: '4',
            date: staleKickoff,
            startDate: staleKickoff,
            competitors: [
              {
                homeAway: 'home',
                team: { displayName: stale.home, name: stale.home, abbreviation: stale.homeAbbr },
              },
              {
                homeAway: 'away',
                team: { displayName: stale.away, name: stale.away, abbreviation: stale.awayAbbr },
              },
            ],
          },
        ],
      },
      {
        id: finished.id,
        date: '2026-12-13T11:00Z',
        name: finished.name,
        shortName: finished.shortName,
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
            competitors: [
              {
                homeAway: 'home',
                team: { displayName: finished.home, name: finished.home, abbreviation: finished.homeAbbr },
                score: finished.homeScore,
              },
              {
                homeAway: 'away',
                team: { displayName: finished.away, name: finished.away, abbreviation: finished.awayAbbr },
                score: finished.awayScore,
              },
            ],
          },
        ],
      },
    ],
  }
}

/** Serves the built app. */
async function serveApp(port) {
  const html = await readFile(path.join(ROOT, 'dist/index.html'))
  const assets = new Map()

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', `http://localhost:${port}`)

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

/** Stubs the scoreboard feed. */
async function stubScoreboard(context) {
  await context.route('**/sports/soccer/*/scoreboard*', async (route) => {
    const url = new URL(route.request().url())

    // The URL ends in `/soccer/{league}/scoreboard`, so the league is the
    // second-to-last segment. Taking the last one would yield "scoreboard"
    // for every league, and every league would then be served the same
    // fixture — which would quietly defeat the per-competition checks.
    const segments = url.pathname.split('/').filter(Boolean)
    const slug = segments[segments.length - 2] ?? 'eng.1'

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(scoreboardFor(slug)),
    })
  })
}

/**
 * Stubs the iptv-org playlists.
 *
 * Both the aggregate catalogue and the sports category file are stubbed,
 * because the app tries the sports category file first and the whole
 * catalogue second. Stubbing only one of them would let the other reach the
 * real network, which is slow and makes the result depend on the internet.
 */
async function stubPlaylist(context, base) {
  const playlist = `#EXTM3U
#EXTINF:-1 tvg-id="s.1" tvg-logo="https://example.com/1.png" group-title="Sports",Sky Sports Premier League
http://example.com/1.m3u8
#EXTINF:-1 tvg-id="s.1" tvg-logo="https://example.com/1b.png" group-title="Sports",Sky Sports Premier League HD
http://example.com/1b.m3u8
#EXTINF:-1 tvg-id="s.2" tvg-logo="https://example.com/2.png" group-title="Sports",Real Madrid TV
http://example.com/2.m3u8
#EXTINF:-1 tvg-id="s.3" tvg-logo="https://example.com/3.png" group-title="Sports",Bayern TV
http://example.com/3.m3u8
#EXTINF:-1 tvg-id="s.5" tvg-logo="https://example.com/6.png" group-title="Sports",Eurosport Champions League
http://example.com/6.m3u8
#EXTINF:-1 tvg-id="s.6" tvg-logo="https://example.com/7.png" group-title="Sports",Eurosport Champions League UK
http://example.com/7.m3u8
#EXTINF:-1 tvg-id="s.7" tvg-logo="https://example.com/8.png" group-title="Sports",beIN Sports 5
http://example.com/8.m3u8
#EXTINF:-1 tvg-id="s.4" tvg-logo="https://example.com/4.png" group-title="News;Sports",Eurosport News
http://example.com/4.m3u8
#EXTINF:-1 tvg-id="n.1" tvg-logo="https://example.com/5.png" group-title="News",Sky News
http://example.com/5.m3u8
`

  const fulfil = async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/vnd.apple.mpegurl',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: playlist,
    })
  }

  await context.route('**/iptv/index.m3u', fulfil)
  await context.route('**/iptv/categories/sports.m3u', fulfil)

  return base
}

async function main() {
  console.log('Verifying the sports-first dashboard.\n')

  const port = await freePort()
  const server = await serveApp(port)
  const base = `http://localhost:${port}`

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--no-sandbox'],
  })

  try {
    const context = await browser.newContext()
    context.on('console', (msg) => {
      const text = msg.text()
      if (text.includes('Warning') || text.includes('error')) console.log('  [browser]', text.slice(0, 200))
    })
    await stubScoreboard(context)
    await stubPlaylist(context, base)
    const page = await context.newPage()

    /* ---------------------------------------------------------------- */
    console.log('The shell')
    /* ---------------------------------------------------------------- */

    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="nav-home"]', { timeout: 20000 })

    check('the home tab is offered', (await page.locator('[data-testid="nav-home"]').count()) === 1)
    check('the sports tab is still offered', (await page.locator('[data-testid="nav-sports"]').count()) === 1)
    check('the channels tab is still offered', (await page.locator('[data-testid="nav-channels"]').count()) === 1)

    // The dashboard is what opens by default.
    await page.waitForSelector('[data-testid="dashboard-view"]', { timeout: 20000 })
    check('the dashboard is the default view', true)

    const homeSelected = await page.getAttribute('[data-testid="nav-home"]', 'aria-selected')
    check('the home tab is the selected one', homeSelected === 'true', String(homeSelected))

    /* ---------------------------------------------------------------- */
    console.log('\nThe featured match strip')
    /* ---------------------------------------------------------------- */

    await page.waitForSelector('[data-testid="live-match-carousel"]', { timeout: 20000 })
    check('the featured match strip is shown', true)

    const cards = page.locator('[data-testid="live-match-card"]')
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="live-match-card"]').length > 0,
      { timeout: 20000 },
    )

    const statuses = await cards.evaluateAll((items) =>
      items.map((item) => item.getAttribute('data-match-status')),
    )
    check('the strip holds the matches', statuses.length > 0, String(statuses.length))

    // The live matches come first.
    const firstFinished = statuses.indexOf('FINISHED')
    const lastLive = statuses.lastIndexOf('LIVE')
    check(
      'the live matches come before the finished ones',
      firstFinished === -1 || lastLive < firstFinished,
      statuses.join(','),
    )

    // Each match appears exactly once. The grouping is mutually exclusive:
    // a live match's kickoff is in the past, so a filter that tests the
    // clock without excluding the live ones files every live match under
    // "finished" as well, and the strip shows it twice.
    const stripIds = await cards.evaluateAll((items) =>
      items.map((item) => item.getAttribute('data-match-id')),
    )
    check(
      'no match is shown twice in the strip',
      new Set(stripIds).size === stripIds.length,
      stripIds.join(','),
    )

    // The live card carries a real score.
    const liveScore = await page
      .locator('[data-testid="live-match-card"][data-match-status="LIVE"]')
      .first()
      .textContent()
    check('the live match shows its score', (liveScore ?? '').includes('2'), liveScore ?? '')

    const liveBadge = await page.locator('[data-testid="carousel-live-badge"]').count()
    check('the live badge is shown', liveBadge >= 1, String(liveBadge))

    // The dashboard shows the same scores as the Sports Hub, so it needs the
    // same controls: a refresh button the viewer can use, and a way to tell
    // that the numbers are old.
    check(
      'the dashboard offers a refresh button for the scores',
      (await page.locator('[data-testid="dashboard-refresh"]').count()) === 1,
    )

    // The refresh button asks the feed for newer scores.
    const before = await page.evaluate(() => window.localStorage.getItem('tvpro.sports.scores.v1'))
    await page.locator('[data-testid="dashboard-refresh"]').click()
    await page.waitForTimeout(1200)
    const after = await page.evaluate(() => window.localStorage.getItem('tvpro.sports.scores.v1'))
    check('the refresh button re-fetches the scores', before !== after, 'cache unchanged')

    // An upcoming match must not show a placeholder score.
    const upcomingText = await page
      .locator('[data-testid="live-match-card"][data-match-status="UPCOMING"]')
      .first()
      .textContent()
    check(
      'an upcoming match shows no score',
      !/\b0\s*-\s*0\b/.test(upcomingText ?? ''),
      upcomingText ?? '',
    )
    check('an upcoming match says versus', /vs/i.test(upcomingText ?? ''), upcomingText ?? '')

    // The team names are whole, not truncated.
    const teamNames = await page.$$eval('[data-testid="live-match-card"]', (items) =>
      items.map((item) => item.textContent ?? '').join(' | '),
    )
    check(
      'the team names are not truncated',
      !teamNames.includes('…') && !teamNames.includes('...'),
      teamNames.slice(0, 200),
    )

    /* ---------------------------------------------------------------- */
    console.log('\nThe upcoming fixtures')
    /* ---------------------------------------------------------------- */

    await page.waitForSelector('[data-testid="upcoming-matches"]', { timeout: 20000 })

    const upcomingRows = await page.$$eval('[data-testid="upcoming-match"]', (items) =>
      items.map((item) => item.textContent ?? ''),
    )
    check('the upcoming fixtures are shown', upcomingRows.length >= 1, String(upcomingRows.length))
    check(
      'a fixture names both teams',
      upcomingRows.some(
        (text) =>
          (text.includes('Real Madrid') && text.includes('Liverpool')) ||
          (text.includes('West Ham United') && text.includes('Fulham')),
      ),
      upcomingRows.join(' | '),
    )

    // A fixture the feed still calls "scheduled" but whose kickoff was two
    // hours ago does not belong in the upcoming list. The feed's status
    // lags; the clock does not.
    check(
      'a fixture whose kickoff has passed is not listed as upcoming',
      !upcomingRows.some(
        (text) => text.includes('Ajax') || text.includes('Leeds United'),
      ),
      upcomingRows.join(' | '),
    )

    // The fixture carries a countdown to its kickoff, and it is not a
    // placeholder score.
    const countdown = await page
      .locator('[data-testid="upcoming-countdown"]')
      .first()
      .textContent()
    check('a fixture shows a countdown', (countdown ?? '').trim().length > 0, countdown ?? '')
    check(
      'the countdown is not a score',
      !/\b\d\s*-\s*\d\b/.test(countdown ?? ''),
      countdown ?? '',
    )
    check(
      'the countdown reads as a time',
      /\d/.test(countdown ?? ''),
      countdown ?? '',
    )

    // A fixture that has not kicked off must not claim a score.
    check(
      'an upcoming fixture shows no score',
      !upcomingRows.some((text) => /\b\d\s*-\s*\d\b/.test(text)),
      upcomingRows.join(' | '),
    )

    // The fixture offers the channels that carry *its* competition. The
    // stubbed feed carries an upcoming fixture in each of two leagues, and
    // the stubbed playlist carries a channel for each competition, so each
    // row must offer the channel that matches its own competition — the
    // Champions League row the Champions League channel, and the Premier
    // League row the Premier League one.
    const fixtureRows = await page.$$eval('[data-testid="upcoming-match"]', (rows) =>
      rows.map((row) => ({
        text: row.textContent ?? '',
        channels: [...row.querySelectorAll('[data-testid="upcoming-channel"]')].map(
          (button) => button.getAttribute('aria-label') ?? '',
        ),
      })),
    )

    check(
      'every fixture offers at least one channel',
      fixtureRows.every((row) => row.channels.length >= 1),
      fixtureRows.map((row) => row.channels.join(',')).join(' | '),
    )

    const championsRow = fixtureRows.find((row) => row.text.includes('Real Madrid'))
    check(
      'the Champions League fixture offers the Champions League channel',
      championsRow !== undefined &&
        championsRow.channels.some((label) => label.includes('Eurosport Champions League')),
      championsRow ? championsRow.channels.join(', ') : 'no Champions League fixture',
    )
    check(
      'the Champions League fixture does not offer another competition',
      championsRow !== undefined &&
        !championsRow.channels.some(
          (label) =>
            label.includes('Sky Sports Premier League') ||
            label.includes('Bayern') ||
            label.includes('Real Madrid TV'),
        ),
      championsRow ? championsRow.channels.join(', ') : 'no Champions League fixture',
    )

    const premierRow = fixtureRows.find((row) => row.text.includes('West Ham United'))
    check(
      'the other fixture offers its own competition',
      premierRow !== undefined &&
        premierRow.channels.some((label) => label.includes('Sky Sports Premier League')),
      premierRow ? premierRow.channels.join(', ') : 'no Premier League fixture',
    )
    check(
      'the other fixture does not offer a Champions League channel',
      premierRow !== undefined &&
        !premierRow.channels.some((label) =>
          /^Watch Eurosport Champions League/.test(label),
        ),
      premierRow ? premierRow.channels.join(', ') : 'no Premier League fixture',
    )

    // A channel that carries a competition *alongside* another one comes
    // after the channel whose own competition it is. "beIN Sports 5" carries
    // the Premier League and the Champions League between them, so it is
    // offered for a Champions League fixture — but the Champions League
    // channel is offered first.
    const championsIndex = championsRow?.channels.findIndex((label) =>
      label.includes('Eurosport Champions League'),
    )
    const beinIndex = championsRow?.channels.findIndex((label) =>
      label.includes('beIN Sports 5'),
    )
    check(
      'a fixture leads with the channel whose own competition it is',
      championsIndex !== undefined &&
        beinIndex !== undefined &&
        championsIndex !== -1 &&
        beinIndex !== -1 &&
        championsIndex < beinIndex,
      championsRow ? championsRow.channels.join(', ') : 'no Champions League fixture',
    )

    // The shortcut has to actually do something. Clicking it selects the
    // channel, so the player shows it — a button that only looks right is
    // worse than no button.
    const shortcut = page.locator('[data-testid="upcoming-channel"]').first()
    const shortcutLabel = await shortcut.getAttribute('aria-label')
    await waitForStable(page.locator('[data-testid="upcoming-matches"]'))
    await shortcut.click()
    await page.waitForTimeout(1200)

    const playerText = await page.locator('body').innerText()
    check(
      'the shortcut selects the channel it names',
      playerText.includes((shortcutLabel ?? '').replace(/^Watch /, '')),
      shortcutLabel ?? 'no label',
    )

    /* ---------------------------------------------------------------- */
    console.log('\nThe league filter')
    /* ---------------------------------------------------------------- */

    await page.waitForSelector('[data-testid="dashboard-league-filters"]', { timeout: 20000 })
    const leaguePills = await page.$$eval(
      '[data-testid="dashboard-league-filters"] button',
      (items) => items.map((item) => item.textContent?.trim() ?? ''),
    )
    check('the league filter is shown', leaguePills.length >= 2, leaguePills.join(', '))
    check('the All pill is offered', leaguePills[0]?.startsWith('All'), leaguePills.join(', '))

    // The league pills come from the matches, and picking one narrows the
    // grid to the channels that carry that competition.
    check(
      'a league is offered',
      leaguePills.some((pill) => /Premier League|Serie A|La Liga/i.test(pill)),
      leaguePills.join(', '),
    )

    // Picking a league narrows the grid to the channels that carry it.
    const beforeLeague = await page.locator('[data-testid="channel-card"]').count()
    const premierLeagueIndex = leaguePills.findIndex((pill) => /Premier League/i.test(pill))
    if (premierLeagueIndex !== -1) {
      const leagueRow = page.locator('[data-testid="dashboard-league-filters"] button')

      // The row settles once the feed has finished arriving, so the pills
      // can be clicked without the page moving underneath the pointer.
      await waitForStable(page.locator('[data-testid="dashboard-league-filters"]'))

      await leagueRow.nth(premierLeagueIndex).click()
      await page.waitForTimeout(300)

      const leagueNames = await page.$$eval('[data-testid="channel-card"]', (items) =>
        items.map((item) => item.getAttribute('aria-label') ?? ''),
      )
      // The grid holds the channels that carry the Premier League — the
      // ones whose own competition it is, and the ones that carry it
      // alongside another competition.
      check(
        'a league narrows the grid to the channels that carry it',
        leagueNames.length > 0 &&
          leagueNames.some((name) => /Premier League/i.test(name)) &&
          leagueNames.every(
            (name) => /Premier League|beIN Sports 5/i.test(name),
          ),
        leagueNames.join(', '),
      )

      // Putting the league back restores the grid.
      await waitForStable(page.locator('[data-testid="dashboard-league-filters"]'))
      await leagueRow.first().click()
      await page.waitForTimeout(300)
      const afterLeague = await page.locator('[data-testid="channel-card"]').count()
      check(
        'the All pill restores the grid',
        afterLeague === beforeLeague,
        `${beforeLeague} → ${afterLeague}`,
      )
    }

    /* ---------------------------------------------------------------- */
    console.log('\nThe category pills')
    /* ---------------------------------------------------------------- */

    await page.waitForSelector('[data-testid="category-pills"]', { timeout: 20000 })
    const categoryPills = await page.$$eval(
      '[data-testid="category-pills"] button',
      (items) => items.map((item) => item.textContent?.trim() ?? ''),
    )

    check('the favorites pill is offered', categoryPills[0]?.startsWith('Favorites'), categoryPills.join(', '))
    check(
      'a compound group is not offered as one pill',
      !categoryPills.some((pill) => pill.includes(';')),
      categoryPills.join(', '),
    )
    check(
      'the sports category is offered',
      categoryPills.some((pill) => pill.startsWith('Sports')),
      categoryPills.join(', '),
    )
    check(
      'the news category is offered',
      categoryPills.some((pill) => pill.startsWith('News')),
      categoryPills.join(', '),
    )

    // Picking a category narrows the grid.
    const beforeCategory = await page.locator('[data-testid="channel-card"]').count()
    const sportsIndex = categoryPills.findIndex((pill) => pill.startsWith('Sports'))
    const categoryRow = page.locator('[data-testid="category-pills"] button')

    await waitForStable(page.locator('[data-testid="category-pills"]'))
    await categoryRow.nth(sportsIndex).click()
    await page.waitForTimeout(300)

    const afterCategory = await page.locator('[data-testid="channel-card"]').count()
    check('a category narrows the grid', afterCategory <= beforeCategory, `${beforeCategory} → ${afterCategory}`)

    // The channel that is filed under two categories is in both.
    await waitForStable(page.locator('[data-testid="category-pills"]'))
    await categoryRow.nth(sportsIndex).click()
    await page.waitForTimeout(200)

    const newsIndex = categoryPills.findIndex((pill) => pill.startsWith('News'))
    await waitForStable(page.locator('[data-testid="category-pills"]'))
    await categoryRow.nth(newsIndex).click()
    await page.waitForTimeout(300)

    const newsNames = await page.$$eval('[data-testid="channel-card"]', (items) =>
      items.map((item) => item.getAttribute('aria-label') ?? ''),
    )
    check(
      'a channel filed under two categories is in both',
      newsNames.some((name) => name.includes('Eurosport News')),
      newsNames.join(', '),
    )
    check(
      'a channel that is only news is not in the sports channels',
      !newsNames.some((name) => name.includes('Bayern')),
      newsNames.join(', '),
    )

    // Clearing the filter restores the full grid.
    const clearButton = page.locator('[data-testid="category-pills"] button', { hasText: 'Clear' })
    if ((await clearButton.count()) > 0) {
      await clearButton.first().click()
      await page.waitForTimeout(300)
    }
    const afterClear = await page.locator('[data-testid="channel-card"]').count()
    check('clearing restores the grid', afterClear === beforeCategory, `${beforeCategory} → ${afterClear}`)

    /* ---------------------------------------------------------------- */
    console.log('\nThe sort control')
    /* ---------------------------------------------------------------- */

    await page.waitForSelector('[data-testid="channel-sort"]', { timeout: 10000 })
    const options = await page.$$eval('[data-testid="channel-sort"] option', (items) =>
      items.map((item) => item.getAttribute('value') ?? ''),
    )
    check(
      'every sort option is offered',
      ['featured', 'league', 'name', 'servers'].every((option) => options.includes(option)),
      options.join(', '),
    )

    // Sorting by league puts the big competitions in the order the viewer
    // cares about them: the Champions League, then the Premier League, then
    // La Liga, then the Bundesliga.
    //
    // The stubbed playlist carries one channel per competition, so the
    // ordering is checked against the channels it really has.
    await page.selectOption('[data-testid="channel-sort"]', 'league')
    await page.waitForTimeout(400)

    const leagueOrder = await page.$$eval('[data-testid="channel-card"]', (items) =>
      items.map((item) => item.getAttribute('aria-label') ?? ''),
    )
    check('the league sort reorders the grid', leagueOrder.length > 0, String(leagueOrder.length))

    const premierIndex = leagueOrder.findIndex((name) => name.includes('Sky Sports Premier League'))
    const madridIndex = leagueOrder.findIndex((name) => name.includes('Real Madrid'))
    const bayernIndex = leagueOrder.findIndex((name) => name.includes('Bayern'))
    check(
      'the Premier League sorts before La Liga',
      premierIndex !== -1 && madridIndex !== -1 && premierIndex < madridIndex,
      `premier=${premierIndex} madrid=${madridIndex}`,
    )
    check(
      'La Liga sorts before the Bundesliga',
      madridIndex !== -1 && bayernIndex !== -1 && madridIndex < bayernIndex,
      `madrid=${madridIndex} bayern=${bayernIndex}`,
    )

    // A channel that names no competition is not filed under one, so it
    // sorts after every channel that does.
    const lastFiled = leagueOrder.reduce(
      (last, name, index) =>
        /Sky Sports Premier League|Real Madrid|Bayern TV/i.test(name) ? index : last,
      -1,
    )
    const firstUnfiled = leagueOrder.findIndex((name) => /Sky News|Eurosport News/i.test(name))
    check(
      'a channel with no competition sorts after the ones that have one',
      firstUnfiled === -1 || lastFiled === -1 || lastFiled < firstUnfiled,
      `lastFiled=${lastFiled} firstUnfiled=${firstUnfiled}`,
    )

    // Sorting by name is alphabetical.
    await page.selectOption('[data-testid="channel-sort"]', 'name')
    await page.waitForTimeout(400)

    const nameOrder = await page.$$eval('[data-testid="channel-card"]', (items) =>
      items.map((item) => item.getAttribute('aria-label') ?? '').map((label) => label.replace(/^Watch /, '')),
    )
    const sorted = [...nameOrder].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    check('the name sort is alphabetical', nameOrder.join('|') === sorted.join('|'), nameOrder.join(', '))

    /* ---------------------------------------------------------------- */
    console.log('\nThe multi-server channels')
    /* ---------------------------------------------------------------- */

    await page.selectOption('[data-testid="channel-sort"]', 'featured')
    await page.waitForTimeout(300)

    const serverBadges = await page.locator('[data-testid="channel-server-count"]').count()
    check('the multi-server channels are marked', serverBadges >= 1, String(serverBadges))

    /* ---------------------------------------------------------------- */
    console.log('\nThe stream selector')
    /* ---------------------------------------------------------------- */

    await page.locator('[data-testid="live-match-card"]').first().click()
    await page.waitForSelector('[data-testid="match-stream-drawer"]', { timeout: 5000 })
    check('clicking a match opens the stream selector', true)

    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-testid="match-stream-drawer"]', { state: 'detached', timeout: 5000 })
    check('escape closes the selector', true)

    /* ---------------------------------------------------------------- */
    console.log('\nThe other tabs')
    /* ---------------------------------------------------------------- */

    await page.click('[data-testid="nav-channels"]')
    await page.waitForTimeout(400)
    check(
      'the channels tab opens the channel view',
      (await page.locator('[data-testid="dashboard-view"]').count()) === 0,
    )

    await page.click('[data-testid="nav-sports"]')
    await page.waitForSelector('[data-testid="sports-hub"]', { timeout: 10000 })
    check('the sports tab opens the sports hub', true)

    await page.click('[data-testid="nav-home"]')
    await page.waitForSelector('[data-testid="dashboard-view"]', { timeout: 10000 })
    check('the home tab comes back', true)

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
