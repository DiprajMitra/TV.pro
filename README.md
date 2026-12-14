# TV.Pro — IPTV / M3U Playlist Player

A modern, responsive web-based IPTV player. Paste a playlist URL or drop in a
local `.m3u` file, then browse, search and watch live streams in the browser.
Several playlists can be saved and switched between, and each one can carry an
XMLTV programme guide.

A hidden **admin dashboard** at `/admin` curates playlists and standalone match
links for every visitor of the player.

## The Android app

The same product, ported to a native app — Jetpack Compose, Media3 ExoPlayer
and the same shared store, so the admin's curated playlists reach the phone
without any setup and without an account.

```bash
cd android
./build.sh assembleDebug      # app/build/outputs/apk/debug/app-debug.apk
./build.sh testDebugUnitTest  # the unit tests
./build.sh assembleRelease    # app/build/outputs/apk/release/app-release.apk
```

The two ports share their data, so the rules that had to stay identical are
the storage keys, the channel ids, the competition keys and the proxy
wrapping. [`android/README.md`](android/README.md) explains each of them and
documents the one deliberate difference: the web app picks a channel as soon
as the catalogue loads, while the app only *selects* it and starts the player
when the viewer asks.

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:5173 and click **Playlists → Load demo playlist** to try it
immediately. The same dialog manages the playlists you save — and each one can
carry an XMLTV programme guide.

| Script              | Purpose                        |
| ------------------- | ------------------------------ |
| `npm run dev`       | Start the Vite dev server      |
| `npm run build`     | Typecheck + production build  |
| `npm run preview`   | Serve the production build     |
| `npm run typecheck` | TypeScript only, no emit       |
| `npm run verify`    | Build, then run the end-to-end checks in a headless browser |
| `npm run verify:proxy` | Build, then check the proxy endpoints in headless Chromium |
| `npm run verify:epg` | Build, then check the playlist manager and the XMLTV guide |
| `npm run verify:admin` | Build, then check the admin dashboard in headless Chromium |
| `npm run verify:admin-curated` | Build, then check that the admin's playlists reach a visitor's sidebar |
| `npm run verify:sports` | Build, then check the Sports Hub and the admin sports config |
| `npm run verify:sports-dashboard` | Build, then check the sports-first dashboard |
| `npm run verify:sports-feed` | Check the score feed's state semantics in plain Node |
| `npm run verify:sports-playlist` | Check the sports playlist in plain Node |
| `npm run verify:channel-sort` | Check the channel ordering in plain Node |
| `npm run verify:player` | Build, then check the player's playback and error paths |
| `npm run verify:stream-status` | Check the stream status probe in plain Node |
| `npm run verify:feed` | Build, then check the app against the **real** public score feed |
| `npm run verify:spa` | Build, then check the SPA routing rules and the deep links |
| `npm run verify:search` | Check the channel search in plain Node |
| `npm run verify:pwa` | Build, then check the installable app and the viewing conveniences |
| `npm run verify:worker` | Check the Cloudflare Worker in plain Node |
| `npm run verify:xmltv` | Check the XMLTV parser in plain Node |
| `npm run verify:latency` | Check the live-edge math in plain Node |
| `npm run verify:competitions` | Check the competition registry and the curated regional map |
| `npm run verify:deployment` | Check the **live** site and the **live** worker over the network |
| `npm run live:serve` | Serve a synthetic live HLS stream on port 8788 |

### Environment variables

| Variable | Purpose |
| --- | --- |
| `VITE_ADMIN_PASSWORD` | The password that unlocks `/admin`. When it is unset the dashboard stays **locked** — an unset variable never means "no password required". |
| `VITE_ADMIN_SYNC_ENDPOINT` | The base URL of the worker that holds the shared store. When it is set, every visitor reads the published dataset from there, so a curated list reaches any device. |

```bash
VITE_ADMIN_PASSWORD=your-password npm run build
```

## Tech stack

- **React 18** + **TypeScript** + **Vite 5**
- **Tailwind CSS 3** — dark-mode-first, cinema palette
- **lucide-react** — icon set (no emoji used as icons)
- **hls.js** — HLS playback, loaded on demand only when an `.m3u8` stream plays
- **Pathname routing** — hand-rolled in `src/router.tsx`. The app has two
  routes, so a routing library would be a dependency bought for one
  conditional; this matches the house style of hand-rolled parsers and keeps
  the runtime dependencies at four.

## Project structure

```
.
├── worker.js                 # Cloudflare Worker — CORS proxy + shared store
├── wrangler.toml             # Wrangler config for the Worker
├── public/
│   ├── _redirects                # SPA rewrite rule, copied into dist/
│   └── favicon.svg
├── scripts/
│   ├── live-server.mjs           # Synthetic live HLS server (verification)
│   ├── verify-live-latency.mjs   # Live-edge math, checked in plain Node
│   ├── verify-m3u-parser.mjs     # M3U parser, checked in plain Node
│   ├── verify-xmltv.mjs          # XMLTV parser, checked in plain Node
│   ├── verify.mjs                # End-to-end checks in headless Chromium
│   ├── verify-epg.mjs            # Playlist manager + XMLTV guide checks
│   ├── verify-admin.mjs          # Admin dashboard checks in headless Chromium
│   ├── verify-admin-curated.mjs  # Curated playlists reaching a visitor's sidebar
│   ├── verify-live-feed.mjs      # The real public score feed, end to end
│   ├── verify-spa-redirects.mjs  # SPA routing rules and the deep links
│   ├── verify-sports.mjs         # Sports Hub + admin sports config checks
│   ├── verify-sports-dashboard.mjs # The sports-first home, end to end
│   ├── verify-servers.mjs        # The multi-server model, checked in plain Node
│   ├── verify-sports-playlist.mjs # The iptv-org sports filter, in plain Node
│   ├── verify-sports-feed.mjs    # The score feed's state semantics, in plain Node
│   ├── verify-channel-sort.mjs   # The channel ordering and category pills
│   ├── verify-competitions.mjs   # The competition registry and the curated map
│   ├── verify-live-deployment.mjs # The live site and the live worker, over the network
│   ├── verify-streams.mjs        # Playlist fetching + playback, end to end
│   ├── verify-player.mjs         # The player's playback and error paths
│   ├── verify-stream-status.mjs  # The stream status probe, in plain Node
│   ├── verify-worker.mjs         # Cloudflare Worker, checked in plain Node
│   ├── verify-worker-manifest.mjs # The worker's manifest handling
│   ├── worker-test-host.mjs      # The seam that lets the worker's upstream be tested
│   └── verify-proxy.mjs          # Proxy endpoint checks in headless Chromium
├── src/
│   ├── components/
│   │   ├── admin/
│   │   │   ├── AdminChannelManager.tsx  # The single-stream / match-links tab
│   │   │   ├── AdminDashboard.tsx        # The dashboard shell: stats, tabs, sync
│   │   │   ├── AdminLogin.tsx            # The password gate
│   │   │   ├── AdminPlaylistManager.tsx  # The playlist tab
│   │   │   ├── AdminSportsSection.tsx    # The sports tab: playlists, channels, match links
│   │   │   ├── AdminStatsCards.tsx       # The top row of stat cards
│   │   │   └── StreamPreviewModal.tsx    # hls.js preview for a single stream
│   │   ├── sports/
│   │   │   ├── LiveMatchCarousel.tsx # The featured match strip at the top of the home
│   │   │   ├── MatchCard.tsx        # One match: teams, score, live minute, countdown
│   │   │   ├── MatchStreamDrawer.tsx # The stream selector for a match
│   │   │   ├── SportsChannelStrip.tsx # The horizontal row of sports channels
│   │   │   ├── SportsHub.tsx        # The Sports view: strips, filters, match groups
│   │   │   └── UpcomingMatches.tsx  # The upcoming fixtures, with channel shortcuts
│   │   ├── CategoryPills.tsx     # The horizontal category strip + favourites
│   │   ├── ChannelCardGrid.tsx   # The dense grid of channel artwork
│   │   ├── ChannelListItem.tsx   # Memoised row: logo, name, group badge, favourite
│   │   ├── ChannelLogo.tsx       # Artwork with a graceful fallback glyph
│   │   ├── ChannelSidebar.tsx    # Search, status controls, category pills, channel list
│   │   ├── DashboardView.tsx     # The Home view: carousel, filters, grid, drawer
│   │   ├── EpgPanel.tsx          # "Now Playing" / "Up Next" strip under the player
│   │   ├── LiveStatus.tsx        # LIVE badge + sync-to-live control
│   │   ├── MiniPlayer.tsx        # Placeholder that holds the player's slot
│   │   ├── PlaylistLoader.tsx    # The playlist manager: Load / Manage tabs
│   │   ├── ProxySwitcher.tsx     # Top-bar dropdown for the active proxy endpoint
│   │   ├── ServerSwitcher.tsx    # The server pills under the player
│   │   ├── SettingsModal.tsx     # Proxy endpoint management
│   │   ├── ShortcutHelp.tsx      # Keyboard shortcut cheat sheet
│   │   └── VideoPlayer.tsx       # hls.js integration + custom controls
│   ├── data/
│   │   └── demoPlaylist.ts       # Built-in demo playlist + starter playlists
│   ├── hooks/
│   │   ├── useAdminContent.ts    # Reads the curated dataset for the player
│   │   ├── useEpg.ts             # Guide fetch, parse, index and now/next lookup
│   │   ├── useKeyboardShortcuts.ts # Global key handling
│   │   ├── usePlaybackFallback.ts # Decides when to escalate direct → proxy
│   │   ├── useSports.ts          # Live scores, 60-second refresh, no playback interruption
│   │   ├── useSportsPlaylist.ts  # Loads the iptv-org sports catalogue
│   │   └── useStreamStatus.ts     # Batched probe state + abort orchestration
│   ├── types/
│   │   ├── admin.ts              # AdminPlaylist, AdminChannel, AdminState, …
│   │   ├── index.ts              # Channel, StreamSource, ParsedPlaylist, …
│   │   └── sports.ts             # SportsMatch, SportsChannel, FeaturedMatchLink, …
│   ├── utils/
│   │   ├── adminStorage.ts       # The admin data layer: local + shared store
│   │   ├── channelSort.ts        # The channel ordering and the category pills
│   │   ├── competitionOverrides.ts # The curated regional map: slot → competition
│   │   ├── competitions.ts       # The canonical registry both sides are mapped onto
│   │   ├── epgSource.ts          # Guide fetching + gzip detection
│   │   ├── liveLatency.ts        # Live-edge threshold and label math
│   │   ├── m3uParser.ts          # #EXTM3U / #EXTINF parser + the multi-server merge
│   │   ├── proxy.ts              # Proxy URL building, unwrapping, playlist fetch
│   │   ├── sportsApi.ts          # ESPN scoreboard fetch + match normalisation
│   │   ├── sportsCache.ts        # localStorage cache for both network feeds
│   │   ├── sportsFormat.ts       # Countdown, kickoff and score formatting
│   │   ├── sportsPlaylist.ts     # The iptv-org sports catalogue filter
│   │   ├── sportsStorage.ts      # The sports data layer (pure, Node-importable)
│   │   ├── storage.ts            # localStorage persistence
│   │   ├── streamStatus.ts       # Concurrent HEAD/GET probe engine
│   │   └── xmltvParser.ts        # XMLTV tag scanner, timestamps, now/next
│   ├── App.tsx                   # Layout, state, playlist loading
│   ├── Root.tsx                  # The router: / → player, /admin → dashboard
│   ├── index.css                 # Tailwind layers + component classes
│   ├── main.tsx
│   └── router.tsx                # Pathname routing + the admin session
├── android/                     # The native port — see android/README.md
│   ├── build.sh                  # The build entry point
│   └── app/src/main/java/tv/pro/player/
│       ├── MainActivity.kt       # The one activity
│       ├── model/                # Channel, SportsMatch, AdminState
│       ├── data/                 # The M3U parser, the search, the feed
│       ├── net/                  # The shared OkHttp client, the proxy rules
│       └── ui/                   # The screen tree, the components, the palette
└── README.md
```

