# TV.Pro — IPTV / M3U Playlist Player

A modern, responsive web-based IPTV player. Paste a playlist URL or drop in a
local `.m3u` file, then browse, search and watch live streams in the browser.

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:5173 and click **Playlists → Load demo playlist** to try it
immediately.

| Script              | Purpose                        |
| ------------------- | ------------------------------ |
| `npm run dev`       | Start the Vite dev server      |
| `npm run build`     | Typecheck + production build  |
| `npm run preview`   | Serve the production build     |
| `npm run typecheck` | TypeScript only, no emit       |
| `npm run verify`    | Build, then run the end-to-end checks in a headless browser |
| `npm run verify:latency` | Check the live-edge math in plain Node |
| `npm run live:serve` | Serve a synthetic live HLS stream on port 8788 |

## Tech stack

- **React 18** + **TypeScript** + **Vite 5**
- **Tailwind CSS 3** — dark-mode-first, cinema palette
- **lucide-react** — icon set (no emoji used as icons)
- **hls.js** — HLS playback, loaded on demand only when an `.m3u8` stream plays

## Project structure

```
.
├── worker.js                 # Cloudflare Worker — CORS proxy
├── wrangler.toml             # Wrangler config for the Worker
├── scripts/
│   ├── live-server.mjs           # Synthetic live HLS server (verification)
│   ├── verify-live-latency.mjs   # Live-edge math, checked in plain Node
│   └── verify.mjs                # End-to-end checks in headless Chromium
├── src/
│   ├── components/
│   │   ├── ChannelListItem.tsx   # Memoised row: logo, name, group badge, favourite
│   │   ├── ChannelLogo.tsx       # Artwork with a graceful fallback glyph
│   │   ├── ChannelSidebar.tsx    # Search, status controls, category pills, channel list
│   │   ├── LiveStatus.tsx        # LIVE badge + sync-to-live control
│   │   ├── MiniPlayer.tsx        # Placeholder that holds the player's slot
│   │   ├── PlaylistLoader.tsx    # URL / file / demo loader dialog
│   │   ├── ShortcutHelp.tsx      # Keyboard shortcut cheat sheet
│   │   └── VideoPlayer.tsx       # hls.js integration + custom controls
│   ├── data/
│   │   └── demoPlaylist.ts       # Built-in demo playlist + starter playlists
│   ├── hooks/
│   │   ├── useKeyboardShortcuts.ts # Global key handling
│   │   ├── usePlaybackFallback.ts # Decides when to escalate direct → proxy
│   │   └── useStreamStatus.ts     # Batched probe state + abort orchestration
│   ├── types/
│   │   └── index.ts              # Channel, ParsedPlaylist, PlaybackError, …
│   ├── utils/
│   │   ├── liveLatency.ts        # Live-edge threshold and label math
│   │   ├── m3uParser.ts          # #EXTM3U / #EXTINF parser
│   │   ├── proxy.ts              # getProxiedUrl / isProxiedUrl helpers
│   │   ├── storage.ts            # localStorage persistence
│   │   └── streamStatus.ts       # Concurrent HEAD/GET probe engine
│   ├── App.tsx                   # Layout, state, playlist loading
│   ├── index.css                 # Tailwind layers + component classes
│   └── main.tsx
└── README.md
```

## Features

### Playlist input
- Remote `.m3u` / `.m3u8` URL, or a local file via the file picker.
- Recent playlist URLs are remembered in `localStorage` (last 10).
- A built-in demo playlist and two public starter playlists are one click away.

### M3U parser (`src/utils/m3uParser.ts`)
- Handles `#EXTM3U`, `#EXTINF`, `#EXTGRP` and ignores unknown directives.
- Extracts `name`, `url`, `tvg-logo`, `group-title`, `tvg-id`, plus any other
  `tvg-*` attributes verbatim.
- Resolves relative stream and logo URLs against the playlist URL.
- Quoted attribute values containing commas are parsed correctly.
- Duplicate `tvg-id` values are disambiguated; entries missing metadata fall back
  to a slugged id.
- Malformed entries are skipped and reported through `warnings` rather than
  throwing.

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
- hls.js for `.m3u8`, with native `<video>` playback as the fallback (MP4/WebM
  sources, and Safari/iOS which have a reliable native HLS pipeline).
- Controls: play/pause, mute, volume slider, quality selector, picture-in-picture
  and fullscreen. The bar auto-hides during playback.
- Quality menu lists the levels the manifest actually advertises.
- Buffering spinner while the stream loads.
- Distinct error states with a **Retry** button: network failure, manifest
  unavailable, unsupported format, decode error, and a mixed-content warning when
  an `http://` stream is loaded on an `https://` page.
- One automatic recovery attempt is made for network and media errors before the
  error is surfaced.
- **Smart proxy fallback** — a fatal network error on the direct URL
  automatically retries the stream through the Cloudflare Worker, with no user
  action needed. See [Playback modes](#playback-modes).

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
| `Proxy`   | Always route playlist and stream requests through the Worker.                |
| `Direct`  | Never use the proxy — a CORS-blocked channel fails with an error, as asked. |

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
playlists so segments are fetched through the proxy too.

Deploy it:

```bash
npm install -g wrangler
wrangler login
wrangler deploy
```

The app expects it at `https://play.dipraj-mitra123.workers.dev/` (see
`PROXY_BASE` in `src/utils/proxy.ts`).

Toggle it from the header globe icon, the proxy mode badge in the player, or
the **CORS proxy** selector in the playlist dialog. When the proxy is used:

- The playlist is fetched via `GET {PROXY_BASE}?url={encoded}`.
- Relative URLs inside the playlist are resolved against the **original** target,
  not the proxy URL.
- Stream URLs are wrapped so hls.js pulls segments through the proxy.
- URLs the worker already rewrote are left alone, so nothing is double-wrapped
  — `getProxiedUrl()` is idempotent.

In `Auto` mode the playlist itself is fetched directly and only individual
streams escalate to the proxy on failure. In `Force Proxy` mode the playlist is
fetched through the Worker as well.

## Notes on real playlists

Browsers enforce CORS on playlist and segment requests. If a provider does not
send `Access-Control-Allow-Origin`, the fetch fails and the app reports it
rather than silently hanging — turn on the CORS proxy in that case. Demo
channels are public HLS test streams from Mux and are not real television
channels.

## Verification

```bash
npm run verify          # build, then run the end-to-end checks
npm run verify:latency  # just the live-edge math
```

`npm run verify` drives a headless Chromium through the whole app: the
keyboard shortcuts and their guards, the LIVE badge on a live stream, the
sync-to-live control, the absence of the badge on a VOD, the mini player, and
theater mode.

The LIVE badge needs a genuine live playlist, and there isn't one to borrow:
every public HLS test stream is VOD — they all carry an `#EXT-X-ENDLIST`,
which is exactly what tells hls.js a stream has ended. So `scripts/live-server.mjs`
builds one. It takes the real segment URLs out of a Mux playlist once and then
serves a sliding window over them with no `#EXT-X-ENDLIST` and an advancing
media sequence. The media is real video; the playlist behaves like a live
one, which is what the badge reads.

The live-edge math is checked separately in plain Node — `src/utils/liveLatency.ts`
imports nothing, so it can be bundled and exercised without a browser.

