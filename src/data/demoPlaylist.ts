/**
 * A small, self-contained demo playlist.
 *
 * The streams below are public sample HLS assets used for demonstration
 * purposes — they are not real IPTV channels. Channel artwork is embedded as
 * inline SVG data URIs so the demo renders identically with no network
 * dependency and no CORS problems.
 */

/** Builds an inline SVG data URI badge for a demo channel. */
function badge(label: string, from: string, to: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#g)"/><text x="32" y="41" font-family="Poppins,Arial,sans-serif" font-size="26" font-weight="700" fill="#ffffff" text-anchor="middle">${label}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export const DEMO_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="demo-ent-1" tvg-name="Big Buck Bunny" tvg-logo="${badge('BBB', '#E11D48', '#7F1D1D')}" group-title="Entertainment",Big Buck Bunny
https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8
#EXTINF:-1 tvg-id="demo-mov-1" tvg-name="Sintel" tvg-logo="${badge('SN', '#4338CA', '#1E1B4B')}" group-title="Movies",Sintel
https://test-streams.mux.dev/pts_shift/master.m3u8
#EXTINF:-1 tvg-id="demo-spt-1" tvg-name="Tears of Steel" tvg-logo="${badge('ToS', '#0EA5E9', '#0F0F23')}" group-title="Sports",Tears of Steel
https://test-streams.mux.dev/pts_shift/master.m3u8
#EXTINF:-1 tvg-id="demo-doc-1" tvg-name="Elephants Dream" tvg-logo="${badge('ED', '#22C55E', '#064E3B')}" group-title="Documentary",Elephants Dream
https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8
`

/** Public IPTV playlists commonly used as a starting point for new users. */
export const STARTER_PLAYLISTS: { label: string; url: string }[] = [
  {
    // The sports category on its own: the same 513 sports channels in a
    // twentieth of the size of the whole catalogue, for a viewer who only
    // wants the sport. This is the first entry because it is what the app
    // loads on its own.
    label: 'IPTV-org Sports',
    url: 'https://iptv-org.github.io/iptv/categories/sports.m3u',
  },
  {
    // The whole iptv-org catalogue. Worth offering for a viewer who wants
    // the other categories in the grid — news, entertainment and the rest —
    // which the sports file does not carry.
    label: 'IPTV-org (global aggregation)',
    url: 'https://iptv-org.github.io/iptv/index.m3u',
  },
  {
    label: 'Mux test stream',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  },
]
