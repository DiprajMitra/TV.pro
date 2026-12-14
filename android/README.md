# TV.Pro for Android

The native Android app for TV.Pro — the same sports-first IPTV player that
runs at [tv-pro.pages.dev](https://tv-pro.pages.dev), built for a phone and
for a television.

The two apps share their data. The web app's admin dashboard publishes its
curated playlists and hand-added streams into the Cloudflare Worker's shared
store, and the Android app reads the same store: install the app and the
curated content is already there, with no setup and no account.

## What it does

- **A sports-first dashboard.** The matches that are on right now are across
  the top; the channels are below them. Picking anything plays it without
  leaving the screen.
- **Live scores and fixtures.** The same ESPN scoreboard feed the web app
  reads, with the same twenty-competition registry and the same curated
  regional map — so a beIN Sports slot in the app carries the same
  competitions it carries on the web.
- **An instant channel search.** Token-based, so "bt 1" finds "BT Sport 1"
  and the best match comes first.
- **A multi-server player.** A channel with several servers offers all of
  them, because one server being down is the common failure and the fix is
  one tap away.
- **Three ways to reach a stream.** The auto-loaded iptv-org sports
  catalogue, the admin's curated playlists, and any M3U playlist the viewer
  loads themselves.
- **The proxy, optional but present.** Android does not enforce CORS, so the
  Cloudflare Worker is not required — but the routing rules are identical to
  the web app's, because the proxy also rewrites playlist URLs so that the
  segments route through it, and some providers are reachable only from the
  proxy's region.

## Building it

The build needs a JDK 17 or 21 (Gradle 8.11 does not run on Java 25) and the
Android SDK with platform 35 and build-tools 35.0.0.

```bash
cd android
./build.sh assembleDebug        # app/build/outputs/apk/debug/app-debug.apk
./build.sh testDebugUnitTest    # the unit tests
./build.sh assembleRelease      # app/build/outputs/apk/release/app-release.apk
```

`build.sh` sets `JAVA_HOME` and `ANDROID_HOME` from the paths this machine
uses and writes `local.properties`. On a different machine, edit the two
variables at the top of the script.

### Signing a release build

The release keystore is read from the environment, so no key material lives
in the repository:

```bash
export TVPRO_KEYSTORE=/path/to/tvpro.keystore
export TVPRO_KEYSTORE_PASSWORD=…
export TVPRO_KEY_ALIAS=tvpro
export TVPRO_KEY_PASSWORD=…

./build.sh assembleRelease
```

Without those variables the release build falls back to the debug key and
says so in the build log. That APK is fine for local testing and must not be
published.

## How it is put together

```
android/
├── build.sh                     # The build entry point
├── gradle/libs.versions.toml    # The version catalog
└── app/src/main/java/tv/pro/player/
    ├── MainActivity.kt          # The one activity
    ├── model/
    │   ├── Channel.kt           # Channel, StreamSource, PlaylistSource, ProxyMode
    │   ├── Sports.kt            # SportsMatch, SportsLeague, SportsTeam, MatchStatus
    │   └── Admin.kt             # The curated dataset's shape
    ├── data/
    │   ├── M3uParser.kt         # The M3U parser
    │   ├── ChannelSearch.kt     # The instant search
    │   ├── ChannelSort.kt       # The ordering and the category pills
    │   ├── Competitions.kt      # The twenty-competition registry
    │   ├── CompetitionOverrides.kt # The curated regional map
    │   ├── SportsApi.kt         # The ESPN scoreboard
    │   ├── SportsFormat.kt      # The countdowns, the score format, the grouping
    │   ├── SportsPlaylist.kt    # The iptv-org catalogue
    │   ├── CuratedContent.kt    # The admin's published dataset
    │   ├── Settings.kt          # The DataStore-backed settings
    │   └── TvProRepository.kt   # The one place that does I/O
    ├── net/
    │   ├── HttpClient.kt        # The shared OkHttp client
    │   └── Proxy.kt             # The proxy URL rules
    └── ui/
        ├── TvProApp.kt          # The screen tree
        ├── TvProViewModel.kt    # The state holder
        ├── components/          # The pills, the badges, the cards
        ├── screens/             # The dashboard, the Sports Hub, the player
        └── theme/               # The palette
```

### The rules that had to stay identical

The web app and the Android app are two ports of one product, and a few
things have to agree exactly or the viewer sees two different apps:

- **The storage keys.** The DataStore uses the web app's `localStorage`
  keys verbatim (`tvpro.playlists.v1` and the rest), so a settings file
  exported from one can be read by the other.
- **The channel ids.** The id derivation — the `tvg-id` when there is one,
  a slug of the name otherwise, and a hash of the URL when the name has no
  Latin characters — is ported line for line, including the 32-bit mask
  that matches JavaScript's `>>> 0`.
- **The competition keys.** `ucl`, `premier-league`, `la-liga` and the rest
  are the same strings in both apps, so a channel the admin tagged in the
  web dashboard is understood by the Android app.
- **The proxy wrapping.** `getProxiedUrl` produces the same
  `base/?url=…` shape, and the idempotence check consults the base that is
  actually being used — an unregistered endpoint must not produce a
  self-referential URL.

### The one deliberate difference

The web app picks a channel as soon as the catalogue loads. The Android app
only *selects* it — the list opens with the last channel highlighted — and
the player starts when the viewer asks for it. An app that begins streaming
the moment it opens is spending the viewer's data before they have chosen
anything.

## The tests

159 unit tests, in `app/src/test/`. They are the same assertions the web
app's `verify:` scripts make, so the two ports cannot drift apart silently:

| Suite                 | What it covers                                    |
| --------------------- | ------------------------------------------------- |
| `M3uParserTest`       | Recognising a playlist, the untidy forms, the ids  |
| `CompetitionsTest`    | The registry, the clubs, the tag that bounds a channel |
| `ChannelSearchTest`   | The token scoring and the ranking                  |
| `ChannelSortTest`     | The four orders, the category pills                |
| `SportsApiTest`       | The scoreboard, the date windows, the merge        |
| `ProxyTest`           | The base normalisation and the idempotence          |

```bash
./build.sh testDebugUnitTest
```

The score feed's dates and the ESPN slugs are checked against the real
network separately — the web app's `verify:sports-feed` and
`verify:competitions` scripts drive the same rules.

## The stack

| Piece             | Choice                                  |
| ----------------- | --------------------------------------- |
| UI                | Jetpack Compose, Material 3             |
| Playback          | Media3 ExoPlayer with HLS              |
| Networking        | OkHttp                                 |
| Images            | Coil                                   |
| Storage           | DataStore Preferences                   |
| JSON              | kotlinx.serialization                  |
| Coroutines        | kotlinx.coroutines                     |

`minSdk 24`, `targetSdk 35`. The manifest declares a leanback launcher
category, so the app appears on an Android TV home screen as well as on a
phone.
