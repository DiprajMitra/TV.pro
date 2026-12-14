import { useEffect, useMemo, useState } from 'react'
import type { Channel } from '../types'
import type { AdminChannel, AdminPlaylist, AdminState } from '../types/admin'
import { FEATURED_GROUP } from '../types/admin'
import type { FeaturedMatchLink, SportsChannel } from '../types/sports'
import {
  activePlaylists,
  fetchPublishedState,
  loadAdminState,
  publishedChannels,
} from '../utils/adminStorage'
import { activeSportsChannels, activeSportsPlaylists, sportsConfigOf } from '../utils/sportsStorage'
import { parseM3U, mergeServers } from '../utils/m3uParser'
import { fetchPlaylistText, resolveProxyBase } from '../utils/proxy'
import { loadProxySettings } from '../utils/storage'

/** How long a published-dataset fetch may take before it is abandoned. */
/**
 * The curated content the admin publishes, as the player sees it.
 */
export interface AdminContent {
  /** The hand-added streams, already pinned to the top of the list. */
  featured: Channel[]
  /** The published remote playlists, in the admin's order. */
  playlists: AdminPlaylist[]
  /** The sports playlists the admin designated for the Sports Hub. */
  sportsPlaylists: AdminPlaylist[]
  /** The sports channels the admin tagged, as channels. */
  sportsChannels: Channel[]
  /** The stream servers the admin attached to each match, keyed by match id. */
  matchServers: Map<string, FeaturedMatchLink[]>
  /** Whether a match card falls back to listing every sports channel. */
  showAllChannelsOnMatchCards: boolean
  /** True while the published dataset is being fetched. */
  isLoading: boolean
}

/**
 * Builds a channel from a curated single stream.
 *
 * The id is prefixed so it can never collide with a channel from a parsed
 * playlist, whose ids come from the provider's `tvg-id`.
 *
 * Every curated stream is filed under the featured group, so the sidebar
 * shows them together under one heading at the top. The category the admin
 * chose ("Football", "BDIX") is kept in the attributes, where the player can
 * use it for display without splitting the group apart.
 */
function toFeaturedChannel(channel: AdminChannel): Channel {
  return {
    id: `admin-${channel.id}`,
    name: channel.title,
    url: channel.url,
    logo: channel.logo,
    group: FEATURED_GROUP,
    tvgId: '',
    attributes: {
      'admin-category': channel.category,
      'admin-featured': 'true',
    },
  }
}

/**
 * Builds a channel from a curated sports channel.
 *
 * The id is prefixed so it can never collide with a channel from a parsed
 * playlist, whose ids come from the provider's `tvg-id`.
 *
 * The sport and league are kept in the attributes, where the Sports Hub can
 * use them to group the channels without splitting them out of the main
 * channel list.
 */
function toSportsChannel(channel: SportsChannel): Channel {
  return {
    id: `sports-${channel.id}`,
    name: channel.title,
    url: channel.url,
    // The channel's own proxy mode rides on the source, so the player
    // honours it rather than only recording it in an attribute.
    sources: [
      {
        url: channel.url,
        label: 'Server 1',
        proxyMode: channel.proxyMode,
        order: 0,
      },
    ],
    logo: channel.logo,
    group: 'Sports',
    tvgId: '',
    attributes: {
      'sports-sport': channel.sport,
      'sports-league': channel.league,
      'sports-proxy-mode': channel.proxyMode,
    },
  }
}

/**
 * Loads the curated content the admin has published.
 *
 * The published dataset is read from the shared store when one is configured
 * and reachable; otherwise the browser's own copy is used. Both are read-only
 * here — the player never writes to the curated dataset.
 */
