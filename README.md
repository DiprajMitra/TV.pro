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
├── src/
│   ├── components/
│   │   ├── ChannelListItem.tsx   # Memoised row: logo, name, group badge, favourite
│   │   ├── ChannelLogo.tsx       # Artwork with a graceful fallback glyph
│   │   ├── ChannelSidebar.tsx    # Search, status controls, category pills, channel list
│   │   ├── PlaylistLoader.tsx    # URL / file / demo loader dialog
│   │   └── VideoPlayer.tsx       # hls.js integration + custom controls
│   ├── data/
│   │   └── demoPlaylist.ts       # Built-in demo playlist + starter playlists
│   ├── hooks/
│   │   ├── usePlaybackFallback.ts # Decides when to escalate direct → proxy
│   │   └── useStreamStatus.ts     # Batched probe state + abort orchestration
│   ├── types/
│   │   └── index.ts              # Channel, ParsedPlaylist, PlaybackError, …
│   ├── utils/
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
