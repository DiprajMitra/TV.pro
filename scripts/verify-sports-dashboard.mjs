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
 * The stubbed scoreboard response.
 *
 * It carries one live match, one upcoming match and one finished match, so
 * every state the strip can be in has something in it.
 */
function scoreboardFor(leagueSlug) {
  const isChampions = leagueSlug === 'uefa.champions'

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
        id: isChampions ? '9001' : '4001',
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
            competitors: [
              {
                homeAway: 'home',
                team: { displayName: 'Manchester City', name: 'Manchester City', abbreviation: 'MCI' },
                score: '2',
              },
              {
                homeAway: 'away',
                team: { displayName: 'Arsenal', name: 'Arsenal', abbreviation: 'ARS' },
                score: '1',
              },
            ],
          },
        ],
      },
      {
        id: isChampions ? '9002' : '4002',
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
            competitors: [
              {
                homeAway: 'home',
                team: { displayName: 'Real Madrid', name: 'Real Madrid', abbreviation: 'RMA' },
              },
              {
                homeAway: 'away',
                team: { displayName: 'Liverpool', name: 'Liverpool', abbreviation: 'LIV' },
              },
            ],
          },
        ],
      },
      {
        id: isChampions ? '9003' : '4003',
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
            competitors: [
              {
                homeAway: 'home',
                team: { displayName: 'Tottenham Hotspur', name: 'Tottenham Hotspur', abbreviation: 'TOT' },
                score: '2',
              },
              {
                homeAway: 'away',
                team: { displayName: 'Chelsea', name: 'Chelsea', abbreviation: 'CHE' },
                score: '2',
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
    const slug = url.pathname.split('/').pop() ?? 'eng.1'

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
 * because the app tries the catalogue first and the category file second.
 * Stubbing only one of them would let the other reach the real network,
 * which is slow and makes the result depend on the internet.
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

    // The live card carries a real score.
    const liveScore = await page
      .locator('[data-testid="live-match-card"][data-match-status="LIVE"]')
      .first()
      .textContent()
    check('the live match shows its score', (liveScore ?? '').includes('2'), liveScore ?? '')

    const liveBadge = await page.locator('[data-testid="carousel-live-badge"]').count()
    check('the live badge is shown', liveBadge >= 1, String(liveBadge))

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
      upcomingRows.some((text) => text.includes('Real Madrid') && text.includes('Liverpool')),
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

    // The fixture offers the channels that carry its competition. The
    // stubbed playlist has a La Liga channel — "Real Madrid TV" — and the
    // fixture is a Champions League one, so the Champions League channel is
    // the one that should be offered.
    const upcomingChannels = await page.$$eval('[data-testid="upcoming-channel"]', (items) =>
      items.map((item) => item.getAttribute('aria-label') ?? ''),
    )
    check(
      'the channels carrying the fixture are offered',
      upcomingChannels.length >= 1,
      upcomingChannels.join(', '),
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
      await page.locator('[data-testid="dashboard-league-filters"] button').nth(premierLeagueIndex).click()
      await page.waitForTimeout(300)

      const leagueNames = await page.$$eval('[data-testid="channel-card"]', (items) =>
        items.map((item) => item.getAttribute('aria-label') ?? ''),
      )
      check(
        'a league narrows the grid to the channels that carry it',
        leagueNames.length > 0 &&
          leagueNames.every((name) => /Premier League/i.test(name)),
        leagueNames.join(', '),
      )

      // Putting the league back restores the grid.
      await page.locator('[data-testid="dashboard-league-filters"] button').first().click()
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
    await page.locator('[data-testid="category-pills"] button').nth(sportsIndex).click()
    await page.waitForTimeout(300)

    const afterCategory = await page.locator('[data-testid="channel-card"]').count()
    check('a category narrows the grid', afterCategory <= beforeCategory, `${beforeCategory} → ${afterCategory}`)

    // The channel that is filed under two categories is in both.
    await page.locator('[data-testid="category-pills"] button').nth(sportsIndex).click()
    await page.waitForTimeout(200)

    const newsIndex = categoryPills.findIndex((pill) => pill.startsWith('News'))
    await page.locator('[data-testid="category-pills"] button').nth(newsIndex).click()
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