export function useAdminContent(syncEndpoint: string): AdminContent {
  const [state, setState] = useState<AdminState>(() => loadAdminState())
  const [isLoading, setIsLoading] = useState(false)

  /** The playlists that are published. */
  const playlists = useMemo(() => activePlaylists(state), [state])

  /** The curated single streams. */
  const featured = useMemo(() => publishedChannels(state), [state])

  /** The sports configuration the admin published. */
  const sports = useMemo(() => sportsConfigOf(state), [state])

  /** The sports playlists that are published. */
  const sportsPlaylists = useMemo(() => activeSportsPlaylists(sports), [sports])

  /** The sports channels that are published. */
  const sportsChannels = useMemo(
    () => activeSportsChannels(sports).map(toSportsChannel),
    [sports],
  )

  /**
   * The stream servers attached to each match, keyed by match id.
   *
   * A map rather than a flat list, because the hub looks the servers up by
   * match on every card it renders.
   */
  const matchServers = useMemo(() => {
    const map = new Map<string, FeaturedMatchLink[]>()
    for (const link of sports.matchLinks) {
      const existing = map.get(link.matchId)
      if (existing) existing.push(link)
      else map.set(link.matchId, [link])
    }
    for (const list of map.values()) list.sort((a, b) => a.order - b.order)
    return map
  }, [sports.matchLinks])

  // Read the published dataset once on mount, and again whenever the endpoint
  // changes (the admin may have reconfigured it in another tab).
  useEffect(() => {
    let cancelled = false

    const load = async () => {
      if (!syncEndpoint) {
        setState(loadAdminState())
        return
      }

      setIsLoading(true)

      try {
        const published = await fetchPublishedState(syncEndpoint)
        if (cancelled) return

        // The shared store is unreachable — fall back to the local copy
        // rather than showing the viewer nothing.
        if (!published) {
          setState(loadAdminState())
          return
        }

        // The store answered, but it holds nothing. An empty store means
        // "nothing has been published yet", not "the published content is
        // empty" — and treating it as the latter would hide the admin's
        // own dataset from the very device that is about to publish it,
        // because the moment the endpoint is configured the store shadows
        // the local copy.
        const sports = sportsConfigOf(published)
        const empty =
          published.playlists.length === 0 &&
          published.channels.length === 0 &&
          sports.playlists.length === 0 &&
          sports.channels.length === 0

        setState(empty ? loadAdminState() : published)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [syncEndpoint])

  /**
   * The curated single streams as channels.
   *
   * The admin's own order is preserved, and the list is the head of the
   * channel list in the player.
   */
  const featuredChannels = useMemo(
    () => featured.map((channel) => toFeaturedChannel(channel)),
    [featured],
  )

  return {
    featured: featuredChannels,
    playlists,
    sportsPlaylists,
    sportsChannels,
    matchServers,
    showAllChannelsOnMatchCards: sports.showAllChannelsOnMatchCards,
    isLoading,
  }
}

/**
 * The proxy base the curated playlists are fetched through.
 *
 * The curated playlists are fetched by the *viewer*, on the viewer's own
 * device, with the viewer's own proxy configuration. That is deliberate: the
 * admin publishes a URL, not a copy of the playlist, and the provider may
 * well need a proxy the admin's browser happened to have and the visitor's
 * does not.
 *
 * Read once per mount — the endpoints change only when the user edits them,
 * and the curated playlists are re-fetched when the dataset changes anyway.
 */
function useCuratedProxyBase(): string | undefined {
  const { endpoints, activeId } = useMemo(() => loadProxySettings(), [])

  return useMemo(
    () => resolveProxyBase(endpoints, activeId),
    [endpoints, activeId],
  )
}

/**
 * Parses a curated playlist and returns its channels.
 *
 * The channels are appended to whatever the viewer has loaded themselves, so
 * the admin's playlists add to the list rather than replace it.
 */
export function useAdminPlaylistChannels(
  playlists: AdminPlaylist[],
): { channels: Channel[]; isLoading: boolean; error: string | null } {
  const [channels, setChannels] = useState<Channel[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /** The identity of the current playlist set, used to avoid refetching. */
  const key = useMemo(() => playlists.map((playlist) => playlist.id).join('|'), [playlists])

  /** The proxy the curated playlists are fetched through. */
  const proxyBase = useCuratedProxyBase()

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      if (playlists.length === 0) {
        setChannels([])
        setError(null)
        return
      }

      setIsLoading(true)
      setError(null)

      const collected: Channel[] = []
      const takenIds = new Set<string>()
      const failures: string[] = []

      for (const playlist of playlists) {
        try {
          // The URL's extension is never consulted, and the fetch is not a
          // bare CORS request: a provider that sends no
          // `Access-Control-Allow-Origin` would otherwise yield nothing at
          // all, silently. In `auto` mode the direct attempt is tried first
          // and the proxy is the fallback, so a provider that does send the
          // header is never proxied needlessly.
          const { text } = await fetchPlaylistText(
            playlist.url,
            playlist.proxyMode,
            proxyBase,
          )
          const parsed = parseM3U(text, playlist.url)

          // The same channel on several servers becomes one channel with a
          // server list, so the viewer is offered the choice rather than a
          // padded list of near-duplicates.
          for (const channel of mergeServers(parsed.channels)) {
            // The admin's channels and the playlist's channels must not
            // collide, so the parsed ids are namespaced by the playlist.
            const id = `admin-${playlist.id}-${channel.id}`
            if (takenIds.has(id)) continue
            takenIds.add(id)
            collected.push({ ...channel, id })
          }
        } catch {
          failures.push(`${playlist.name}: could not be fetched`)
        }
      }

      if (cancelled) return

      setChannels(collected)
      if (failures.length > 0) {
        setError(failures.join(' · '))
      }
      setIsLoading(false)
    }

    void load()

    return () => {
      cancelled = true
    }
    // `key` is the identity of the playlist set; the objects themselves are
    // re-created on every dataset change, which would refetch needlessly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, proxyBase])

  return { channels, isLoading, error }
}

/**
 * Parses the sports playlists and returns their channels.
 *
 * These are the channels the Sports Hub's strip and fallback list are built
 * from. They are namespaced by the playlist, exactly like the general
 * curated playlists, so the same `tvg-id` appearing in two providers cannot
 * collide.
 */
export function useSportsPlaylistChannels(
  playlists: AdminPlaylist[],
): { channels: Channel[]; isLoading: boolean; error: string | null } {
  const [channels, setChannels] = useState<Channel[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /** The identity of the current playlist set, used to avoid refetching. */
  const key = useMemo(() => playlists.map((playlist) => playlist.id).join('|'), [playlists])

  /** The proxy the curated playlists are fetched through. */
  const proxyBase = useCuratedProxyBase()

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      if (playlists.length === 0) {
        setChannels([])
        setError(null)
        return
      }

      setIsLoading(true)
      setError(null)

      const collected: Channel[] = []
      const takenIds = new Set<string>()
      const failures: string[] = []

      for (const playlist of playlists) {
        try {
          // The same rule as the general curated playlists: the direct
          // request is tried first, and the proxy is the fallback for a
          // provider that sends no CORS headers.
          const { text } = await fetchPlaylistText(
            playlist.url,
            playlist.proxyMode,
            proxyBase,
          )
          const parsed = parseM3U(text, playlist.url)

          for (const channel of mergeServers(parsed.channels)) {
            const id = `sports-${playlist.id}-${channel.id}`
            if (takenIds.has(id)) continue
            takenIds.add(id)
            collected.push({
              ...channel,
              id,
              // The playlist's own group would scatter the sports channels
              // across the sidebar's categories; they are filed under
              // "Sports" so the hub can find them by name.
              group: 'Sports',
              attributes: {
                ...channel.attributes,
                'sports-source': playlist.name,
              },
            })
          }
        } catch {
          failures.push(`${playlist.name}: could not be fetched`)
        }
      }

      if (cancelled) return

      setChannels(collected)
      if (failures.length > 0) {
        setError(failures.join(' · '))
      }
      setIsLoading(false)
    }

    void load()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, proxyBase])

  return { channels, isLoading, error }
}
