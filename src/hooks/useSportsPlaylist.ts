import { useEffect, useMemo, useState } from 'react'
import type { Channel } from '../types'
import {
  IPTV_ORG_INDEX_URL,
  IPTV_ORG_SPORTS_URL,
  parseSportsPlaylist,
} from '../utils/sportsPlaylist'
import { fetchPlaylistText, resolveProxyBase } from '../utils/proxy'
import { mergeServers } from '../utils/m3uParser'
import { loadProxyMode, loadProxySettings } from '../utils/storage'
import { loadCachedCatalogue, saveCachedCatalogue } from '../utils/sportsCache'

/** What the hook found, and how it went. */
export interface SportsPlaylistContent {
  /** The sports channels, ready to play. */
  channels: Channel[]
  /** True while the playlist is being fetched. */
  isLoading: boolean
  /** Why the playlist could not be loaded, if it could not. */
  error: string | null
  /** How many entries the whole playlist held, before the sports filter. */
  totalEntries: number
}

/**
 * Loads the iptv-org catalogue.
 *
 * The visitor arrives at a sports app; showing them an empty channel list
 * and asking them to find a playlist is the wrong first impression. So the
 * catalogue is fetched on the first visit and narrowed to the sports
 * channels.
 *
 * The fetch is deliberately lazy in one respect and eager in another: it does
 * not block the app, and it does not run again once it has succeeded. It
 * runs for every visitor, including one who has a playlist of their own —
 * the sport is the point of the app, and the fixture cards name the channels
 * that carry them.
 *
 * The sports category file is fetched rather than the whole catalogue,
 * because the two hold the same 513 sports channels and the sports file is
 * a twentieth of the size. The whole catalogue is the fallback, and it is
 * also what a viewer loads themselves when they want the other categories —
 * news, entertainment and the rest — in the grid.
 */
export function useSportsPlaylist(enabled: boolean): SportsPlaylistContent {
  /**
   * The cached catalogue, read once when the hook is created.
   *
   * The cache is what keeps a reload from re-fetching the playlist. It is
   * read even when the auto-load is off, because the hook is mounted before
   * the viewer has chosen a playlist and the cache would already be warm by
   * the time it matters.
   */
  const cached = useMemo(() => loadCachedCatalogue<Channel[]>(), [])

  const [channels, setChannels] = useState<Channel[]>(cached ?? [])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [totalEntries, setTotalEntries] = useState(0)

  /** The proxy settings, read once — they change only when the user edits them. */
  const { endpoints, activeId } = useMemo(() => loadProxySettings(), [])
  const proxyBase = useMemo(
    () => resolveProxyBase(endpoints, activeId),
    [endpoints, activeId],
  )
  const proxyMode = useMemo(() => loadProxyMode(), [])

  useEffect(() => {
    if (!enabled) return

    let cancelled = false

    const load = async () => {
      // A warm cache means the catalogue is already on screen, so there is
      // nothing to fetch. The cache is a day old at most, and the feed
      // refreshes on its own schedule.
      if (cached && cached.length > 0) return

      setIsLoading(true)
      setError(null)

      try {
        // The sports category file is fetched first, because this is a
        // sports-first app and the file is a twentieth of the size for
        // exactly the same 513 channels. It goes through the proxy because
        // the direct request would be refused by the CORS policy of some
        // browsers.
        //
        // The whole catalogue is the fallback: it holds the same sports
        // channels plus every other category, so a viewer who wants the
        // news and entertainment channels as well still gets their lineup
        // when the sports file is unreachable.
        let parsed: ReturnType<typeof parseSportsPlaylist> | null = null

        for (const url of [IPTV_ORG_SPORTS_URL, IPTV_ORG_INDEX_URL]) {
          try {
            const { text } = await fetchPlaylistText(url, proxyMode, proxyBase)
            const result = parseSportsPlaylist(text, url)

            if (result.channels.length > 0) {
              parsed = result
              break
            }
          } catch {
            // Try the next source.
          }
        }

        if (cancelled) return

        if (!parsed) {
          setError('The sports catalogue could not be loaded.')
          return
        }

        // The same channel on several servers becomes one channel with a
        // server list, so the viewer is offered the choice rather than a
        // padded list of near-duplicates.
        const merged = mergeServers(parsed.channels)
        setChannels(merged)
        setTotalEntries(parsed.totalEntries)

        // The catalogue is cached so the next load of the page does not
        // download it again.
        saveCachedCatalogue(merged)
      } catch {
        if (cancelled) return
        setError('The sports catalogue could not be loaded.')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [enabled, proxyMode, proxyBase, cached])

  return { channels, isLoading, error, totalEntries }
}
