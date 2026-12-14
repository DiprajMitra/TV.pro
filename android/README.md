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

### Running it on a phone

`device.sh` builds, installs and runs the app on a connected phone, and
follows its log — which is the only way to see what the app is doing while
it is doing it:

```bash
./device.sh check     # is the phone connected and ready?
./device.sh install   # build the debug APK and install it
./device.sh run       # install, launch, and follow the log
./device.sh log       # the app's log since the last crash
./device.sh crash     # the last crash, if there was one
```

The phone has to be told to trust the computer first:

1. **Settings → About phone → Build number**, tapped seven times. That is
   what turns on Developer options.
2. **Settings → Developer options → USB debugging**: on.
3. Plug the phone in with a cable that carries data, not just power. A
   charge-only cable is the most common reason a phone never appears.
4. Accept the **"Allow USB debugging?"** prompt on the phone's screen.

`./device.sh check` says so explicitly when it sees a phone that is
connected but has not been trusted yet — it is a common enough state that
"no device" is a confusing thing to be told.

More than one phone plugged in? Set `ANDROID_SERIAL` to the one you mean.

### Running it without a phone

An emulator is slower than a phone but it is always there, and it is how
the loading-screen bug was reproduced and proved fixed — the broken build
and the fixed build were installed on the same Android 10 image and
measured against each other.

```bash
# One time: the emulator and a system image.
sdkmanager "emulator" "system-images;android-29;google_apis;x86_64"

avdmanager create avd -n tvpro_api29 \
  -k "system-images;android-29;google_apis;x86_64" -d pixel_4

# Boot it, headless.
emulator -avd tvpro_api29 -no-window -no-audio -no-boot-anim \
  -gpu guest -no-snapshot -memory 1024 -cores 2
```

Two flags matter on a machine without a working GPU. `-gpu guest` uses the
emulator's own software renderer; with the default (`swiftshader_indirect`)
the renderer crashes during boot and takes the emulator with it, with no
error message. And `-memory 1024 -cores 2` keeps it small enough for a
laptop that is already running a build.

`./device.sh` then finds the emulator like any other device.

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
├── device.sh                    # Build, install and run on a connected phone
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

### Why the app used to hang on the loading screen

The first version of the app never finished drawing its first frame. It was
not a crash and not a network problem — it was the main thread doing far too
much work before Compose was allowed to draw.

Three things caused it, and all three are now guarded by a test:

- **The competition lookup compiled a regex per comparison.** A sort of the
  513-channel catalogue ran the competition lookup against every alias and
  every club, and each of those built a fresh `Regex`. That was **947 ms and
  69,768 regex compilations** for one sort. The patterns are now compiled
  once, when the registry is built, and reused.
- **The sort asked for the competition inside its comparator.** Every
  comparison asked every channel what competition it belonged to, so the
  whole catalogue's lookups repeated O(n log n) times. The answer is now
  resolved once per channel, up front, and the sort compares the answers.
- **The state was recomputed on every read.** `filteredChannels` and
  `categoryPills` were computed properties, so every recomposition that
  touched the channel list re-sorted the whole catalogue. They are now
  computed once, when the state is built.

The same sort now takes **217 ms** in the test JVM, and the competition
lookup alone 166–181 ms — about six times faster than before, and the
lookup no longer scales with the number of comparisons.

Measured on an Android 10 emulator with the app's data cleared, so every
launch is a genuine first launch:

| Build | Cold start | What the viewer saw |
| ----- | ---------- | ------------------- |
| Before | 7.1 s, 9.7 s | Stuck on "Loading the sports catalogue…" |
| After  | 4.7–5.3 s   | The dashboard, the scores and the whole catalogue |

The gap is wider than those numbers suggest, because the emulator renders
in software and a phone's CPU is several times slower than the machine
these tests run on. On the Samsung M31 — an Exynos 9611 — the "before" case
is several seconds of blocked main thread before the first frame, which is
what the app was doing.

`CataloguePerformanceTest` holds the real 513-channel catalogue as a
fixture. The decisive assertion is not a timing — timings vary with the
machine — but a **counter**: the registry counts the patterns it compiles,
and the test asserts that looking up every channel's competition compiles
*none*. Reintroducing the per-call compilation fails the test with a
message naming the number of patterns compiled.

### What the score feed costs

The feed is ESPN's public scoreboard, asked for every competition on every
date in the window — 18 competitions × 4 dates = **72 requests** at
startup. Two things keep that affordable:

- **The requests are bounded to six at a time.** Unbounded, 72 requests at
  once saturates a phone's radio and the calls that time out are the ones
  carrying the live score. Bounded, the same fetch is *faster* — measured
  at 0.97 s against 1.71 s.
- **The two date windows are polled differently.** The live window
  (yesterday and today) changes every minute and is polled every minute. The
  fixture window (tomorrow and the day after) changes at most once a day, so
  it is fetched once and left alone until the calendar day rolls over. That
  is **49% fewer requests an hour** — 4,320 down to 2,196.

A poll that comes back empty keeps the matches that are already on screen. A
feed that answered with nothing is a failure, not an empty schedule, and
taking every card off the screen because the connection hiccuped is the
worst thing the feed can do.

## The tests

177 unit tests, in `app/src/test/`. They are the same assertions the web
app's `verify:` scripts make, so the two ports cannot drift apart silently:

| Suite                   | What it covers                                    |
| ----------------------- | ------------------------------------------------- |
| `M3uParserTest`         | Recognising a playlist, the untidy forms, the ids  |
| `CompetitionsTest`      | The registry, the clubs, the tag that bounds a channel |
| `ChannelSearchTest`     | The token scoring and the ranking                  |
| `ChannelSortTest`       | The four orders, the category pills                |
| `CataloguePerformanceTest` | The catalogue's cost, and that the lookup compiles nothing while it is used |
| `SportsApiTest`         | The scoreboard, the date windows, the merge        |
| `SportsFeedCostTest`    | The request bound, and that a failed fetch keeps the cards |
| `ProxyTest`             | The base normalisation and the idempotence          |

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

### `java.time` below Android 8

The sports code parses and formats timestamps with `java.time`, which is
only in the platform from API 26 — and the app's `minSdk` is 24. Without
desugaring the app crashes on Android 7.0 and 7.1 the moment the feed is
read, so the build enables core library desugaring and packages
`desugar_jdk_libs`. The backport's classes (`j$.time.*`) are in the
release APK's dex, which is where they have to be.
