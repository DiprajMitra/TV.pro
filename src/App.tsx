import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Globe,
  Home,
  Keyboard,
  ListVideo,
  Loader2,
  Menu,
  PictureInPicture2,
  RefreshCw,
  Rss,
  Settings,
  Star,
  Trophy,
  Tv as TvIcon,
  X,
} from 'lucide-react'
import VideoPlayer from './components/VideoPlayer'
import type { VideoPlayerHandle } from './components/VideoPlayer'
import MiniPlayer from './components/MiniPlayer'
import ChannelSidebar from './components/ChannelSidebar'
import ChannelListItem from './components/ChannelListItem'
import PlaylistLoader from './components/PlaylistLoader'
import ProxySwitcher from './components/ProxySwitcher'
import SettingsModal from './components/SettingsModal'
import ShortcutHelp from './components/ShortcutHelp'
import EpgPanel from './components/EpgPanel'
import ServerSwitcher from './components/ServerSwitcher'
import SportsHub from './components/sports/SportsHub'
import DashboardView from './components/DashboardView'
import type {
  Channel,
  ParsedPlaylist,
  PlaybackError,
  PlaylistSource,
  ProxyEndpoint,
  ProxyMode,
  StreamSource,
} from './types'
import type { FeaturedMatchLink } from './types/sports'
import { PROXY_MODE_LABELS } from './types'
import { looksLikePlaylist, mergeServers, parseM3U } from './utils/m3uParser'
import {
  fetchPlaylistText,
  resolveProxyBase,
  setKnownProxyBases,
  unwrapProxiedUrl,
} from './utils/proxy'
import {
  loadActivePlaylistId,
  loadActiveProxyId,
  loadFavorites,
  loadHideOffline,
  loadLastChannel,
  loadPlaylists,
  loadProxyEndpoints,
  loadProxyMode,
  loadRecentChannels,
  loadTheaterMode,
  removePlaylist,
  rememberRecentChannel,
  renamePlaylist,
  saveActivePlaylistId,
  saveActiveProxyId,
  saveFavorites,
  saveHideOffline,
  saveLastChannel,
  savePlaylists,
  saveProxyEndpoints,
  saveProxyMode,
  saveTheaterMode,
  setPlaylistEpgUrl,
  upsertPlaylist,
} from './utils/storage'
import { searchChannels } from './utils/channelSearch'
import { channelIsInCategory } from './utils/channelSort'
import { useStreamStatus } from './hooks/useStreamStatus'
import { useEpg } from './hooks/useEpg'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useAdminContent, useAdminPlaylistChannels, useSportsPlaylistChannels } from './hooks/useAdminContent'
import { loadSyncEndpoint } from './utils/adminStorage'
import { DEMO_PLAYLIST } from './data/demoPlaylist'
import { useInstallPrompt } from './hooks/useInstallPrompt'
import { useSportsPlaylist } from './hooks/useSportsPlaylist'