## Features

### The sports-first home

The player opens on **Home** — a dashboard built around the matches that are on
right now, rather than a wall of channel logos. The three views sit in the
header's tab bar: **Home**, **Channels** and **Sports**. On a phone the bar
shows icons only, but it is never hidden — the channels view is unreachable
without it.

#### The featured match strip

The strip runs across the top of the dashboard and holds the matches that
matter, in the order the viewer cares about: **live** first, then **upcoming**,
then **finished**. A strip that led with the finished matches would open on
games that are already over.

Each card is 260px wide and short. The two teams **stack** rather than sit side
by side, because a name truncated to "Totte…" is no name at all, and a score
only appears on a match that has a real one — an upcoming fixture carries a
`0 - 0` placeholder in the feed, and showing it would be a lie.

The strip scrolls horizontally rather than paginating, so a flick of the finger
moves through the fixtures. The arrows are there for a mouse.

#### The league filter

The pills are built from the leagues that actually answered, with the number of
matches in each. A pill that leads to an empty grid is a dead end, so it is not
offered.

Choosing a league **narrows the channel grid** to the channels that carry it.
That works because the league on the pill and the league on the channel are
both mapped onto the same canonical key — see
[why the matches and the channels can meet](#why-the-matches-and-the-channels-can-meet).
Choosing **All** restores the grid.

#### The upcoming fixtures

The strip leads with whatever is on *now*, which is the right lead for a viewer
who wants to watch something. But a viewer who opens a sports app on a Tuesday
afternoon wants to know what is on the weekend — so the fixtures that have not
kicked off yet are also listed, soonest first.

Each fixture is a **row** rather than a card, because the list is long and a
row holds the same information in a third of the height. It carries:

- the competition's abbreviation and a live **countdown** to the kickoff
- both teams, with a crest where the feed has one
- the kickoff time in the viewer's own timezone
- **shortcuts to the channels that carry it** — up to three, so the viewer can
  go from "La Liga on Saturday" straight to the channel that shows it

The countdown is a timer to the kickoff, never a score. A fixture that has not
been played has no score, and showing `0 - 0` would be a claim about a game
that has not happened.

#### The channel grid

The channels below are shown as a dense grid of artwork rather than a list of
rows, because a phone's channel list is a wall of logos the viewer scans rather
than a list they read. The name is still there — a grid without a name is a
guessing game — but it is one line, small, and under the artwork.

A card carries a **server count** when the channel has more than one, and a
dot in the corner of the artwork when its stream status is known.

#### Sorting the channels

The **Sort** control offers four orders:

| Order | What it does |
| --- | --- |
| **Featured** | The curated streams first, then the big competitions, then by name |
| **By league** | The Champions League, then the Premier League, La Liga, Serie A, the Bundesliga, the cups, then everything else |
| **A – Z** | Alphabetical, ignoring case |
| **Most servers** | The channels with the most backup servers first |

A channel's competition is read from five places, in order:

| Where | What it gives |
| --- | --- |
| The admin's `sports-league` tag | The one deliberate statement about the channel, so it always wins |
| The group name | A provider that files a channel under "La Liga" is telling us what it carries |
| The channel's own name | "Sky Sports Premier League", "beIN Sports 2 La Liga", "Eurosport Bundesliga" |
| The club the channel is named after | "Bayern TV" stands for the Bundesliga, "Real Madrid TV" for La Liga |
| The curated regional map | "Eurosport 2 Germany" stands for the Bundesliga |

The club is matched on word boundaries, so "Bayern" matches "Bayern TV" and
"FC Bayern München" but not "Bayernsberg Sport".

#### Why the curated regional map exists

iptv-org publishes **no league metadata at all** — not in the playlist, not in
its API. Its channels are named after the *slot* rather than the competition,
so "beIN Sports 2" and "Eurosport 2" say nothing about what they carry, and
which competition occupies a given slot depends on the country the channel is
broadcast in. "Eurosport 2" carries the Premier League in Poland and the
Bundesliga in Germany.

A global slot-to-competition map would therefore be *factually wrong*, so the
map is regional: it is keyed by the words in the channel's name — the brand
and the country — and it is maintained by hand. Every entry was checked
against the broadcaster's own rights documentation rather than against the slot
number, because several slots are the opposite of what they look like:

- The Premier League in the Arab world is on beIN Sports 1, 2, 4 **and** 5 at
  once, because the rights package covers all 380 matches and four channels
  carry them between them.
- Serie A and the Bundesliga are not on beIN at all — Serie A in the Arab world
  is on stc and the Bundesliga on MBC Shahid.
- Eleven Sports is Polish only. It never had an African operation, and the
  Portuguese one became DAZN in 2024. It does **not** carry the Premier League
  in Poland — CANAL+ holds all 380 matches.
- Polsat Sport carries the Europa League and the Conference League. The
  Premier League and the Ekstraklasa are both CANAL+ in Poland.
- Prima Sport is Romanian, not Italian. Serie A in Italy is on DAZN and Sky.
- Max Sport is Bulgarian; the Brazilian brand of the same name is different.
- T Sports is Bangladeshi, not Turkish.

A rule carries a **list** of competitions rather than one, because a
broadcaster splits one competition across several slots *and* several
competitions across one slot. The first entry is the channel's own
competition — which is what the sort uses — and the rest are what it also
carries. So a beIN Sports 2 channel is offered for a Premier League match
*and* for a La Liga match.

The map is a floor, not a ceiling. The admin's own tag still beats everything
in it, because a deliberate statement from the person running the app outranks
a general rule.

On the live catalogue the grid can therefore be sorted by league and the
Champions League channels come first — the Arena Premium channels, beIN
Sports 6, the Digi Sport and Prima Sport slots — followed by the Premier
League, Serie A, La Liga and the Bundesliga.

#### Why the matches and the channels can meet

The score feed calls the Premier League `eng.1` and a channel says "Premier
League". Nothing joins those two, so both sides are mapped onto one
**canonical key** — `premier-league` — and the key is what everything
downstream compares. That is what lets a match card offer the channels that
carry it, and what lets the league pill narrow the grid.

A channel that says nothing about its competition is never evidence that it
carries a given one, so an unfiled channel is not offered for a match.

#### The category pills

The categories are the individual names, split on the separator. A provider's
group can name several categories at once — iptv-org writes
"Culture;Entertainment;Sports;Travel" for a channel that fits all four — and
offering that whole string as a pill of its own would put a dozen
near-identical, unreadable pills on the strip.

So the categories are split, and a channel is filed under each of them. A
viewer looking for "Sports" gets every sports channel, whether the provider
filed it under "Sports" alone or under four categories at once. The categories
are ordered by size, and the featured group is pinned to the top whatever its
size, because that is where the live matches are.

### The iptv-org sports catalogue

The app loads the [iptv-org](https://github.com/iptv-org/iptv) catalogue
automatically and keeps only its sports channels.

iptv-org publishes **both** an aggregate catalogue and a per-category file:

| File | Size | What it holds |
| --- | --- | --- |
| `categories/sports.m3u` | ~127 KB | The 513 sports channels on their own |
| `index.m3u` | ~2.6 MB | Every category — around 11,400 entries |

The **sports category file is the default**, because this is a sports-first
app and the file is a twentieth of the size for exactly the same 513 sports
channels. The aggregate file is the fallback: it holds the same sports
channels plus every other category, so a viewer who wants the news and
entertainment channels as well still gets their lineup when the sports file
is unreachable. It is also offered on its own in the starter playlists.

The catalogue is loaded **for every visitor**, including one who has a
playlist of their own. The sport is the point of the app: the upcoming
fixtures name the channels that carry them, and those channels have to be in
the list for the shortcut to mean anything. The auto-loaded channels are
namespaced, so they cannot collide with the viewer's own.

The sports channels are found by filtering the playlist by its
`group-title`. Two details the filter is careful about:

- A channel filed under **several** categories — "News;Sports" — is kept, and
  it is filed under *each* of them.
- An entry whose URL is **not an HTTP stream** is dropped. The aggregate file
  carries the occasional `srt://` feed, which is a subtitle protocol rather
  than a video one, and a card offering a stream the player cannot open is
  worse than no card.

The playlist arrives through the CORS proxy when the proxy mode asks for it,
because the aggregate file is around 2.6 MB and fetching all of it on a
visitor's phone to show five hundred sports channels is wasteful.

The catalogue is **cached** in `localStorage` for a day, so a reload does not
download the file again. The cache is what makes the auto-load feel instant on
the second visit.

### Multi-server channels

A channel is not tied to one URL. It holds an array of `StreamSource` objects
— "Server 1 (HD)", "Server 2 (SD)", "Server 3 (Backup)" — each with its own
URL, an optional proxy mode, and an optional referer and headers.

The parser builds this list itself: when two entries in a playlist carry the
same name once their decorations ("HD", "SD", "4K", "Backup") are stripped,
they become one channel with two servers rather than two channels. A curated
channel that already has a server list is never merged away.

The player plays the **first** source directly. When it fails — a CORS
error, a network error, a timeout — the player falls back to the CORS proxy
and then to the next server in the list. A source may pin its own proxy mode,
which the player honours in preference to the global setting.

The **server switcher** sits under the player as a row of pills. A channel
with only one server is not offered a choice, so the switcher does not appear.

### Admin dashboard (`/admin`)

A hidden dashboard for curating the content every visitor of the player sees.
**Nothing in the player UI links to it** — no icon, no button, no menu item.
The only way in is to type the path.

#### Routing and access

| Path | What renders |
| --- | --- |
| `/` | The player |
| `/admin` | The login screen, or the dashboard once signed in |

The password is checked against `VITE_ADMIN_PASSWORD` and the session is kept
in `sessionStorage`, so it ends when the tab closes. A **Logout** button clears
it immediately. When the variable is unset the dashboard stays locked and says
so — an unset password never means "no password required".

> The password is inlined into the JavaScript bundle, so this is a **UI gate,
> not a secret**. It keeps a casual visitor out of the dashboard; it does not
> stop someone who reads the source. For a real secret, put the check behind
> the server (the worker's shared store already takes a bearer token for
> writes) and drop the client-side check.

#### What the dashboard holds

**Curated playlists** — a name, an `.m3u` URL, a default proxy mode
(`Auto` / `Cloudflare Proxy` / `Direct`), and a published/hidden toggle. They
can be added, edited, reordered, hidden and deleted.

A **Preview / Parse Check** button fetches the playlist and reports how many
channels were detected *before* it is saved, so a dead URL is caught at the
point it is entered rather than by a viewer later.

**Custom channels** — a standalone `.m3u8` link for a live match or a channel
that has no playlist: title, stream URL, category ("Football", "BDIX"), logo
URL, and a pinned toggle. A **Test Stream** button opens a small hls.js
preview so the link can be verified before it is published.

**Sports configuration** — the sports playlists, the hand-added sports
channels and the featured match links, described under
[Sports Hub](#sports-hub) below.

#### Stats cards

| Card | Shows |
| --- | --- |
| **Active playlists** | How many curated playlists are published, and how many are hidden |
| **Custom channels** | How many pinned streams there are, and how many are unpinned |
| **Proxy health** | Whether `tv-pro.dipraj-mitra123.workers.dev` is reachable, and how long it took |
| **Player** | An **Open live player** button, which opens `/` in a new tab |

#### Export and import

**Export JSON** downloads the whole dataset as a file; **Import JSON** restores
one. An import *replaces* the dataset rather than merging with it — a restore
is a restore, and merging would make it impossible to remove an entry by
restoring an older backup.

#### Local and shared storage

The dataset lives in `localStorage` by default, so the dashboard works out of
the box with no server at all.

It can also be **published to a shared store** — the Cloudflare Worker's KV
namespace — so a curated list reaches every visitor on any device:

- **Publish** pushes the dataset to the worker. It needs the admin **token**.
- **Pull** fetches the published dataset and adopts it, which is how a second
  device picks up what the first one published.
- The **endpoint** and the **token** are both stored in `localStorage`, so they
  survive the tab being closed. The token's scope is "write to the shared
  store of this one worker"; the admin password is already remembered the same
  way.
- The card says plainly which state the content is in — **only on this device**
  before the store is configured, **not published yet** once it is configured
  but nothing has been sent, and **published** afterwards. A dashboard that
  cannot publish looks exactly like one that has, and the difference is whether
  any visitor sees the playlists at all.

The worker serves the dataset at `/api/admin/state`:

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/api/admin/state` | none — the player reads it for every visitor |
| `PUT` | `/api/admin/state` | `Authorization: Bearer <ADMIN_TOKEN>` |

#### Reaching the store from every device

The player on another device has no session to read the endpoint from, so the
endpoint has to come from the build. `VITE_ADMIN_SYNC_ENDPOINT` is that
mechanism, and **without it the published store is unreachable for every
visitor** — they fall back to their own empty `localStorage`.

```bash
VITE_ADMIN_SYNC_ENDPOINT=https://tv-pro.dipraj-mitra123.workers.dev \
  npm run build
```

A device that has visited the dashboard once has the endpoint in
`localStorage` too, which is how the second device in the workflow above picks
it up without a rebuild.

An **empty** store does not shadow a device's own dataset. "Nothing has been
published yet" and "the published content is empty" are different things, and
conflating them would hide the admin's playlists from the very device that is
about to publish them — the moment the endpoint is configured, the store is
read, and an empty one would win.

#### What the player does with it

- Every **published** curated playlist is fetched automatically and its
  channels are added to the list. Their ids are namespaced by the playlist, so
  two providers using the same `tvg-id` cannot collide.
- A **sports** playlist is a playlist like any other: its channels join the
  sidebar as well as the Sports Hub, filed under the **Sports** group so they
  are one click away rather than mixed into every category.
- The fetch is **proxy-aware**. The direct request is tried first and the proxy
  is the fallback, so a provider that sends no `Access-Control-Allow-Origin`
  still loads instead of silently yielding nothing. A playlist pinned to
  **Proxy** is always fetched through the proxy, even when the provider would
  have allowed a direct request.
- A playlist that fails to load is **reported** in the sidebar rather than
  dropped: "no channels" and "the provider is down" look identical otherwise.
- Every **pinned** custom channel is added to the top of the sidebar, under a
  **Featured / Live Matches** group. A live match that is on right now is worth
  more than two thousand catalogue entries.
- The viewer's own **Add temporary URL** option is untouched — the curated
  content adds to the list, it does not replace it.

### Sports Hub

A second view in the player, next to **All Channels**, that shows live football
scores and the fixtures around them, with one click from a match card to a
stream.

#### The admin side (`/admin` → Sports)

The dashboard carries a **Sports** tab, stored in the same dataset as the rest
of the configuration and published to the shared store the same way.

- **Sports playlists** — designate one or more M3U playlists as sports
  sources. Each has a name, a URL and a proxy mode, and the admin can preview
  it before saving to see how many channels it yields.
- **Sports channels** — add individual channels by hand, with a title, stream
  URL, logo, sport and league tags, and a proxy mode of **Auto** / **Proxy** /
  **Direct**. The mode follows the same meaning as everywhere else in the app:
  auto lets the player decide, proxy forces the CORS proxy, direct forbids it.
- **Featured match links** — attach specific `.m3u8` URLs to a match, each with
  a label ("Server 1 - HD", "Server 2 - BDIX") and its own proxy mode. The
  match picker is populated from the live feed, and matches that have left the
  feed but still have servers attached stay selectable so a link is never
  orphaned.
- **Show all Sports M3U channels on match cards** — the fallback toggle. When
  a match has no attached servers, the viewer is offered the whole sports
  lineup instead of an empty drawer.

The sports configuration is additive: a dataset written before this feature
existed loads as an empty sports configuration rather than an error.

#### The scores

The scores come from ESPN's public soccer scoreboard, which needs no API key
and sends `Access-Control-Allow-Origin: *` — so the browser reads it directly.

| Competition | Slug |
| --- | --- |
| Premier League | `eng.1` |
| Champions League | `uefa.champions` |
| Europa League | `uefa.europa` |
| Conference League | `uefa.europa.conf` |
| La Liga | `esp.1` |
| Copa del Rey | `esp.copa_del_rey` |
| Serie A | `ita.1` |
| Coppa Italia | `ita.coppa_italia` |
| Bundesliga | `ger.1` |
| DFB-Pokal | `ger.dfb_pokal` |
| Ligue 1 | `fra.1` |
| Primeira Liga | `por.1` |
| FA Cup | `eng.fa` |
| EFL Championship | `eng.2` |
| Scottish Premiership | `sco.1` |
| Danish Superliga | `den.1` |
| Libertadores | `conmebol.libertadores` |
| Copa Sudamericana | `conmebol.sudamericana` |

Two competitions are tracked by channel name only — the **Polish Ekstraklasa**
and the **Serbian SuperLiga** — because ESPN's own league index does not cover
either of them. They still appear in the app as long as a channel carries
them; they simply never have a fixture card.

**The list is derived, not written.** The feed's leagues come from the same
registry the channel matching uses, so a competition the app knows about can
never lack a slug. A hand-written list and a registry of twenty competitions
drift apart — fourteen slugs were once never requested at all, and three were
wrong enough to return HTTP 400.

Three details the normalisation is careful about:

- The **minute is the feed's own wording**, kept verbatim — `67'`, `HT`, `FT`.
  A half-time break is not rewritten as `45'`.
- A **missing score is `null`, not `0`**, so a match that has not kicked off
  never renders as `0 - 0`.
- The **window is yesterday through two days ahead**, not just today. The
  feed's default is "today", which would drop an evening fixture that kicks off
  past midnight.

**The window is split by how fast it changes.** Today and yesterday are polled
every 60 seconds — a goal changes today's score, and yesterday is included
because a match that kicked off at 23:50 is still being played at 00:10. The
two days ahead are fetched once per session and again only when the calendar
day rolls over: a fixture three days out changes when a club reschedules it,
once at most, a day. Polling the future window every minute was half the
requests for data that is almost always identical between polls.

When the network blocks the feed, the fetch **falls back to the CORS proxy** —
the same escalation the player already uses for streams, so there is one
mental model rather than two.

The store resolves that proxy base **itself, at the moment of the fetch**,
rather than waiting for a React effect to push it in. The effect runs after
the first render, so a store that waited for it would send its first request
with no proxy in hand — and the fallback only exists on a request that was
made *with* one. A viewer whose network blocks ESPN would get an empty screen
with no second attempt.

#### The player side

The **Sports** tab opens the hub:

- A **channel strip** across the top — the sports channels from the admin's
  playlists and hand-added channels, one click to tune.
- **Filter pills** built from the leagues that actually answered. A pill that
  leads to an empty grid is a dead end, so it is not offered.
- **Live Now** with a pulsing red badge and the live minute, **Upcoming** with
  a ticking countdown and the local kickoff time, and **Completed**. The live
  section is always rendered even when empty, so an empty feed does not look
  like a broken one.
- Clicking a card opens the **stream selector**: the servers attached to that
  match, and beneath them the whole sports lineup for quick switching, with the
  channels in the match's own league ordered first.

Scores refresh **every 60 seconds**. There is **one feed for the whole page**,
not one per view: the dashboard and the Sports Hub both read the same shared
store, so switching between them three times in a minute costs one refresh
cycle rather than three. The store lives outside React and publishes through
`useSyncExternalStore`, so a new score re-renders the scores and nothing else —
the `<video>` element is never touched and playback is not interrupted. A
refresh that supersedes an in-flight request aborts the old one, and a second
manual refresh joins the request already in flight rather than starting
another.

**The clock wins over the feed's status.** A fixture whose kickoff time has
passed is shown as finished even when the feed still calls it upcoming —
the feed's status lags, and a countdown reading "Started" for a match that
started an hour ago is a lie in the one place the viewer is about to make a
decision from. A match the feed calls live stays live; a match with no
parseable kickoff time is left alone.

**Stale data is visible.** When the last successful update is more than three
minutes old — longer than the cache's lifetime — a small amber *"Scores may be
out of date"* badge appears beside the timestamp. The dashboard has the same
controls the hub has: the timestamp, the badge, and a refresh button.

### Playlist manager
The **Playlists** button opens a two-tab dialog: **Load** adds a playlist,
**Manage** holds the ones already saved.

**Load**
- Remote URL, or a local file via the file picker.
- The URL's extension is **never** consulted. A `.m3u`, a `.m3u8`, a `.txt`
  (a GitHub Gist raw link), an extensionless path, or a URL that returns the
  playlist text under any content type all work — the body is fetched as
  plain text and parsed whenever it contains `#EXTM3U` or `#EXTINF` lines.
  A response that is neither is reported as *"That URL did not return an M3U
  playlist"*, not as a crash.
- An optional **Name** field, so a playlist can be saved as "Football" rather
  than as a hostname. It is cleared after a successful load, and the name of an
  already-saved playlist is never silently replaced by its hostname.
- A built-in demo playlist and two public starter playlists are one click away.

**Manage**
- Every saved playlist, with an **Active** badge on the one on screen.
- **Load** switches to a playlist; **Refresh** re-fetches it *and* its guide
  without touching its name or configuration.
- **Rename** turns the name into an inline field — Enter commits, Escape
  cancels.
- **Remove** deletes the entry, along with its guide URL.
- A **proxy dropdown** pins the playlist to a specific endpoint, or lets it
  follow the global selection.
- An **EPG guide URL** field, described below.

The manager always opens on the **Load** tab, because that is the button people
reach for to type a URL.

Up to 25 playlists are kept. The oldest is dropped beyond that — at roughly
260 bytes an entry the whole list is about 7 KB, well inside the storage quota.

### Programme guide (EPG)
A playlist can be given an optional **XMLTV** guide URL, and the app then shows
what is on right now and what comes next underneath the player.

- Plain `.xml` and gzipped `.xml.gz` guides are both accepted, and the
  gzip is detected from the response itself rather than from the file
  extension — providers serve `.xml.gz` as plain XML and `.xml` gzipped, so
  the extension alone is not enough. The gzip **magic bytes** on the raw body
  are the ground truth.
- The guide is fetched with the same proxy rule as the playlist: direct in
  Auto and Direct mode, through the proxy in Force Proxy.
- The guide is **never persisted**. A 50 MB guide would blow the
  `localStorage` quota instantly, and it is stale within hours — only the URL
  is stored.
- The panel is not rendered at all when no guide is configured, and it is
  hidden while the player is docked in the corner, where a "Now Playing"
  strip would read as belonging to nothing.

**Matching** is by exact equality on normalised ids — never fuzzy. A channel is
looked up by its `tvg-id`, then its `tvg-name`, then its display name; the
guide is looked up by its channel `id` and by its `display-name`. Showing the
*wrong* programme under "Now Playing" is worse than showing none, so an
approximate match is never accepted.

A channel the guide does not list reads **"No programme information"**, so
"the guide failed to load" and "this channel is not in it" stay
distinguishable.

**Times** are shown in the guide's own UTC offset — `12:00 +0100` reads as
`12:00` — because a guide is published for a particular region, and
converting it to the viewer's zone would show a programme an hour early or
late.

When the guide has a hole where a programme should be, the panel says
**"Coming up"** rather than claiming something is playing.

### M3U parser (`src/utils/m3uParser.ts`)
- Handles `#EXTM3U`, `#EXTINF`, `#EXTGRP` and ignores unknown directives.
- Extracts `name`, `url`, `tvg-logo`, `group-title`, `tvg-id`, plus any other
  `tvg-*` attributes verbatim.
- **Every attribute except the name is optional.** `#EXTINF:-1 group-title="Sports",Channel Name`
  parses exactly like a fully-decorated line — a missing `tvg-id` or
  `tvg-logo` leaves the field empty rather than dropping the channel.
- **Names are kept as they are.** A Chinese or Bangla name survives intact,
  because nothing in the parser transliterates it.
- Blank lines between entries are ignored, and a `#EXTINF` with no URL behind
  it is reported as a warning rather than throwing.
- Resolves relative stream and logo URLs against the playlist URL.
- Quoted attribute values containing commas are parsed correctly.
- Duplicate `tvg-id` values are disambiguated; entries missing metadata fall back
  to a slugged id, and a name with no Latin characters — which cannot be
  slugged — falls back to a short hash of the name rather than to the raw
  stream URL. The URL is unreadable and changes between providers; the hash
  is stable across parses.
- `looksLikePlaylist(text)` is the single sniff used by every loading path.
  It looks for `#EXTM3U` or `#EXTINF`, not the loose `#EXT` prefix, which
  also matches `#EXTVLCOPT` and would accept a file with no channels in it.
- Malformed entries are skipped and reported through `warnings` rather than
  throwing.

### XMLTV parser (`src/utils/xmltvParser.ts`)
- A hand-rolled tag scanner, in the same style as the M3U parser: no DOM, no
  React, no browser globals. That keeps it importable in plain Node, so it
  can be unit-tested without a browser (`npm run verify:xmltv`).
- Handles comments, CDATA sections (taken literally, not entity-decoded),
  `<!DOCTYPE>` declarations, processing instructions, self-closing tags and
  both quote styles in attributes.
- Decodes the five predefined XML entities plus numeric (`&#38;`) and hex
  (`&#x26;`) character references. An unknown entity is left as written, so a
  vendor-specific entity still shows something.
- Reads the XMLTV timestamp format `YYYYMMDDHHMMSS +ZZZZ`, with the offset,
  the minutes and the seconds all optional. Ranges are validated by hand —
  `Date.UTC` rolls a month of 13 over into the next year rather than
  rejecting it.
- A programme missing its `channel`, `start` or `stop`, one with an
  unreadable time, or one that ends before it starts is skipped with a
  warning. **The scanner never throws** — a malformed guide degrades to
  "fewer programmes and a warning" rather than breaking the player.
- Id normalisation trims and collapses internal whitespace and folds the case,
  but does *not* remove whitespace entirely: `"BBC 1"` must not match
  `"BBC1"`, because that is a real-world mismatch that would produce a wrong
  programme rather than a missing one.

### Channel sidebar
- Live search across channel name and group.
- Category pills built from `group-title`, with per-category counts.
- Favourites toggle, persisted to `localStorage`, plus a favourites-only filter.
- Channel artwork falls back to a neutral glyph if the image fails to load.

### Check stream status
- A **Check status** button probes every channel in the playlist and marks each one
  with a green (online) or red (offline) dot. The button doubles as **Cancel**
  while a run is in flight, and a progress bar shows how far along it is.
- A **Hide offline** switch, next to the search bar, filters the dead channels out
  of the list. It stays disabled until a check has produced at least one verdict.
- Probes run five at a time with a 4-second timeout each, so the browser never
  freezes even on a large playlist.

Every probe goes through the CORS proxy. A direct browser request to an IPTV
origin fails with a CORS error that the browser reports identically to a dead
stream, so probing directly would mark nearly every healthy channel as offline.
The Worker always answers with `Access-Control-Allow-Origin` and preserves the
upstream status code, which makes it the only source of an accurate verdict.

Only the *Hide offline* preference is persisted. Live stream status changes
constantly, so a cached verdict from hours ago would be misleading — the dots
reset on reload, and on a new playlist or a proxy-mode change.

### Video player
- **Any URL is a candidate.** The `.m3u8` extension is not a gate. hls.js is
  handed every stream URL and sniffs the body, because the extension is
  unreliable in the wild — PHP redirect and token scripts
  (`http://example.com/live.php?token=…`), extensionless HLS manifests
  (`http://77.90.60.172:55555/2/`) and manifests served as `text/html` are all
  common.
- Native `<video>` playback is the fallback, used on Safari/iOS (which have a
  reliable native HLS pipeline) and when hls.js reports that the source is not
  a manifest. It also plays MP4 and WebM sources directly.
- **Mixed content is routed, not refused.** A plain `http://` stream on an
  `https://` page is blocked by the browser outright — it is not a fallback
  case, the request never leaves the page — so it is sent through the proxy
  whatever the proxy mode says, including Auto. Every other URL follows the
  mode unchanged.
- Controls: play/pause, mute, volume slider, quality selector, picture-in-picture
  and fullscreen. The bar auto-hides during playback.
- Quality menu lists the levels the manifest actually advertises.
- Buffering spinner while the stream loads.
- Distinct error states with a **Retry** button: network failure, manifest
  unavailable, unsupported format, and decode error.
- One automatic recovery attempt is made for network and media errors before the
  error is surfaced.
- **Smart proxy fallback** — a fatal network error on the direct URL
  automatically retries the stream through the Cloudflare Worker, with no user
  action needed. See [Playback modes](#playback-modes).

A bare MPEG-TS stream — `http://host:port/2/` with no manifest in front of it
— is not playable in a browser, and no proxy can make it so. What *is*
playable is the usual shape: an HLS manifest that points at `.ts` segments.
hls.js loads that without trouble, whatever the manifest's own URL looks like.

### Keyboard shortcuts

The whole app is drivable without the mouse. Press `?` in the app for the
cheat sheet.

| Key       | Action                                             |
| --------- | -------------------------------------------------- |
| `Space`   | Play / pause                                       |
| `M`       | Mute / unmute                                      |
| `F`       | Fullscreen                                         |
| `T`       | Theater mode — the sidebar collapses and the player takes the full width |
| `↑` / `↓` | Previous / next channel                            |
| `?`       | Show the shortcut list                             |

The shortcuts stand down while a dialog is open and while the viewer is
typing in a field, and they never intercept modifier chords (`Ctrl+F`,
`Cmd+T` and friends belong to the browser). Holding an arrow key does not
repeat the channel switch — each press is one channel, so the stream is not
rebuilt on every tick.

### Finding a channel

A real playlist holds thousands of channels, and the two things a viewer
does most — find one, and get back to one they were watching — are the two
things a long list is worst at.

**The search is token-based, not substring-based.** A plain substring match
fails on the query people actually type: "BT Sport 1" does not contain
"bt 1", so a search for `bt 1` finds nothing. The matcher splits the query
into words and requires every word to appear somewhere in the channel, in
any order:

| Query         | Finds                                                        |
| ------------- | ------------------------------------------------------------ |
| `bt 1`        | BT Sport 1                                                    |
| `1 bt`        | BT Sport 1 — the words may be in any order                    |
| `sky f1`      | Sky Sports F1                                                 |
| `news`        | CNN International — the category is searched too              |

Noise words are dropped rather than treated as requirements: `hd`, `sd`,
`1080p` and `live` appear in the name of half the channels and say nothing
about which one is wanted. A query of *only* noise words keeps them, so
`hd` still narrows the list instead of matching everything.

The results are ordered by how well they match, not by the playlist's own
order: an exact name match comes first, then a name that starts with the
query, then a name that merely contains it — and a match in the name beats
a match only in the category. Among equals the shorter name wins, so
`BT Sport 1` is the answer ahead of `BT Sport 1 HD Extra Commentary`.

**Recently watched channels** sit in a rail above the list. Watching a
channel puts it there, so coming back to a match does not mean scrolling
or searching for it again. The rail holds the last twelve channels and
disappears while a search or a category filter is active — in those modes
the viewer is looking for something specific, and a rail of channels they
did not ask for is just noise.

**The arrow keys keep the selection in sight.** Moving through a list of
two thousand channels with the keyboard scrolls the playing row into view,
so the selection never walks off the bottom of the panel unseen.

**Copying a stream URL** is one click on the channel header. It is the way
to hand a channel to another player — VLC on a laptop, a TV box, a phone's
native player — without reading a long URL off the screen and typing it in.
The button shows a check when the copy succeeded. The Clipboard API is used
where it is available, and a hidden textarea with a `select()` is the
fallback, because the Clipboard API is unavailable on insecure origins and
the fallback is the one path that works everywhere the app runs.

### Installing the app

The app is installable. On a phone it can be added to the home screen and
launched full-screen, without the browser's address bar.

- A **web app manifest** names the app, its icons and its colours, so the
  browser knows what "install" would mean.
- A **service worker** caches the app shell — the HTML, the CSS and the
  JavaScript — so the app opens instantly and survives a slow or missing
  network.
- The browser's own install prompt is offered as a button in the header,
  but only when the browser has actually offered it. Safari and Firefox do
  not raise that event; there, the app is installed from the browser's menu.

The service worker is deliberately conservative about what it caches:

- **Never a stream.** A cached HLS manifest is worse than no manifest at
  all, so playlists, manifests and media segments are never stored.
- **Never a cross-origin request.** The playlist and stream origins are
  the proxy's business.
- **Never an API response.** The shared store's dataset is live content the
  admin publishes; a cached copy would hide the most recent publish.

Only the app's own assets are cached, and the worker is registered after
the first render so it never competes with the first paint.

### Accessibility

- The channel list is a **listbox**: the channel being watched is the
  selected option, and a screen reader announces its position — "12 of
  240". With a list that long, knowing where you are is the whole point.
- On a narrow viewport the sidebar is a slide-over drawer, and a **closed
  drawer is `inert`**: it leaves the accessibility tree and the tab order
  entirely, so a screen reader does not read the whole channel list twice —
  once from the drawer and once from the inline list on the page. Exactly
  one list carries the listbox semantics at any moment.
- The **fonts do not block the first paint**. The stylesheet is loaded as a
  non-blocking resource and switched on when it arrives, so a slow font
  server delays nothing.
- Every control carries a label, the focus ring is visible on keyboard
  navigation, and the animations respect `prefers-reduced-motion`.

The `↑`/`↓` keys walk the channels that are actually visible: if a search or
a category filter is active, they follow that list rather than jumping to a
channel the viewer cannot see.

### Live latency indicator

A live stream shows a **LIVE** badge next to the proxy badge. It turns gray
and starts counting (`LIVE −12s`) when the viewer drifts behind the live
edge, and a **Sync to live** button appears next to it. Clicking the button
seeks to `hls.liveSyncPosition` — which is re-read at the moment of the
click, because that timestamp advances with the playlist.

The threshold is computed rather than taken from `hls.maxLatency`, which is
`Infinity` by default. `hls.latency` is the *measured* distance from the
live edge while `hls.targetLatency` is the *intended* one, so the threshold
is the intended distance plus half a target duration of margin — enough to
absorb the gap between the two without hiding a real drift.

The badge is absent on a VOD stream, and on the native Safari/iOS path,
where the browser exposes no live-edge position.

### Mini player

The player can shrink into a floating box pinned to the bottom-right corner,
so the channel list can be browsed without losing the match.

- **Pin it** with the button in the header, or let it **appear on its own**
  once the main player scrolls out of view.
- **Return to the player** with the button on the placeholder, or by pinning
  it off again.
- It is the *same* `<video>` element, moved by CSS — playback and audio
  continue uninterrupted, and the hls.js attachment survives.

Native picture-in-picture is still available and takes over when active: it
floats above the OS chrome and survives tab switches, which an in-page box
cannot.

### Theater mode

`T` (or the shortcut list) gives the player the whole width of the stage and
collapses the sidebar. The channel header is hidden while the player is in
theater mode, so an **Exit theater** button appears in the corner — there is
always a way out. The preference is persisted, because it is a layout choice
rather than a transient state.

### Playback modes

The player header shows a **proxy mode badge** that cycles
`Auto → Force Proxy → Direct` on click, and the same choice is available in
the playlist dialog. The selection is persisted in `localStorage`.

| Mode      | Behaviour                                                                  |
| --------- | -------------------------------------------------------------------------- |
| `Auto`    | Try the direct URL first. On a fatal network error, retry via the proxy.   |
| `Proxy`   | Always route playlist and stream requests through the proxy.                |
| `Direct`  | Never use the proxy — a CORS-blocked channel fails with an error, as asked. |

The mode says *whether* the proxy is used; the endpoint switcher in the top bar
says *which* proxy. The two are independent.

In `Auto` mode a channel that works directly is **never** proxied. When the
fallback kicks in the badge reads `Auto → Proxy` and a notice appears over the
player while the proxy attempt is in flight.

Only *network* and *manifest* errors escalate — decode failures are not caused
by CORS, so retrying them through a proxy would add latency without fixing
anything.

> **Note on native vs. hls.js playback.** Chromium and Firefox answer
> `canPlayType('application/vnd.apple.mpegurl')` with `"maybe"` but have no
> usable native HLS demuxer. The player therefore selects the native path only
> on Safari/iOS and routes everything else through hls.js — which is also what
> makes quality-level selection and reliable error reporting possible.

## Layout

- **Desktop (≥1024px)** — split view: a collapsible 340px sidebar on the left,
  player and current-channel header on the right.
- **Mobile** — stacked layout with the player sticky at the top and the channel
  list scrolling below it. Categories and search are available in a slide-over
  drawer.

## CORS proxy

Most IPTV providers do not send `Access-Control-Allow-Origin`, so the browser
blocks the playlist and segment requests. `worker.js` is a Cloudflare Worker
that re-adds those headers and rewrites the relative URLs inside `.m3u8`
playlists so segments are fetched through the proxy too. The same worker also
serves the admin dashboard's shared store.

**It follows redirects.** A provider that answers with a `302` to a CDN is
followed to the end, so the manifest is read from where it actually lives.

**It recognises a manifest by its bytes.** The content type and the URL
extension both lie often enough — a PHP script returning a manifest as
`text/html`, a manifest served from `/live/2/` — that the first bytes of the
body are the ground truth. The worker reads the first chunk of the response and
looks for `#EXTM3U`; the rest of the body streams through untouched, so a
large video segment costs no extra memory.

**It rewrites segments against the final URL.** A manifest reached through a
redirect has relative segments relative to *where it ends up*, not to where it
was asked for. Resolving them against the requested URL sends every segment to
the wrong host.

**It sets cache headers.** Without them Cloudflare's edge caches nothing and
every visitor pays the full origin round trip.

| Response | `Cache-Control` |
| --- | --- |
| A rewritten `.m3u8` manifest | `public, max-age=30` |
| A segment (`.ts`, `.m4s`, `.aac`) | `public, max-age=31536000, immutable` |
| An `.mp4` | `public, max-age=60` |
| Anything else | `public, max-age=60` |
| The admin state | `no-store` |

A manifest is short-lived because a live one changes; a segment never changes
under the same name, so it is immutable for a year; the admin state must not
be cached between the admin's write and the next read. Every response also
carries `Vary: Origin` alongside the CORS headers, so a CDN does not serve
one origin's CORS headers to another.

**It refuses private targets.** The worker is an open proxy, so it checks the
target before touching the network: only `http` and `https` are allowed, and
loopback, link-local (`169.254.0.0/16`), the private ranges (`10/8`, `172.16/12`,
`192.168/16`) and any host ending in `.local`, `.internal`, `.localhost` or
`.home.arpa` are refused with a `400` — the upstream is never called. The
blocklist lives in the code rather than relying on the edge, because the
worker is portable and the explicit defence travels with it.

**It bounds the manifest read.** `await response.text()` on a manifest is
unbounded — a hostile or broken upstream can stream gigabytes into the
worker's memory. The read is capped at 2 MB and a manifest past that is
refused with a `502`.

**It is rate-limited at the edge, not in code.** A KV-backed limiter would
cost a write per segment — more than the abuse it prevents — and segment
requests have to be unlimited for playback to work. The rate limit is a
Cloudflare dashboard setting, not a code path.

Deploy it:

```bash
npm install -g wrangler
wrangler login
wrangler kv namespace create ADMIN_KV   # paste the id into wrangler.toml
wrangler secret put ADMIN_TOKEN         # the token the dashboard writes with
wrangler deploy
```

### Proxy endpoints

The app does not ship with a single hardcoded proxy — it ships with two, and
you can add, edit and remove them from **Settings** (the gear icon in the top
bar):

| Endpoint       | URL                                          | Notes                        |
| -------------- | -------------------------------------------- | ---------------------------- |
| **Cloud Proxy** | `https://tv-pro.dipraj-mitra123.workers.dev`   | The deployed Worker.         |
| **Local Proxy** | `http://localhost:8080/proxy`                 | A Node.js proxy on this machine. |

Each endpoint needs only a name and a base URL — the target is appended as a
`?url=` query parameter, so `http://localhost:8080/proxy` is asked for
`http://localhost:8080/proxy/?url=<encoded target>`.

The **switcher in the top bar** changes the active endpoint without opening
the dialog. It shows the endpoint in use, and marks one that is pinned to the
current playlist.

### Per-playlist endpoints

A playlist can be pinned to a specific endpoint, which overrides the global
selection for that playlist — useful when one provider needs the cloud proxy
and another only works through the local one. The pin is stored with the
playlist and is reapplied whenever it is loaded.

Assign one from **Settings → Proxy for the current playlist**, or from the
proxy dropdown on the playlist's row in the manager's **Manage** tab.

### How the proxy is applied

- The playlist is fetched via `GET {proxy}?url={encoded}`.
- Relative URLs inside the playlist are resolved against the **original**
  target, not the proxy URL.
- Stream URLs are wrapped so hls.js pulls segments through the proxy.
- URLs a proxy already rewrote are unwrapped back to their origin, so a
  channel is never pinned to whichever endpoint happened to be active when it
  was loaded — switching the endpoint re-routes it.

In `Auto` mode the playlist is fetched **directly first** and retried through
the proxy if the direct request fails. The direct attempt is tried even in
Auto so a provider that *does* send CORS headers is never proxied needlessly;
the retry is what covers the provider that does not. In `Force Proxy` mode the
playlist is fetched through the proxy straight away. The same rule applies to
every entry point — the player dialog, the admin dashboard and the admin
playlist manager.

**Mixed content overrides the mode.** An `http://` stream on an `https://` page
is routed through the proxy whatever the mode says, because the browser blocks
it outright. That is a hard block rather than a failure the app could retry
around, so there is no mode setting that could make it work directly.

Everything is persisted in `localStorage`, under `tvpro.proxyEndpoints.v1` and
`tvpro.activeProxyId.v1`.

## Notes on real playlists

Browsers enforce CORS on playlist and segment requests. If a provider does not
send `Access-Control-Allow-Origin`, the fetch fails and the app reports it
rather than silently hanging — turn on the CORS proxy in that case. Demo
channels are public HLS test streams from Mux and are not real television
channels.

**The extension tells you nothing.** A real playlist is as likely to arrive as
`.txt` — a GitHub Gist raw link is the common case — or with no extension at
all, and a real stream is as likely to be a PHP redirect script or a bare
`IP:port` path as an `.m3u8`. Nothing in the app asks what a URL ends in; it
looks at the body.

**The content type tells you little either.** Providers serve manifests as
`text/html`, as `application/octet-stream`, and from paths with no extension
at all. The `#EXTM3U` header on the first bytes is the only reliable signal,
and that is what both the player and the worker look for.

**A playlist's attributes are often missing.** `tvg-id` and `tvg-logo` are
optional in practice, and a channel name may be in any script. Neither is
required for a channel to appear.

## Verification

```bash
npm run verify              # build, then run the end-to-end checks
npm run verify:proxy        # build, then run the proxy-endpoint checks
npm run verify:epg          # build, then run the playlist-manager and guide checks
npm run verify:admin        # build, then run the admin-dashboard checks
npm run verify:admin-curated  # build, then run the curated-content checks
npm run verify:sports       # build, then run the Sports Hub checks
npm run verify:sports-dashboard  # build, then run the sports-first home checks
npm run verify:feed         # build, then run the checks against the real score feed
npm run verify:spa          # build, then check the built site's routing rules
npm run verify:search       # just the channel search, in plain Node
npm run verify:servers      # just the multi-server model and the parser, in plain Node
npm run verify:sports-playlist  # just the iptv-org sports filter, in plain Node
npm run verify:channel-sort # just the channel ordering and the category pills
npm run verify:pwa          # build, then check the installable app and the conveniences
npm run verify:streams      # build, then run the playlist and playback checks
npm run verify:worker       # just the Cloudflare Worker, in plain Node
npm run verify:worker-manifest  # just the worker's manifest handling
npm run verify:m3u          # just the M3U parser, in plain Node
npm run verify:xmltv        # just the XMLTV parser, in plain Node
npm run verify:latency      # just the live-edge math
npm run verify:competitions # just the competition registry and the curated map
npm run verify:deployment   # the live site and the live worker, over the network
```

`npm run verify` drives a headless Chromium through the whole app: the
keyboard shortcuts and their guards, the LIVE badge on a live stream, the
sync-to-live control, the absence of the badge on a VOD, the mini player, and
theater mode.

`npm run verify:proxy` drives the proxy configuration end to end: the default
endpoints, the navbar switcher, the settings modal, the endpoint a stream
actually reaches, a per-playlist override, and persistence across a reload.
It runs two recording proxies, so the checks assert where the traffic *went*
rather than only what the interface shows.

`npm run verify:epg` drives the playlist manager and the guide: naming a
playlist when it is added, renaming it, switching between playlists,
refreshing one, matching a programme by `tvg-id`, and showing "Now Playing"
and "Up Next". It also serves the same guide four ways — plain, gzipped as
`application/gzip`, gzipped but labelled `application/xml`, and plain but
announced as `Content-Encoding: gzip` — because the gzip detection has to be
right in every combination, and the wrong one shows a corrupt guide rather
than an error.

`npm run verify:admin` drives the dashboard: that `/` shows the player and
`/admin` shows the login screen, that a wrong password is refused and the
right one is not, that the player carries no link to `/admin`, that a playlist
can be added, renamed, reordered, hidden and previewed, that a match link can
be added and previewed, and that the published content reaches the sidebar
with the pinned streams on top. It stands up a worker stand-in that refuses a
write without the bearer token, and reads the published dataset from a second
browser context — which is the whole point of the shared store.

`npm run verify:admin-curated` drives the half of the feature that decides
whether the admin's playlists reach a *visitor*: that the dashboard says
plainly when the content is still local-only, that a playlist added under the
**Playlists** tab reaches the sidebar, that a playlist added under the
**Sports** tab reaches it too — filed under the **Sports** group — that a
provider sending no CORS headers still loads because the fetch falls back to
the proxy, and that a playlist pinned to **Proxy** is fetched through the proxy
even when the provider would have allowed a direct request. The playlist
fixtures are served from their own origin, because a fixture on the app's own
origin is same-origin and the browser would read it without a CORS check
anyway; the proxy records what it was asked for, so the checks assert where
the traffic *went*. It also proves the token survives a reload, and that a
published dataset reaches a second browser context.

`npm run verify:sports` drives the Sports Hub: that the admin sports tab
accepts a playlist, a hand-added channel and a featured match link, that the
hub renders live, upcoming and finished matches, that the filter pills narrow
the grid, that the countdown ticks, that clicking a card opens the stream
selector with the attached servers on top of the whole sports lineup, and that
the scores refresh on their own without interrupting playback. It stubs the
feed's *response* — the app's real ESPN URL is the one under test.

`npm run verify:sports-dashboard` drives the sports-first home: that the
dashboard is the default view and the three view tabs are offered, that the
featured strip leads with the live matches and shows a real score — and *not* a
placeholder `0 - 0` for a match that has not kicked off — that the team names
are not truncated, that the league filter and the category pills narrow the
grid, that a channel filed under two categories is in both of them, that the
sort control reorders the grid by league and by name, that the multi-server
channels are marked, and that clicking a match opens the stream selector. It
stubs the scoreboard's *response*, so the app's real ESPN URL is the one under
test.

`npm run verify:servers` checks the multi-server model in plain Node: that
two playlist entries whose names differ only by their decorations become one
channel with two servers, that a curated channel with its own server list is
never merged away, that the same URL is never listed twice, and that the
server list is attached whether the URL was a duplicate or not.

`npm run verify:sports-playlist` checks the iptv-org filter: that the groups
that mean "sports" are recognised and the rest are not, that a channel filed
under several categories is kept when any one of them is a sports category, and
that an entry whose URL is not an HTTP stream is dropped.

`npm run verify:channel-sort` checks the ordering: that the competitions come
out in the order the viewer cares about, that a competition named in a group or
in the channel's own name is found, that a club name stands for its
competition, that the club is matched on word boundaries, that the categories
are split rather than offered as one unreadable pill, and that the caller's
list is never reordered in place.

`npm run verify:competitions` checks the shared vocabulary that lets the
matches and the channels meet: that the registry's keys and ESPN slugs are
unique, that a competition is matched on word boundaries and whatever case it
is written in, that a club stands for its competition, that the admin's tag
beats the group, the name, the club and the curated map, and that the match
and the channel agree even when the admin spelled the tag differently from
the feed.

It also checks the **curated regional map** against the broadcasters' own
rights documentation rather than against the slot numbers: that "Eurosport 2
in Germany" is the Bundesliga and "Eurosport 2 in Italy" is Serie A, that the
country rule beats the brand rule, that a slot number is not confused with a
resolution ("beIN Sports 2 (1080p)" is slot two), that the Premier League is
on beIN Sports 1, 2, 4 and 5 rather than slot one alone, that Eleven Sports
does not carry the Premier League and Polsat carries the Europa League, and
that every rule names a competition the registry knows.

`npm run verify:deployment` checks the **live** site and the **live** worker
over the network, rather than a local build: that the site loads and renders,
that the scores feed and the channel catalogue are requested, that the shared
store is reached from a visitor's browser, that a wrong password does not
unlock the dashboard and the right one does, that the proxy serves a manifest
with the right content type, and that the shared store returns a dataset. It
is deliberately separate from the stubbed suites, because a failure here means
the *deployment* is wrong — a stale bundle, a missing build variable — not
that the code is wrong.

The URLs and the admin password can be overridden:

```bash
SITE_URL=https://tv-pro.pages.dev \
WORKER_URL=https://tv-pro.dipraj-mitra123.workers.dev \
ADMIN_PASSWORD=your-password \
  npm run verify:deployment
```

`npm run verify:feed` points the browser at the **real** public feed. It is
deliberately separate from the stubbed suite, because a failure here means the
feed changed or is unreachable, not that the app is broken: the other suite
proves the app's own code is correct, and only a live check can prove the
endpoint still answers in the shape the app expects.

`npm run verify:spa` checks the built site's routing rules: that
`_redirects` reached `dist/`, that it carries the catch-all, and — the part
that matters — that a browser loading `/admin` directly, and refreshing it,
renders the admin screen rather than a 404. The rules are read from the built
file rather than hard-coded, so a change to the rule is checked against the
change.

`npm run verify:search` checks the channel search in plain Node — it imports
nothing from the browser, so it is bundled with esbuild and exercised without
one. It covers the tokenizer, the noise words that are dropped from a query,
the rule that the query's tokens may arrive in any order, the rule that a
partial word still matches (`bunn` finds *Big Buck Bunny*), and the ordering —
a name match must outrank a category-only match.

`npm run verify:pwa` checks the installable app and the viewing conveniences.
It reads the built `manifest.webmanifest`, the built service worker and the
built `index.html` for the install rules and the font-loading rules, then
drives a headless browser: that the recently-watched rail fills when a channel
is picked, that the token search finds a channel by words given out of order,
that the list carries the listbox semantics, that the copy-URL button
confirms the copy, and that the service worker registers. On a narrow viewport
it checks the closed drawer is `inert` and contributes no options, so a screen
reader does not read every channel twice.

`npm run verify:worker` drives the worker directly, with a fake KV binding and
a real upstream server: that a write without the token is refused, that a
read of an empty store is an empty dataset rather than an error, that the
proxy still forwards a target, and that relative segments inside an `.m3u8`
are still rewritten through the proxy. The proxy branch matters as much as the
store — it is what every playlist and every segment goes through, and a
change to its headers breaks playback everywhere without a visible error in
the app.

`npm run verify:worker-manifest` drives the worker's manifest handling
alone: that a `302` is followed and the manifest is read from where it lands,
that relative segments are resolved against the **final** URL rather than the
requested one, that a manifest served as `text/html` from a PHP-style path is
recognised by its bytes, that an extensionless manifest is recognised, that a
body behind a byte-order mark is recognised, and that a non-manifest body is
passed through untouched with its content type intact.

`npm run verify:m3u` checks the parser in plain Node — it imports nothing from
the browser, so it is bundled with esbuild and exercised without one. It
covers the sniff, a bare `#EXTINF` with no `tvg-id` and no `tvg-logo`, a name
with a comma in it, a quoted comma inside an attribute, blank lines between
entries, an orphan URL with no `#EXTINF` behind it, a dangling `#EXTINF` with
no URL, and a non-Latin name — whose id must be stable across parses and must
not be the raw stream URL.

`npm run verify:streams` drives the app against playlists and streams that
look nothing like the tidy ones. It checks that a `.txt` playlist and an
extensionless one both load, that a Chinese and a Bangla channel name survive
intact, that an HTML page is reported as *not a playlist*, that a stream whose
URL ends in `.php` still reaches the player and has its segment requested, and
that a playlist without CORS headers loads through the proxy.

The mixed-content case needs a secure page, so that part of the suite serves
the app over TLS with a self-signed certificate generated on demand, and points
its channels at a plain-`http://` origin. The check asserts that the stream
reaches the recording proxy in Auto mode — the browser would otherwise refuse
the request outright.

`npm run verify:xmltv` and `npm run verify:latency` check the pure logic in
plain Node. `src/utils/xmltvParser.ts` and `src/utils/liveLatency.ts` import
nothing from the browser, so they can be bundled with esbuild and exercised
without one.

The LIVE badge needs a genuine live playlist, and there isn't one to borrow:
every public HLS test stream is VOD — they all carry an `#EXT-X-ENDLIST`,
which is exactly what tells hls.js a stream has ended. So `scripts/live-server.mjs`
builds one. It takes the real segment URLs out of a Mux playlist once and then
serves a sliding window over them with no `#EXT-X-ENDLIST` and an advancing
media sequence. The media is real video; the playlist behaves like a live
one, which is what the badge reads.

It takes the segments from the **lowest-bitrate** rendition of that playlist.
The media is only the carrier for the behaviour under test, and the 720p
rendition is three megabytes a segment arriving eight seconds later — long
enough that the buffer never fills before the check's window closes, which
fails the test for reasons that have nothing to do with the app. The 240p
rendition is a tenth of the size and arrives in a third of a second, which
keeps the test about the live edge rather than about the upstream's
bandwidth.

## Persistence

Everything the app remembers lives in `localStorage`, under `tvpro.*` keys:

| Key | Holds |
| --- | --- |
| `tvpro.playlists.v1` | The saved playlists: id, name, URL, proxy pin and guide URL |
| `tvpro.activePlaylistId.v1` | The id of the playlist on screen |
| `tvpro.favorites.v1` | The favourite channel ids |
| `tvpro.lastChannel.v1` | The channel that was playing last |
| `tvpro.proxyMode.v1` | The proxy routing mode |
| `tvpro.proxyEndpoints.v1` | The configured proxy endpoints |
| `tvpro.activeProxyId.v1` | The globally selected endpoint |
| `tvpro.hideOffline.v1` | The "hide offline channels" preference |
| `tvpro.theaterMode.v1` | The theater mode preference |
| `tvpro.admin.state.v1` | The curated dataset: playlists, custom channels and the sports configuration |
| `tvpro.admin.syncEndpoint.v1` | The shared-store endpoint |
| `tvpro.admin.syncToken.v1` | The shared-store bearer token |

One key lives in `sessionStorage` instead, because it should not outlive the
tab:

| Key | Holds |
| --- | --- |
| `tvpro.admin.session.v1` | The admin sign-in flag |

Entries written by an older build are normalised on load, so a playlist saved
before the guide existed simply has no guide, and an admin dataset saved before
the sports section existed loads with an empty sports configuration.

## Deployment notes

The app is a single-page application with two paths. A static host must serve
`index.html` for `/admin` as well as `/` — the usual "SPA rewrite" rule:

| Host | Rule |
| --- | --- |
| Cloudflare Pages | `/* /index.html 200` |
| Netlify | `/* /index.html 200` |
| Nginx | `try_files $uri $uri/ /index.html;` |

**For Cloudflare Pages this is already set up.** `public/_redirects` holds the
rule, and Vite copies everything in `public/` into `dist/` during the build,
so the file is deployed with the rest of the site:

```
/*    /index.html   200
```

A real file always wins over the rule — the assets and the favicon are still
served as themselves, and only a path with no matching file is rewritten to
the app shell.

The Vite dev server does the same thing already, so `/admin` survives a
refresh in development.

`npm run verify:spa` checks the built output against these rules: that
`_redirects` is in `dist/`, that it carries the catch-all, and that a browser
loading `/admin` directly — and refreshing it — renders the admin screen
rather than a 404.

Note that the CORS proxy and the shared store are a **separate** Cloudflare
Worker (`worker.js`), deployed on its own. The Pages site and the Worker are
different deployments, so the `_redirects` rule does not affect the worker's
`/api/admin/state` route.

### Deploying the site

The Pages project has **no Git provider attached**, so pushing to the
repository does *not* redeploy it. The site is deployed by hand:

```bash
VITE_ADMIN_PASSWORD=your-password \
VITE_ADMIN_SYNC_ENDPOINT=https://tv-pro.dipraj-mitra123.workers.dev \
  npm run build

npx wrangler pages deploy dist --project-name tv-pro
```

Both variables are baked into the bundle at build time:

- `VITE_ADMIN_PASSWORD` is the key that unlocks `/admin`. **An unset variable
  never means "no password required"** — the dashboard stays locked.
- `VITE_ADMIN_SYNC_ENDPOINT` is the shared-store endpoint every visitor reads
  the published dataset from. **A build without it cannot reach the store at
  all**, so the admin's playlists stay invisible to anyone who has not visited
  the dashboard on that device.

A stale build is the usual cause of a symptom that the source no longer has —
an error message the code was fixed to remove, still being shown to a visitor.
When that happens, redeploy; the source is not the thing that is running.

### The live deployment

| What | Where |
| --- | --- |
| The site | https://tv-pro.pages.dev |
| The worker (proxy + shared store) | https://tv-pro.dipraj-mitra123.workers.dev |
| The admin dashboard | https://tv-pro.pages.dev/admin |

**The site is at the alias, and only at the alias.** A `wrangler pages deploy`
also prints a preview URL of its own — `https://<hash>.tv-pro.pages.dev` —
which is pinned to that single build and is marked `noindex`. It is not where
the site lives, and the retired ones are deleted so a visitor cannot land on
one. The alias always serves the newest deployment.

Two things about the alias are worth knowing. It does **not** switch the
instant a deployment lands: for a few seconds it keeps serving the previous
bundle, so a deploy should be confirmed by reading the served bundle until it
matches the one in `dist/`. And a preview URL that is still live is a second
address for the same site, so the old ones are removed with:

```bash
npx wrangler pages deployment delete <deployment-id> --project-name tv-pro --force
```

The `--force` flag is needed when the deployment holds an active alias. Keep
the newest deployment — deleting it would leave the alias with nothing to
serve.

The admin password is a **build variable**, not a runtime one. It is baked
into the bundle, so changing it means rebuilding and redeploying the site —
and it is readable by anyone who opens the bundle's source. That is the
trade-off of a client-side gate, and it is the right trade for a dashboard
whose only secret is "who may publish the playlist". The shared store's
**write** token is a different matter: it lives on the Worker as a secret and
never reaches the browser.

The Worker holds one secret, set with `wrangler secret put` so it never appears
in the source or in the build:

| Secret | What it is |
| --- | --- |
| `ADMIN_TOKEN` | The bearer token the browser sends when it writes to the shared store |

`ADMIN_KV` is the namespace the shared dataset lives in. The dataset is under
the `admin:state` key.

The admin **password** is not a Worker secret — the Worker never checks it.
The gate is entirely in the browser, against the value baked into the bundle
at build time. (A `VITE_ADMIN_PASSWORD` secret may exist on the Worker from
an earlier setup; nothing reads it, and it can be removed.)

### Checking a deployment

`npm run verify:deployment` drives a headless Chromium against the **live**
URLs and asserts that the deployment — not just the source — is right: that
the site loads and renders, that the scores feed and the channel catalogue
are requested, that the shared store is reached from a visitor's browser, that
a wrong password does not unlock the dashboard and the right one does, that
the proxy serves a manifest with the right content type, and that the shared
store returns a dataset.

It also checks that the alias has settled on a bundle, and that every retired
preview URL has stopped answering.

It is separate from the stubbed suites on purpose. A failure there means the
*deployment* is wrong — a stale bundle, a missing build variable, a dropped
secret — not that the code is wrong.