export default function App() {
  /**
   * The channels from the playlist the viewer loaded themselves.
   *
   * Kept apart from the curated channels the admin publishes, so the two can
   * be merged in one place and the featured ones can be pinned on top.
   */
  const [userChannels, setUserChannels] = useState<Channel[]>([])
  const [playlistMeta, setPlaylistMeta] = useState<Omit<ParsedPlaylist, 'channels'>>({
    totalEntries: 0,
    warnings: [],
  })
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeGroup, setActiveGroup] = useState('All')
  const [favorites, setFavorites] = useState<Set<string>>(new Set())
  const [playlists, setPlaylists] = useState<PlaylistSource[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [playlistError, setPlaylistError] = useState<string | null>(null)
  const [loaderOpen, setLoaderOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [playbackError, setPlaybackError] = useState<PlaybackError | null>(null)
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false)
  const [proxyMode, setProxyMode] = useState<ProxyMode>('auto')
  const [proxyEndpoints, setProxyEndpoints] = useState<ProxyEndpoint[]>([])
  const [activeProxyId, setActiveProxyId] = useState('')
  /**
   * The proxy endpoint the current playlist is pinned to.
   *
   * `null` means the playlist follows the global selection, which is what
   * every playlist uses until the user assigns one explicitly.
   */
  const [playlistProxyId, setPlaylistProxyId] = useState<string | null>(null)
  /**
   * The URL of the playlist that is currently loaded.
   *
   * Empty when no playlist is loaded — the demo playlist and an uploaded
   * file have no URL to match a saved entry against.
   */
  const [activePlaylistUrl, setActivePlaylistUrl] = useState('')
  /**
   * The id of the saved playlist that is currently loaded.
   *
   * Null when the loaded playlist is not a saved one — the demo playlist and an
   * uploaded file have no saved entry to point at.
   */
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null)
  /**
   * Bumped to force a re-fetch of the guide for the same URL.
   *
   * A refresh re-fetches the playlist *and* its guide, because a guide that was
   * fetched yesterday is exactly as stale as the playlist was.
   */
  const [epgRefreshToken, setEpgRefreshToken] = useState(0)
  const [hideOffline, setHideOffline] = useState(false)
  const [theaterMode, setTheaterMode] = useState(false)
  /**
   * The recently watched channel ids, newest first.
   *
   * Kept in state so the "Recent" group updates the moment a channel is
   * watched, rather than only after a reload.
   */
  const [recentChannelIds, setRecentChannelIds] = useState<string[]>([])
  /**
   * True for a moment after a stream URL was copied.
   *
   * The button shows a check instead of a copy icon, so the viewer knows the
   * copy worked without having to look for a toast.
   */
  const [copiedUrl, setCopiedUrl] = useState(false)
  /**
   * Which of the active channel's servers is playing.
   *
   * Zero is the channel's primary URL. The index resets whenever a new
   * channel is picked, because a server index that belonged to the previous
   * channel would point at an unrelated stream.
   */
  const [sourceIndex, setSourceIndex] = useState(0)
  /**
   * True while the viewport is narrower than the desktop breakpoint.
   *
   * The sidebar is a slide-over drawer below the breakpoint and a permanent
   * column above it, and the two need different handling: a closed drawer
   * has to be taken out of the accessibility tree, while a collapsed desktop
   * column simply is not there.
   */
  const [isNarrow, setIsNarrow] = useState(false)
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false)
  const [isLiveStream, setIsLiveStream] = useState(false)
  const [miniPlayerEnabled, setMiniPlayerEnabled] = useState(false)
  const [playerOutOfView, setPlayerOutOfView] = useState(false)
  const [pipActive, setPiPActive] = useState(false)

  /**
   * Which view the main stage is showing.
   *
   * `home` is the sports-first dashboard — the matches that are on right now,
   * the categories, and the channel grid. `channels` is the ordinary channel
   * list; `sports` is the Sports Hub.
   *
   * The dashboard is the default because a visitor arrives at a sports app.
   * The old first screen was a channel list and a "load a playlist" message,
   * which is the wrong first impression.
   */
  const [view, setView] = useState<'home' | 'channels' | 'sports'>('home')

  /**
   * The shared-store endpoint the curated content is read from.
   *
   * Read once: it is a build-time value or a stored setting, and neither
   * changes while the player is open.
   */
  const syncEndpoint = useMemo(() => loadSyncEndpoint(), [])

  /**
   * Whether the browser has offered to install the app.
   *
   * The button only appears when it can actually do something — a disabled
   * "Install" button in a browser that will never install anything is worse
   * than no button.
   */
  const installPrompt = useInstallPrompt()

  /**
   * The curated content published through the admin dashboard.
   *
   * It is read-only here: the dashboard owns it, and the player only consumes
   * it. The featured streams and the curated playlists are merged into the
   * channel list below.
   */
  const adminContent = useAdminContent(syncEndpoint)
  const adminPlaylistChannels = useAdminPlaylistChannels(adminContent.playlists)

  /**
   * The channels of the M3U playlists the admin designated as sports content.
   *
   * These feed the Sports Hub *and* the sidebar. A playlist the admin added
   * under the Sports tab is a normal playlist to the viewer, and a list they
   * cannot reach is a list that did not load.
   */
  const sportsPlaylistChannels = useSportsPlaylistChannels(adminContent.sportsPlaylists)

  /**
   * The sports catalogue, fetched on the first visit.
   *
   * A visitor arrives at a sports app. Showing them an empty channel list
   * and asking them to go and find a playlist is the wrong first impression,
   * so the iptv-org sports channels are fetched for them and narrowed to the
   * sports entries.
   *
   * The fetch is unconditional. A viewer who has chosen a playlist of their
   * own still gets the sports catalogue alongside it, because the whole
   * point of the app is the sport: the upcoming fixtures name the channels
   * that carry them, and those channels have to be in the list for the
   * shortcut to mean anything. The channels are namespaced, so they cannot
   * collide with the viewer's own.
   */
  const autoSports = useSportsPlaylist(true)

  /**
   * Whether the channel catalogue is still on its way.
   *
   * The sidebar says so rather than showing an empty list, because an empty
   * list and a list that has not arrived look the same from the outside and
   * only one of them is a problem.
   */
  const isCatalogueLoading =
    autoSports.isLoading ||
    adminContent.isLoading ||
    sportsPlaylistChannels.isLoading

  /**
   * Why a published playlist could not be loaded, if one could not.
   *
   * A curated playlist that fails is silent otherwise: the sidebar is simply
   * shorter, and "this provider is down" is indistinguishable from "this
   * provider was never published".
   */
  const curatedLoadError =
    adminPlaylistChannels.error ?? sportsPlaylistChannels.error

  /**
   * Every channel the viewer can watch.
   *
   * The curated streams come first, then the channels from the admin's
   * published playlists, then the viewer's own playlist. The featured streams
   * are pinned to the top on purpose: a live match that is on right now is
   * worth more than two thousand catalogue entries.
   *
   * The curated playlists' channels are namespaced by the admin, so they can
   * never collide with the viewer's own — the ids come from the provider's
   * `tvg-id`, and two providers routinely use the same one.
   */
  const channels = useMemo(() => {
    const curated = adminPlaylistChannels.channels
    const featured = adminContent.featured
    const sports = sportsPlaylistChannels.channels

    // A channel that appears in both the curated and the viewer's own list is
    // only shown once — the curated copy wins, because it is the one the
    // admin curated.
    const curatedIds = new Set([...featured, ...curated, ...sports].map((channel) => channel.id))

    return [
      ...featured,
      ...curated,
      ...sports,
      // The auto-loaded sports catalogue. It is namespaced so it cannot
      // collide with a channel from the viewer's own playlist, whose ids
      // come from the provider's `tvg-id`.
      ...autoSports.channels.map((channel) => ({ ...channel, id: `auto-${channel.id}` })),
      ...userChannels.filter((channel) => !curatedIds.has(channel.id)),
    ]
  }, [
    adminContent.featured,
    adminPlaylistChannels.channels,
    sportsPlaylistChannels.channels,
    autoSports.channels,
    userChannels,
  ])

  /**
   * The recently watched channels that still exist.
   *
   * An id that no longer resolves — the playlist was replaced, or the channel
   * was renamed out from under it — is dropped rather than shown as a blank.
   */
  const recentChannels = useMemo(() => {
    if (recentChannelIds.length === 0) return []
    const byId = new Map(channels.map((channel) => [channel.id, channel]))
    return recentChannelIds
      .map((id) => byId.get(id))
      .filter((channel): channel is Channel => channel !== undefined)
  }, [recentChannelIds, channels])

  /**
   * The channels the Sports Hub offers.
   *
   * They come from two places: the sports channels the admin tagged by hand,
   * and the channels of the M3U playlists the admin designated as sports
   * content. The hand-tagged ones come first — they are the ones the admin
   * picked deliberately.
   */

  const sportsChannels = useMemo(() => {
    const curated = adminContent.sportsChannels
    const fromPlaylists = sportsPlaylistChannels.channels

    // A channel that is in both lists is shown once.
    const curatedIds = new Set(curated.map((channel) => channel.id))

    return [
      ...curated,
      ...fromPlaylists.filter((channel) => !curatedIds.has(channel.id)),
      // The auto-loaded catalogue, namespaced so it cannot collide.
      ...autoSports.channels.map((channel) => ({ ...channel, id: `auto-${channel.id}` })),
    ]
  }, [adminContent.sportsChannels, sportsPlaylistChannels.channels, autoSports.channels])

  /** The player's imperative handle, used by the keyboard shortcuts. */
  const playerRef = useRef<VideoPlayerHandle>(null)

  /** The scrolling main column, used as the observer's root. */
  const mainRef = useRef<HTMLElement>(null)

  /**
   * The player's slot in the page flow, measured to decide whether it is
   * still on screen.
   *
   * The player's own container is `position: fixed` in mini mode, so
   * measuring it would report a docked player as sitting at the bottom of
   * the screen and undock it again — the two states would flip back and
   * forth on every scroll. The slot stays where it is when the player
   * docks, so measuring it is safe.
   */
  const playerStageRef = useRef<HTMLDivElement | null>(null)

  // The player hands its slot over as soon as it is mounted, so the
  // measurement below has something to measure even before the first
  // scroll event.
  const attachPlayerStage = useCallback((element: HTMLDivElement | null) => {
    playerStageRef.current = element
  }, [])


  /** Stream status per channel id, plus the batch probe runner. */
  const streamStatus = useStreamStatus()

  /** Adapter so the player's (error) => void callback can drive React state. */
  const handlePlaybackError = useCallback((error: PlaybackError) => {
    setPlaybackError(error)
  }, [])

  /** Updates the proxy mode and persists it. */
  const changeProxyMode = useCallback((mode: ProxyMode) => {
    setProxyMode(mode)
    saveProxyMode(mode)
    // A route change invalidates every verdict collected under the old one.
    streamStatus.reset()
  }, [streamStatus.reset])

  /**
   * The endpoint a request should be routed through right now.
   *
   * A playlist pinned to a specific endpoint wins over the global
   * selection; otherwise the globally selected endpoint is used.
   */
  const activeProxy = useMemo(() => {
    const pinned = playlistProxyId
      ? proxyEndpoints.find((endpoint) => endpoint.id === playlistProxyId)
      : undefined
    const global = proxyEndpoints.find((endpoint) => endpoint.id === activeProxyId)
    return pinned ?? global ?? proxyEndpoints[0]
  }, [proxyEndpoints, activeProxyId, playlistProxyId])

  /** The base URL of the endpoint currently in use. */
  const activeProxyBase = activeProxy?.url

  /**
   * The guide URL of the playlist that is currently loaded.
   *
   * Derived from the active playlist rather than kept in its own state, so
   * switching playlists changes the guide automatically and switching to a
   * playlist without one clears it. Empty means "no guide" — the panel is
   * not rendered at all.
   */
  const activePlaylistEpgUrl = useMemo(() => {
    if (!activePlaylistId) return ''
    return playlists.find((playlist) => playlist.id === activePlaylistId)?.epgUrl ?? ''
  }, [activePlaylistId, playlists])

  /**
   * Applies a new endpoint list.
   *
   * The list is also registered with the proxy helpers, so that URLs already
   * routed through any of these endpoints are recognised as proxied and are
   * not wrapped a second time.
   *
   * If the active endpoint is no longer in the list, the selection moves to
   * the first remaining endpoint — the app always needs somewhere to route
   * through.
   */
  const applyProxyEndpoints = useCallback(
    (endpoints: ProxyEndpoint[]) => {
      setProxyEndpoints(endpoints)
      saveProxyEndpoints(endpoints)
      setKnownProxyBases(endpoints.map((endpoint) => endpoint.url))

      setActiveProxyId((current) => {
        if (endpoints.some((endpoint) => endpoint.id === current)) return current
        const fallback = endpoints[0]?.id
        if (fallback) saveActiveProxyId(fallback)
        return fallback ?? current
      })
    },
    [],
  )

  /** Selects the globally active proxy endpoint. */
  const changeActiveProxy = useCallback(
    (id: string) => {
      setActiveProxyId(id)
      saveActiveProxyId(id)
      // Verdicts collected through the old proxy say nothing about the new one.
      streamStatus.reset()
    },
    [streamStatus.reset],
  )

  /**
   * Pins the current playlist to a proxy endpoint.
   *
   * Passing null clears the pin, so the playlist follows the global
   * selection again. The pin is written to the saved playlist too, so it
   * survives a reload and is reapplied when the playlist is loaded again.
   */
  const changePlaylistProxy = useCallback(
    (id: string | null) => {
      setPlaylistProxyId(id)
      // The streams themselves are re-routed by the player's effect, but any
      // status verdict gathered through the old proxy is now stale.
      streamStatus.reset()
    },
    [streamStatus.reset],
  )

  /**
   * Pins the playlist that is currently loaded to a proxy endpoint.
   *
   * Unlike {@link changePlaylistProxy}, this also writes the pin to the
   * saved playlist, so it is reapplied the next time that playlist loads.
   */
  const pinCurrentPlaylist = useCallback(
    (id: string | null) => {
      changePlaylistProxy(id)

      setPlaylists((current) => {
        const next = current.map((playlist) =>
          playlist.url === activePlaylistUrl ? { ...playlist, proxyId: id } : playlist,
        )
        savePlaylists(next)
        return next
      })
    },
    [changePlaylistProxy, activePlaylistUrl],
  )

  /**
   * Pins a saved playlist to a proxy endpoint.
   *
   * The assignment is stored with the playlist, so it survives a reload and
   * is reapplied whenever that playlist is loaded. When the changed playlist
   * is the one currently loaded, its live pin follows too.
   */
  const changeSavedPlaylistProxy = useCallback(
    (playlistId: string, id: string | null) => {
      setPlaylists((current) => {
        const next = current.map((playlist) =>
          playlist.id === playlistId ? { ...playlist, proxyId: id } : playlist,
        )
        savePlaylists(next)

        // The live playlist follows its saved entry, so changing the pin of
        // the playlist on screen takes effect immediately.
        if (next.some((playlist) => playlist.id === playlistId && playlist.url === activePlaylistUrl)) {
          setPlaylistProxyId(id)
        }

        return next
      })
    },
    [activePlaylistUrl],
  )

  const sidebarRef = useRef<HTMLDivElement>(null)

  // Hydrate persisted state once on mount.
  useEffect(() => {
    setFavorites(new Set(loadFavorites()))
    setPlaylists(loadPlaylists())
    setProxyMode(loadProxyMode())
    setHideOffline(loadHideOffline())
    setTheaterMode(loadTheaterMode())
    setActivePlaylistId(loadActivePlaylistId())
    setRecentChannelIds(loadRecentChannels())

    const endpoints = loadProxyEndpoints()
    const activeId = loadActiveProxyId(endpoints)
    setProxyEndpoints(endpoints)
    setActiveProxyId(activeId)
    // Write the configuration out on first load, so the defaults become an
    // explicit, inspectable configuration rather than an implicit fallback.
    saveProxyEndpoints(endpoints)
    saveActiveProxyId(activeId)
    // Register the configured proxies so already-proxied URLs are not
    // wrapped a second time.
    setKnownProxyBases(endpoints.map((endpoint) => endpoint.url))
  }, [])

  /** Parses playlist text and installs the resulting channels. */
  const applyPlaylist = useCallback(
    (text: string, sourceUrl?: string, proxied = false, playlistId?: string | null) => {
      const parsed = parseM3U(text, sourceUrl)

      if (parsed.channels.length === 0) {
        setPlaylistError(
          'No playable channels were found in that playlist. Check that the file contains #EXTINF entries.',
        )
        return false
      }

      // Channels keep their *original* stream URL, so that switching the
      // proxy endpoint later re-routes them instead of leaving them pinned
      // to whichever endpoint happened to be active at load time.
      //
      // A playlist fetched through the proxy comes back with its URLs
      // rewritten to point at the proxy (the worker does this so segments
      // are fetched through it too). Those are unwrapped back to their
      // origin, so the proxy can be applied afresh at request time.
      const channels = mergeServers(
        parsed.channels.map((channel) => {
          const original = proxied ? unwrapProxiedUrl(channel.url) : null
          if (!original) return channel
          // The server list has to be unwrapped too, or the backup servers
          // would still point at the proxy the playlist happened to be
          // fetched through.
          const sources = channel.sources?.map((source) => ({
            ...source,
            // `unwrapProxiedUrl` returns null when the URL was not a
            // proxied one, which means it is already the origin's own URL.
            url: unwrapProxiedUrl(source.url) ?? source.url,
          }))
          return { ...channel, url: original, sources }
        }),
      )

      setUserChannels(channels)
      setPlaylistMeta({ totalEntries: parsed.totalEntries, warnings: parsed.warnings })
      setPlaylistError(null)
      setSearchQuery('')
      setActiveGroup('All')
      setShowFavoritesOnly(false)
      setSidebarOpen(false)
      // Remember which playlist is loaded, so its proxy pin can be found
      // among the saved playlists.
      setActivePlaylistUrl(sourceUrl ?? '')
      setActivePlaylistId(playlistId ?? null)
      saveActivePlaylistId(playlistId ?? null)

      // Verdict collected for the previous playlist says nothing about this one.
      streamStatus.reset()

      // Auto-select the first channel so the player is never empty on desktop.
      setActiveChannel((current) => {
        if (current && channels.some((c) => c.id === current.id)) return current
        return channels[0]
      })

      return true
    },
    [streamStatus.reset],
  )

  /** Loads the demo playlist bundled with the app. */
  const loadDemo = useCallback(() => {
    applyPlaylist(DEMO_PLAYLIST, undefined, proxyMode === 'proxy', 'pl-demo')
    setLoaderOpen(false)
  }, [applyPlaylist, proxyMode])

  /**
   * Fetches a remote playlist URL.
   *
   * @param url     The playlist URL.
   * @param label   The name to save the playlist under. When omitted, the
   *                name already saved for the URL is kept, and failing that
   *                the hostname is used.
   * @param proxyId The endpoint to route this playlist through. When
   *                omitted, the pin saved with the playlist is used, and
   *                failing that the globally selected endpoint.
   */
  const loadFromUrl = useCallback(
    async (url: string, label?: string, proxyId?: string | null) => {
      setIsLoading(true)
      setPlaylistError(null)

      // Whether the fetch ended up going through the proxy. Declared out here
      // so the error message can tell the two failures apart.
      let viaProxy = proxyMode === 'proxy'

      // A playlist pinned to an endpoint uses it for both the playlist fetch
      // and its streams; otherwise the global selection applies.
      const saved = playlists.find((playlist) => playlist.url === url)
      const effectiveProxyId = proxyId !== undefined ? proxyId : (saved?.proxyId ?? null)
      // A name the user typed wins; otherwise the name the playlist was
      // already saved under is kept, so re-loading never renames it.
      const effectiveLabel = label?.trim() || saved?.label || undefined
      const proxyBase = resolveProxyBase(proxyEndpoints, activeProxyId, effectiveProxyId)

      try {
        // The URL's extension is never consulted: playlists are routinely
        // served as `.txt` or from an extensionless path. The body is read as
        // text and judged by its content. In `auto` mode a failed direct
        // request is retried through the proxy, since a CORS block is the
        // common reason a direct fetch fails.
        const { text, viaProxy: routedViaProxy } = await fetchPlaylistText(url, proxyMode, proxyBase)
        viaProxy = routedViaProxy

        if (!looksLikePlaylist(text)) {
          throw new Error('That URL did not return an M3U playlist.')
        }

        // Relative URLs inside the playlist must resolve against the original
        // target, not the proxy URL, or they would point at the proxy itself.
        if (applyPlaylist(text, url, viaProxy, saved?.id ?? `pl-${url}`)) {
          setPlaylists((current) => {
            const next = upsertPlaylist(current, {
              id: saved?.id ?? `pl-${url}`,
              label: effectiveLabel,
              url,
              proxyId: effectiveProxyId,
            })
            savePlaylists(next)
            return next
          })
          // The playlist now follows the endpoint it was loaded through.
          setPlaylistProxyId(effectiveProxyId)
          setLoaderOpen(false)
        }
      } catch (error) {
        const message =
          error instanceof TypeError
            ? viaProxy
              ? 'Could not reach the CORS proxy. Check that the endpoint is deployed and reachable.'
              : 'Could not reach that URL. The server may block cross-origin (CORS) requests from the browser — switch the proxy mode to "Force Proxy" and try again.'
            : error instanceof Error
              ? error.message
              : 'Unknown error while loading the playlist.'
        setPlaylistError(message)
      } finally {
        setIsLoading(false)
      }
    },
    [applyPlaylist, proxyMode, proxyEndpoints, activeProxyBase, playlists],
  )

  /** Reads a locally uploaded .m3u file. */
  const loadFromFile = useCallback(
    async (file: File) => {
      setIsLoading(true)
      setPlaylistError(null)

      try {
        const text = await file.text()
        // A local playlist still points at remote streams, so those still need
        // the proxy when it is enabled.
        if (applyPlaylist(text, undefined, proxyMode === 'proxy', `pl-file-${file.name}`)) {
          setPlaylists((current) => {
            const next = upsertPlaylist(current, {
              id: `pl-file-${file.name}`,
              label: file.name,
              url: `file://${file.name}`,
            })
            savePlaylists(next)
            return next
          })
          setLoaderOpen(false)
        }
      } catch {
        setPlaylistError('Could not read that file.')
      } finally {
        setIsLoading(false)
      }
    },
    [applyPlaylist, proxyMode, activeProxyBase],
  )

  const removeSavedPlaylist = useCallback((id: string) => {
    setPlaylists((current) => {
      const next = removePlaylist(current, id)
      savePlaylists(next)
      return next
    })
  }, [])

  /** Renames a saved playlist and persists the change. */
  const renameSavedPlaylist = useCallback((id: string, label: string) => {
    setPlaylists((current) => {
      const next = renamePlaylist(current, id, label)
      savePlaylists(next)
      return next
    })
  }, [])

  /** Sets or clears a saved playlist's guide URL and persists the change. */
  const changePlaylistEpg = useCallback((id: string, epgUrl: string) => {
    setPlaylists((current) => {
      const next = setPlaylistEpgUrl(current, id, epgUrl)
      savePlaylists(next)
      return next
    })
  }, [])

  /**
   * Re-fetches a saved playlist and its guide.
   *
   * The label and the guide URL are left alone — the user configured them,
   * and a refresh is about the content, not the configuration. The guide is
   * re-fetched too, because a guide that was fetched yesterday is exactly as
   * stale as the playlist was.
   */
  const refreshPlaylist = useCallback(
    async (id: string) => {
      const playlist = playlists.find((entry) => entry.id === id)
      if (!playlist) return

      await loadFromUrl(playlist.url, playlist.label, playlist.proxyId)
      setEpgRefreshToken((token) => token + 1)
    },
    [playlists, loadFromUrl],
  )

  /**
   * The guide for the playlist on screen.
   *
   * The guide follows the same proxy rule as the playlist: direct in auto and
   * direct mode, through the proxy when the user forces it.
   */
  const epg = useEpg({
    url: activePlaylistEpgUrl,
    useProxy: proxyMode === 'proxy',
    proxyBase: activeProxyBase,
    refreshToken: epgRefreshToken,
  })

  /**
   * What is on now, and what follows, on the channel being watched.
   *
   * The guide's status is a dependency because the lookup reads the parsed
   * guide out of a ref — the ref changes when the guide arrives, but React
   * cannot see that, so the status is what tells the memo to run again.
   */
  const epgNowNext = useMemo(
    () => epg.lookup(activeChannel),
    [epg.lookup, epg.status, activeChannel],
  )

  /** Selects a channel and remembers it for the next session. */
  const selectChannel = useCallback((channel: Channel) => {
    setActiveChannel(channel)
    setPlaybackError(null)
    setSidebarOpen(false)
    // A server index that belonged to the previous channel would point at an
    // unrelated stream, so every new channel starts on its primary server.
    setSourceIndex(0)
    saveLastChannel(channel.id)
    // The channel also goes on the "Recent" list, so coming back to it later
    // does not mean digging through the whole playlist again.
    rememberRecentChannel(channel.id)
    setRecentChannelIds(loadRecentChannels())
  }, [])

  /**
   * Plays a match's server.
   *
   * The server is turned into an ordinary channel and handed to the same
   * selection path as everything else, so the proxy rules, the EPG lookup
   * and the "last channel" memory all apply to it exactly as they do to a
   * channel from a playlist.
   */
  const selectMatchServer = useCallback(
    (server: FeaturedMatchLink) => {
      // The server's own proxy mode rides on the source rather than in an
      // attribute, because the player reads the mode from the source it is
      // playing. An attribute nobody read was a setting that looked real and
      // did nothing.
      const source: StreamSource = {
        url: server.url,
        label: server.label,
        proxyMode: server.proxyMode,
        order: server.order,
      }

      selectChannel({
        id: `match-${server.id}`,
        name: server.label,
        url: server.url,
        sources: [source],
        logo: '',
        group: 'Featured / Live Matches',
        tvgId: '',
        attributes: {
          'sports-proxy-mode': server.proxyMode,
          'sports-match-id': server.matchId,
        },
      })
    },
    [selectChannel],
  )

  const toggleFavorite = useCallback((channel: Channel) => {
    setFavorites((current) => {
      const next = new Set(current)
      if (next.has(channel.id)) next.delete(channel.id)
      else next.add(channel.id)
      saveFavorites([...next])
      return next
    })
  }, [])

  /**
   * Copies a stream URL to the clipboard.
   *
   * The way to hand a channel to another player — VLC on a laptop, a TV box,
   * a phone's native player. Reading a long URL off the screen and typing it
   * in is the alternative, and it does not work.
   *
   * The clipboard API is unavailable on insecure origins and in some older
   * browsers, so a hidden textarea with a `select()` is the fallback: it is
   * the one path that works everywhere the app runs.
   */
  const copyStreamUrl = useCallback((url: string) => {
    if (!url) return

    const markCopied = () => {
      setCopiedUrl(true)
      window.setTimeout(() => setCopiedUrl(false), 2000)
    }

    const fallbackCopy = () => {
      const textarea = document.createElement('textarea')
      textarea.value = url
      // Kept out of the layout, but still focusable and selectable.
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()

      try {
        document.execCommand('copy')
        markCopied()
      } catch {
        // The clipboard is unavailable and the fallback failed too. There is
        // nothing else to try, so the URL simply is not copied.
      } finally {
        document.body.removeChild(textarea)
      }
    }

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(markCopied, fallbackCopy)
      return
    }

    fallbackCopy()
  }, [])

  const clearFilters = useCallback(() => {
    setSearchQuery('')
    setActiveGroup('All')
    setShowFavoritesOnly(false)
  }, [])

  /** Toggles hiding of channels that failed their last status check. */
  const toggleHideOffline = useCallback(() => {
    setHideOffline((current) => {
      const next = !current
      saveHideOffline(next)
      return next
    })
  }, [])

  /** Runs a status check across every channel in the current playlist. */
  const runStatusCheck = useCallback(() => {
    streamStatus.check(
      channels.map((channel) => ({ id: channel.id, url: channel.url })),
      activeProxyBase,
    )
  }, [channels, streamStatus.check, activeProxyBase])

  // Derived, filtered channel list.
  const filteredChannels = useMemo(() => {
    // The filters that do not depend on the text are applied first, so the
    // search only ever runs over the channels the viewer can actually see.
    const narrowed = channels.filter((channel) => {
      if (showFavoritesOnly && !favorites.has(channel.id)) return false
      if (activeGroup !== 'All' && !channelIsInCategory(channel, activeGroup)) return false
      // The offline filter runs last so it only ever narrows the result set.
      // Channels that have not been checked yet are kept — "unknown" means
      // "not known to be offline", not "offline".
      if (hideOffline && streamStatus.statuses[channel.id] === 'offline') return false
      return true
    })

    // The text search is token-based and orders its results by how well they
    // match, so "bt 1" finds "BT Sport 1" and puts it at the top. An empty
    // query returns the list untouched, keeping the playlist's own order.
    return searchChannels(narrowed, searchQuery)
  }, [
    channels,
    searchQuery,
    activeGroup,
    favorites,
    showFavoritesOnly,
    hideOffline,
    streamStatus.statuses,
  ])

  /**
   * The list the arrow keys walk through.
   *
   * The filtered list is preferred so the keyboard follows what the viewer is
   * actually looking at — jumping to a channel that the active filters have
   * hidden would be disorienting. It falls back to the full playlist when the
   * filters leave nothing to walk through.
   */
  const navigableChannels = useMemo(
    () => (filteredChannels.length > 0 ? filteredChannels : channels),
    [filteredChannels, channels],
  )

  /** Moves the selection by `offset` places, wrapping around the ends. */
  const stepChannel = useCallback(
    (offset: number) => {
      if (navigableChannels.length === 0) return

      const index = navigableChannels.findIndex((channel) => channel.id === activeChannel?.id)

      // When the active channel is not in the list (it was filtered out, or
      // nothing is playing yet), start from the beginning.
      const nextIndex =
        index === -1
          ? offset > 0
            ? 0
            : navigableChannels.length - 1
          : (index + offset + navigableChannels.length) % navigableChannels.length

      selectChannel(navigableChannels[nextIndex])
    },
    [navigableChannels, activeChannel?.id, selectChannel],
  )

  const nextChannel = useCallback(() => stepChannel(1), [stepChannel])
  const previousChannel = useCallback(() => stepChannel(-1), [stepChannel])

  /** Toggles theater mode — a full-width player with the sidebar collapsed. */
  const toggleTheaterMode = useCallback(() => {
    setTheaterMode((current) => {
      const next = !current
      saveTheaterMode(next)
      // Theater mode is about giving the video the whole screen, so the
      // channel list steps out of the way while it is on.
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        setCollapsed(next)
      }
      return next
    })
  }, [])

  useKeyboardShortcuts({
    // The playlist dialog handles its own keys, so the shortcuts stand down
    // while it is open.
    enabled: !loaderOpen && !shortcutHelpOpen && !settingsOpen,
    playerRef,
    onNextChannel: nextChannel,
    onPreviousChannel: previousChannel,
    onToggleTheater: toggleTheaterMode,
    onToggleHelp: () => setShortcutHelpOpen((open) => !open),
  })

  /**
   * Whether the player should be docked in the corner.
   *
   * It appears when the viewer pins it, and on its own once the main player
   * has scrolled out of view. Native picture-in-picture makes the corner box
   * redundant, so it steps aside for it.
   */
  const miniActive = (miniPlayerEnabled || playerOutOfView) && !pipActive

  /** Brings the player back into the page and clears the pinned state. */
  const expandPlayer = useCallback(() => {
    setMiniPlayerEnabled(false)
    setPlayerOutOfView(false)
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  /** Toggles the pinned mini player. */
  const toggleMiniPlayer = useCallback(() => {
    setMiniPlayerEnabled((current) => {
      const next = !current
      if (next) setPlayerOutOfView(false)
      return next
    })
  }, [])

  /**
   * Notices when the player scrolls out of view, and docks it.
   *
   * The decision is made by measuring the player's own box against the
   * scrolling column, rather than by observing a marker that sits below it.
   * That matters for two reasons.
   *
   * The marker moved when the player docked: the player leaves the flow, so
   * everything below it moves up, so the marker moves, so the observer fires
   * again. Each round trip changed the page's height, and the page grew and
   * shrank under the viewer's finger — the flicker. Measuring the player
   * directly has no such feedback, because the player's box is where the
   * viewer put it.
   *
   * And the threshold is honest about it. The player is only considered
   * gone once its bottom edge has passed the top of the column, so a small
   * scroll never docks it and the player never appears as a popup while it
   * is still on screen.
   */
  useEffect(() => {
    const root = mainRef.current
    if (!root) return

    const measure = () => {
      const box = playerStageRef.current ?? playerRef.current?.stage() ?? null
      if (!box) return

      // A column that cannot scroll cannot hide the player. Docking it
      // there would take the player off the screen for no reason.
      if (root.scrollHeight <= root.clientHeight + 1) {
        setPlayerOutOfView(false)
        return
      }

      const rect = box.getBoundingClientRect()
      const rootRect = root.getBoundingClientRect()

      // The player is out of view once its bottom edge has passed the top
      // of the scrolling column. Comparing the two boxes keeps the
      // measurement correct whatever the column's own offset is.
      const gone = rect.bottom <= rootRect.top

      setPlayerOutOfView((current) => (current === gone ? current : gone))
    }

    measure()

    root.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)

    return () => {
      root.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
    }
  }, [])

  // Restore the last watched channel once channels are available.
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current || channels.length === 0) return
    restoredRef.current = true

    const lastId = loadLastChannel()
    if (!lastId) return
    const match = channels.find((channel) => channel.id === lastId)
    if (match) setActiveChannel(match)
  }, [channels])

  /**
   * Select a channel when the curated content arrives and nothing is playing.
   *
   * The admin's featured streams load asynchronously — the shared store is a
   * network round trip — so they often arrive after the viewer's own playlist.
   * Without this the player would sit empty until the viewer picked something.
   */
  useEffect(() => {
    if (activeChannel || channels.length === 0) return
    setActiveChannel(channels[0])
  }, [activeChannel, channels])

  // Track the desktop breakpoint, and close the mobile drawer when the
  // viewport grows past it.
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setSidebarOpen(false)
      setIsNarrow(!event.matches)
    }
    media.addEventListener('change', onChange)
    // The viewport may already be past the breakpoint when the app loads.
    setIsNarrow(!media.matches)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const favoriteCount = favorites.size

  return (
    <div className="flex h-screen flex-col bg-ink-950 lg:h-screen">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/10 bg-ink-900 px-3 sm:px-4">
        <button
          type="button"
          onClick={() => setSidebarOpen((open) => !open)}
          aria-label="Toggle channel list"
          className="icon-btn lg:hidden"
        >
          {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>

        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent shadow-glow">
            <TvIcon className="h-4 w-4 text-white" />
          </div>
          {/* The wordmark is dropped on the narrowest screens, where the
              header needs the room for its controls. */}
          <span className="hidden font-display text-lg tracking-wide text-white min-[420px]:inline">
            TV.Pro
          </span>
        </div>

        <div className="flex-1" />

        {/* The three views of the main stage. On a phone the labels are
            dropped and only the icons are shown, so the bar still fits
            beside the header's controls — but it is never hidden, because
            the channels view is unreachable without it. */}
        <div
          role="tablist"
          aria-label="Player views"
          className="mr-1 flex items-center gap-1 rounded-lg bg-white/5 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'home'}
            aria-label="Home"
            onClick={() => setView('home')}
            data-testid="nav-home"
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors duration-200 sm:px-2.5 ${
              view === 'home'
                ? 'bg-accent/15 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Home</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'channels'}
            aria-label="Channels"
            onClick={() => setView('channels')}
            data-testid="nav-channels"
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors duration-200 sm:px-2.5 ${
              view === 'channels'
                ? 'bg-white/10 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ListVideo className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Channels</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'sports'}
            aria-label="Sports"
            onClick={() => setView('sports')}
            data-testid="nav-sports"
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors duration-200 sm:px-2.5 ${
              view === 'sports'
                ? 'bg-accent/15 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Trophy className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sports</span>
          </button>
        </div>

        {channels.length > 0 && (
          <span className="hidden text-xs text-slate-500 sm:inline">
            {channels.length} channels
            {playlistMeta.warnings.length > 0 && (
              <span className="ml-2 text-amber-500/80">
                ({playlistMeta.warnings.length} warning{playlistMeta.warnings.length > 1 ? 's' : ''})
              </span>
            )}
          </span>
        )}

        {/* The curated content is fetched from the shared store, so the
            channel count settles a moment after the page does. */}
        {adminContent.isLoading && (
          <span className="hidden items-center gap-1.5 text-xs text-slate-500 sm:inline-flex">
            <Loader2 className="h-3 w-3 animate-spin" />
            Loading published channels
          </span>
        )}

        {/* A published playlist that could not be loaded. Without this the
            sidebar would simply be shorter, and the viewer would have no
            idea that a channel was missing rather than never offered. */}
        {curatedLoadError && (
          <span
            role="status"
            className="hidden items-center gap-1.5 text-xs text-amber-400/90 sm:inline-flex"
            title={curatedLoadError}
          >
            <AlertTriangle className="h-3 w-3" />
            A published playlist failed to load
          </span>
        )}

        {/* The endpoint the requests are routed through. */}
        <ProxySwitcher
          endpoints={proxyEndpoints}
          activeId={activeProxyId}
          playlistProxyId={playlistProxyId}
          onActiveChange={changeActiveProxy}
        />

        {/* Whether the proxy is used at all. */}
        <button
          type="button"
          onClick={() => changeProxyMode(proxyMode === 'proxy' ? 'auto' : 'proxy')}
          aria-pressed={proxyMode === 'proxy'}
          aria-label={`CORS proxy mode: ${PROXY_MODE_LABELS[proxyMode]}`}
          title={`CORS proxy: ${PROXY_MODE_LABELS[proxyMode]}`}
          className={`icon-btn relative ${proxyMode === 'proxy' ? 'text-accent' : ''}`}
        >
          <Globe className="h-5 w-5" />
          {proxyMode !== 'auto' && (
            <span
              className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent shadow-glow"
              aria-hidden="true"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowFavoritesOnly((only) => !only)}
          aria-pressed={showFavoritesOnly}
          className={`icon-btn relative ${showFavoritesOnly ? 'text-accent' : ''}`}
          aria-label="Show favorites only"
        >
          <Star className={`h-5 w-5 ${showFavoritesOnly ? 'fill-accent' : ''}`} />
          {favoriteCount > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">
              {favoriteCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={toggleMiniPlayer}
          aria-pressed={miniPlayerEnabled}
          aria-label="Mini player"
          title="Pin the player to the corner"
          className={`icon-btn relative ${miniPlayerEnabled ? 'text-accent' : ''}`}
        >
          <PictureInPicture2 className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => setShortcutHelpOpen(true)}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className="icon-btn hidden sm:inline-flex"
        >
          <Keyboard className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Open settings"
          title="Settings"
          className="icon-btn hidden sm:inline-flex"
        >
          <Settings className="h-5 w-5" />
        </button>

        {/* Install the app. Only rendered when the browser has offered it —
            on Safari and Firefox the app is installed from the browser's own
            menu, and a button that could never work would only confuse. */}
        {installPrompt.canInstall && (
          <button
            type="button"
            onClick={() => void installPrompt.install()}
            aria-label="Install TV.Pro as an app"
            title="Install TV.Pro as an app"
            data-testid="install-app"
            className="icon-btn"
          >
            <Download className="h-5 w-5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setLoaderOpen(true)}
          aria-label="Open playlist manager"
          className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95"
        >
          <Rss className="h-4 w-4" />
          <span className="hidden sm:inline">Playlists</span>
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Mobile drawer backdrop */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Sidebar — drawer on mobile, fixed column on desktop.
            On mobile it is off-screen when closed, but it is still in the
            accessibility tree: without `inert` a screen reader reads the
            whole channel list twice, once from the drawer and once from the
            inline list below. `inert` takes it out of both the tab order
            and the accessibility tree at once. */}
        <aside
          ref={sidebarRef}
          // `inert` is not in React 18's DOM typings, so it is spread as a
          // plain attribute rather than passed as a boolean prop.
          {...(isNarrow && !sidebarOpen ? { inert: '' as unknown as boolean } : {})}
          className={`fixed inset-y-0 left-0 z-40 w-[85vw] max-w-xs shrink-0 border-r border-white/10 transition-transform duration-300 lg:static lg:z-auto lg:w-[340px] lg:max-w-none lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          } ${collapsed ? 'lg:hidden' : ''}`}
          aria-label="Channel list"
        >
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 lg:hidden">
              <span className="text-sm font-semibold text-white">Channels</span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close channel list"
                className="icon-btn"
              >
                <X className="h-4 w-5" />
              </button>
            </div>

            <ChannelSidebar
              channels={filteredChannels}
              totalChannels={channels.length}
              activeChannelId={activeChannel?.id ?? null}
              favorites={favorites}
              activeGroup={activeGroup}
              searchQuery={searchQuery}
              statuses={streamStatus.statuses}
              checkedCount={streamStatus.counts.online + streamStatus.counts.offline}
              isChecking={streamStatus.isChecking}
              progress={streamStatus.progress}
              hideOffline={hideOffline}
              loadError={curatedLoadError}
              isLoading={isCatalogueLoading}
              recentChannels={recentChannels}
              asListbox={!isNarrow || view !== 'channels'}
              onSearchChange={setSearchQuery}
              onGroupChange={setActiveGroup}
              onSelect={selectChannel}
              onToggleFavorite={toggleFavorite}
              onClearFilters={clearFilters}
              onToggleHideOffline={toggleHideOffline}
              onCheckStatus={runStatusCheck}
              onCancelCheck={streamStatus.cancel}
            />
          </div>
        </aside>

        {/* Main stage */}
        <main ref={mainRef} className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {/* Current channel header — hidden in theater mode, where the player
              takes the whole stage */}
          {!theaterMode && (
          <div className="flex items-center gap-3 border-b border-white/10 bg-ink-900/50 px-4 py-3">
            {activeChannel && (
              <>
                <div className="min-w-0 flex-1">
                  <h1 className="truncate font-display text-base text-white sm:text-lg">
                    {activeChannel.name}
                  </h1>
                  <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                    {activeChannel.group && (
                      <span className="rounded bg-white/5 px-1.5 py-0.5 font-medium uppercase tracking-wide">
                        {activeChannel.group}
                      </span>
                    )}
                    <span className="hidden truncate sm:inline">{activeChannel.url}</span>
                  </p>
                </div>

                {/* The server picker — only shown when the channel really has
                    more than one server to choose between. */}
                <ServerSwitcher
                  channel={activeChannel}
                  activeIndex={sourceIndex}
                  onSelect={setSourceIndex}
                />
                <button
                  type="button"
                  onClick={() => toggleFavorite(activeChannel)}
                  aria-label={
                    favorites.has(activeChannel.id)
                      ? 'Remove from favorites'
                      : 'Add to favorites'
                  }
                  aria-pressed={favorites.has(activeChannel.id)}
                  className="icon-btn shrink-0"
                >
                  <Star
                    className={`h-5 w-5 ${
                      favorites.has(activeChannel.id) ? 'fill-accent text-accent' : ''
                    }`}
                  />
                </button>

                {/* Copy the stream URL — the way to hand a channel to another
                    player (VLC, a TV box) without reading it off the screen. */}
                <button
                  type="button"
                  onClick={() => copyStreamUrl(activeChannel.url)}
                  aria-label="Copy the stream URL"
                  title="Copy the stream URL"
                  className="icon-btn shrink-0"
                >
                  {copiedUrl ? <Check className="h-5 w-5 text-emerald-400" /> : <Copy className="h-5 w-5" />}
                </button>
              </>
            )}

            {!activeChannel && (
              <div className="flex flex-1 items-center gap-3">
                <ListVideo className="h-5 w-5 text-slate-600" />
                <p className="text-sm text-slate-500">No channel selected</p>
              </div>
            )}

            {/* Desktop collapse toggle */}
            <button
              type="button"
              onClick={() => setCollapsed((value) => !value)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="icon-btn hidden shrink-0 lg:inline-flex"
            >
              {collapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
            </button>
          </div>
          )}

          {/* Player — sticky on mobile, capped width on desktop, full width in theater mode */}
          <div className={theaterMode ? 'bg-ink-950' : 'bg-ink-950 p-3 sm:p-4 lg:p-6'}>
            <div className={theaterMode ? 'w-full' : 'mx-auto w-full max-w-5xl'}>
              {/* The player container is `position: fixed` while it is
                  docked, so it cannot live inside the sticky wrapper below:
                  that wrapper carries a backdrop-filter, which would make a
                  fixed child resolve against the wrapper instead of the
                  viewport. */}
              <div className="sticky top-0 z-20 -mx-3 bg-ink-950/95 px-3 py-2 backdrop-blur sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
                {/* Exactly one player is mounted at any time. Only its
                    container's classes change, so the `<video>` element never
                    leaves the DOM and playback continues uninterrupted. */}
                <VideoPlayer
                  ref={playerRef}
                  channel={activeChannel}
                  sourceIndex={sourceIndex}
                  onError={handlePlaybackError}
                  compact={view === 'home'}
                  proxyMode={proxyMode}
                  proxyBase={activeProxyBase}
                  onProxyModeChange={changeProxyMode}
                  onLiveChange={setIsLiveStream}
                  onPiPChange={setPiPActive}
                  mini={miniActive}
                  onStage={attachPlayerStage}
                  placeholder={
                    miniActive ? (
                      <MiniPlayer
                        channel={activeChannel}
                        isLive={isLiveStream}
                        compact={view === 'home'}
                        onExpand={expandPlayer}
                      />
                    ) : null
                  }
                  onExpand={expandPlayer}
                />
              </div>

              {/* A marker that stays in the flow just below the player. It
                  keeps the guide and the rest of the column in the same place
                  whether the player is docked or not. */}
              <div aria-hidden="true" className="h-px w-full" />

              {/* The guide sits below the sentinel, so adding it never moves
                  the sentinel relative to the player. */}
              {activePlaylistEpgUrl && (
                <EpgPanel
                  channel={activeChannel}
                  nowNext={epgNowNext}
                  isLoading={epg.isLoading}
                  error={epg.error}
                  hidden={miniActive}
                />
              )}

              {/* A curated playlist that could not be fetched is reported
                  here: silently dropping it would leave the viewer wondering
                  where the published channels went. */}
              {adminPlaylistChannels.error && (
                <p
                  role="status"
                  data-testid="admin-content-error"
                  className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200"
                >
                  <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>Some published channels could not be loaded — {adminPlaylistChannels.error}</span>
                </p>
              )}

              {/* Theater mode hides the channel header, so the way out lives
                  here instead — the `T` key and Escape also work. */}
              {theaterMode && (
                <button
                  type="button"
                  onClick={toggleTheaterMode}
                  aria-label="Exit theater mode"
                  className="absolute right-3 top-3 z-30 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/70 px-2.5 py-1.5 text-xs font-medium text-slate-200 backdrop-blur transition-colors duration-200 hover:bg-black/85 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                  Exit theater
                </button>
              )}

              {playbackError && (
                <p
                  role="status"
                  className="mt-3 rounded-lg border border-accent/25 bg-accent/10 px-3 py-2 text-xs text-rose-200"
                >
                  {playbackError.title}: {playbackError.message}
                </p>
              )}

              {playlistError && channels.length === 0 && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
                  <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{playlistError}</span>
                </div>
              )}
            </div>
          </div>

          {/* The dashboard — the sports-first home screen. The player stays
              above it, so picking anything plays without leaving the page. */}
          {view === 'home' && (
            <div className="border-t border-white/10 px-3 py-4 sm:px-6 sm:py-5">
              <DashboardView
                channels={channels}
                activeChannelId={activeChannel?.id ?? null}
                favorites={favorites}
                statuses={streamStatus.statuses}
                serversByMatch={adminContent.matchServers}
                showAllChannelsOnMatchCards={adminContent.showAllChannelsOnMatchCards}
                proxyBase={activeProxyBase}
                onSelectChannel={selectChannel}
                onToggleFavorite={toggleFavorite}
                onSelectServer={selectMatchServer}
              />
            </div>
          )}

          {/* The Sports Hub — its own view of the main stage, beside the
              channel list. The player stays above it, so picking a match
              plays without leaving the page. */}
          {view === 'sports' && (
            <div className="border-t border-white/10 px-4 py-5 sm:px-6">
              <SportsHub
                sportsChannels={sportsChannels}
                serversByMatch={adminContent.matchServers}
                showAllChannelsOnMatchCards={adminContent.showAllChannelsOnMatchCards}
                activeChannelId={activeChannel?.id ?? null}
                proxyBase={activeProxyBase}
                onSelectChannel={selectChannel}
                onSelectServer={selectMatchServer}
              />
            </div>
          )}

          {/* Channel list — inline on mobile, in the drawer; the sidebar owns it
              on desktop. It is only shown on the Channels view: the dashboard
              has its own grid, and showing both would put two lists of the
              same channels on one screen. */}
          {view === 'channels' && (
          <div className="border-t border-white/10 lg:hidden">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-sm font-semibold text-white">
                Channels
                <span className="ml-2 text-xs font-normal text-slate-500">
                  {filteredChannels.length === channels.length
                    ? `${channels.length}`
                    : `${filteredChannels.length} of ${channels.length}`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors duration-200 hover:bg-white/10"
              >
                <Menu className="h-3.5 w-3.5" />
                Filters
              </button>
            </div>

            <div className="px-3 pb-6">
              {/*
                On mobile this inline list is the one on screen — the sidebar
                is a slide-over drawer. So this is the listbox here, and the
                sidebar gives up the role on a narrow viewport. Exactly one of
                the two carries the semantics, so a screen reader never reads
                the same channel twice.
              */}
              {filteredChannels.length === 0 ? (
                <p className="px-1 py-8 text-center text-sm text-slate-500">
                  No channels match your filters.
                </p>
              ) : (
                <ul
                  role={isNarrow ? 'listbox' : undefined}
                  aria-label={isNarrow ? 'Channels' : undefined}
                  aria-activedescendant={
                    isNarrow && activeChannel
                      ? `channel-option-${activeChannel.id}`
                      : undefined
                  }
                  className="space-y-1"
                >
                  {filteredChannels.map((channel, index) => (
                    <li key={channel.id} role={isNarrow ? 'presentation' : undefined}>
                      <ChannelListItem
                        channel={channel}
                        isActive={channel.id === activeChannel?.id}
                        isFavorite={favorites.has(channel.id)}
                        status={streamStatus.statuses[channel.id] ?? 'unknown'}
                        position={isNarrow ? index + 1 : undefined}
                        total={isNarrow ? filteredChannels.length : undefined}
                        asOption={isNarrow}
                        onSelect={selectChannel}
                        onToggleFavorite={toggleFavorite}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          )}
        </main>
      </div>

      <PlaylistLoader
        open={loaderOpen}
        playlists={playlists}
        activePlaylistId={activePlaylistId}
        proxyEndpoints={proxyEndpoints}
        isLoading={isLoading}
        error={playlistError}
        proxyMode={proxyMode}
        activeProxyLabel={activeProxy?.label}
        onProxyModeChange={changeProxyMode}
        onClose={() => setLoaderOpen(false)}
        onLoadUrl={loadFromUrl}
        onLoadFile={loadFromFile}
        onLoadDemo={loadDemo}
        onRemovePlaylist={removeSavedPlaylist}
        onRenamePlaylist={renameSavedPlaylist}
        onRefreshPlaylist={refreshPlaylist}
        onChangePlaylistEpg={changePlaylistEpg}
        onChangePlaylistProxy={changeSavedPlaylistProxy}
      />

      <SettingsModal
        open={settingsOpen}
        endpoints={proxyEndpoints}
        activeId={activeProxyId}
        playlistProxyId={playlistProxyId}
        onClose={() => setSettingsOpen(false)}
        onEndpointsChange={applyProxyEndpoints}
        onActiveChange={changeActiveProxy}
        onPlaylistProxyChange={pinCurrentPlaylist}
      />

      <ShortcutHelp open={shortcutHelpOpen} onClose={() => setShortcutHelpOpen(false)} />
    </div>
  )
}
