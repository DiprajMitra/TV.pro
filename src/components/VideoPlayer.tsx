import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type Hls from 'hls.js'
import type { ErrorData, Level } from 'hls.js'
import {
  AlertTriangle,
  Globe,
  Loader2,
  Maximize,
  Minimize,
  PictureInPicture2,
  Play,
  Pause,
  RotateCcw,
  Settings2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react'
import type { Channel, PlaybackError, PlaybackRoute, ProxyMode, QualityLevel } from '../types'
import { PROXY_MODE_LABELS } from '../types'
import { getProxiedUrl, needsProxyForMixedContent } from '../utils/proxy'
import { usePlaybackFallback } from '../hooks/usePlaybackFallback'
import LiveStatus from './LiveStatus'

interface VideoPlayerProps {
  channel: Channel | null
  /** Called when playback fails, so the parent can surface a summary of the error. */
  onError?: (error: PlaybackError) => void
  /**
   * Which of the channel's servers to play.
   *
   * Index into `channel.sources`. Left out, the channel's primary URL is
   * played. The parent owns this so the server picker and the player cannot
   * disagree about which server is on screen.
   */
  sourceIndex?: number
  /** The proxy mode selected in the app, if the parent manages it. */
  proxyMode?: ProxyMode
  /**
   * The base URL of the proxy endpoint to route through.
   *
   * Which endpoint this is depends on the user's selection in the settings
   * modal, or the per-playlist override when one is set.
   */
  proxyBase?: string
  /** Notified when the player changes its proxy mode. */
  onProxyModeChange?: (mode: ProxyMode) => void
  /** Notified when the stream turns out to be live (or stops being live). */
  onLiveChange?: (isLive: boolean) => void
  /** Notified when native picture-in-picture is entered or left. */
  onPiPChange?: (active: boolean) => void
  /** Renders the player as a small floating box in the corner. */
  mini?: boolean
  /**
   * Caps the player's height.
   *
   * On the dashboard the player sits above a wall of content, and a
   * full-height player would push everything below the fold. The cap keeps
   * the video watchable while leaving the page something to scroll.
   */
  compact?: boolean
  /**
   * Shown in the player's place in the page flow while it is docked.
   *
   * It lives inside the player component so the docked box and the slot it
   * vacates stay in the same subtree — the `<video>` element never leaves
   * the DOM, so playback and audio are uninterrupted.
   */
  placeholder?: React.ReactNode
  /**
   * Called with the player's container as it mounts and unmounts.
   *
   * The App measures this element to decide whether the player has scrolled
   * out of view. Handing it over is more reliable than measuring it from
   * outside, because this is the element that carries the position.
   */
  onContainer?: (element: HTMLDivElement | null) => void
  /**
   * Called with the player's slot in the page flow as it mounts and
   * unmounts.
   *
   * This is the element the App measures to decide whether the player has
   * scrolled away. It stays where it is when the player docks, so measuring
   * it cannot be affected by the docking itself.
   */
  onStage?: (element: HTMLDivElement | null) => void
  /** Called when the mini player is expanded back into the page. */
  onExpand?: () => void
}

/**
 * The player controls that the keyboard shortcuts can drive.
 *
 * Exposed imperatively because the shortcuts live at the App level, where
 * channel navigation and theater mode are also handled.
 */
export interface VideoPlayerHandle {
  togglePlay: () => void
  toggleMute: () => void
  toggleFullscreen: () => void
  /**
   * The slot the player holds in the page flow.
   *
   * The App measures this to decide whether the player has scrolled out of
   * view and should dock in the corner. The stage is exposed rather than
   * the container, because the container becomes `position: fixed` when the
   * player docks — measuring it then reports a docked player as sitting at
   * the bottom of the screen, and the two states flip back and forth.
   */
  stage: () => HTMLDivElement | null
}

const CONTROLS_HIDE_DELAY = 2800

/** Builds a player-facing error from an hls.js error payload. */
function describeHlsError(data: ErrorData): PlaybackError {
  const detail = data.details ?? ''

  if (data.type === 'networkError') {
    if (
      detail.includes('manifestLoadError') ||
      detail.includes('manifestLoadTimeOut') ||
      detail.includes('manifestParsingError')
    ) {
      return {
        kind: 'manifest',
        title: 'Stream unavailable',
        message: 'The playlist manifest could not be loaded. The stream may be offline or the link may have expired.',
        hint: 'Verify the channel URL in your playlist, then try again.',
      }
    }
    return {
      kind: 'network',
      title: 'Network error',
      message: 'The connection to the stream was interrupted.',
      hint: 'Check your network connection and try again.',
    }
  }

  if (data.type === 'mediaError') {
    return {
      kind: 'decode',
      title: 'Playback error',
      message: 'The stream could not be decoded by this browser.',
      hint: 'Try switching quality, or reload the channel.',
    }
  }

  return {
    kind: 'unknown',
    title: 'Something went wrong',
    message: detail || 'The player encountered an unexpected error.',
  }
}

/**
 * Detects browsers that should use native HLS playback instead of hls.js.
 *
 * Safari and iOS are the only platforms with a reliable native HLS pipeline,
 * and they are also the only ones where hls.js adds nothing. Chromium and
 * Firefox answer `canPlayType('application/vnd.apple.mpegurl')` with "maybe"
 * but have no usable native demuxer, so they must go through hls.js — which
 * is also what gives us quality-level selection and reliable error reporting.
 */
function prefersNativeHls(): boolean {
  if (typeof navigator === 'undefined') return false

  const userAgent = navigator.userAgent

  // Safari on macOS/iOS. Chrome and Edge also advertise "Safari" in their UA,
  // so the Chromium token has to be excluded explicitly.
  const isSafari = /Safari/i.test(userAgent) && !/Chrome|Chromium|Edg|OPR|Android/i.test(userAgent)
  if (isSafari) return true

  // iOS browsers are all WebKit-based and always use native HLS.
  const isAppleWebKit =
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  return isAppleWebKit
}

/**
 * Decides which route a stream attempt should take.
 *
 * A plain `http://` stream on an `https://` page is blocked by the browser's
 * mixed-content policy outright — it is not a fallback, it is a hard block —
 * so it is routed through the proxy regardless of the proxy mode. The proxy
 * is the only way to play such a stream.
 *
 * Every other URL follows the user's proxy mode unchanged.
 *
 * The check runs against the *original* stream URL, not the URL that is
 * actually fetched. A proxied request points at the proxy, which may be
 * served over http:// (a local proxy, typically) even when the stream itself
 * is perfectly safe.
 */
function resolveRoute(streamUrl: string, mode: ProxyMode, startRoute: (mode: ProxyMode) => PlaybackRoute): PlaybackRoute {
  if (needsProxyForMixedContent(streamUrl)) return 'proxy'
  return startRoute(mode)
}

export function VideoPlayer(
  {
    channel,
    onError,
    sourceIndex = 0,
    proxyMode,
    proxyBase,
    onProxyModeChange,
    onLiveChange,
    onPiPChange,
    mini = false,
    compact = false,
    placeholder,
    onContainer,
    onStage,
    onExpand,
  }: VideoPlayerProps,
  ref: React.Ref<VideoPlayerHandle>,
) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  /** The element that holds the player's place in the page flow. */
  const stageRef = useRef<HTMLDivElement | null>(null)
  const hlsRef = useRef<Hls | null>(null)

  /**
   * Keeps the local container ref and hands the element to the App.
   *
   * The App measures the *stage* — the slot the player holds in the page
   * flow — to decide whether the player has scrolled away. The stage is the
   * right element to measure: the container becomes `position: fixed` when
   * the player docks, so measuring it would report a docked player as being
   * at the bottom of the screen and undock it again, and the two states
   * would flip back and forth.
   *
   * The container is still handed over, because it is the element that
   * carries the player's own box.
   */
  const setContainer = useCallback(
    (element: HTMLDivElement | null) => {
      containerRef.current = element
      onContainer?.(element)
    },
    [onContainer],
  )

  /**
   * Keeps the local stage ref and hands the element to the App.
   *
   * The stage is the slot the player holds in the page flow. It does not
   * move when the player docks, which is what makes it safe to measure.
   */
  const setStage = useCallback(
    (element: HTMLDivElement | null) => {
      stageRef.current = element
      onStage?.(element)
    },
    [onStage],
  )

  /**
   * The teardown for the attach that is in flight.
   *
   * `attachStream` loads hls.js on demand, so the import can still be
   * running when the viewer switches channel. The teardown it returns
   * cancels that pending attach — without it, a late import creates a
   * second hls.js instance on the same `<video>`, and the orphan keeps
   * fetching segments and writing its errors over the live stream.
   *
   * It is held in a ref rather than a local because the three call sites
   * that can start an attach (the effect, the proxy escalation and the
   * media-error path) all have to be able to cancel the one in flight.
   */
  const attachCleanupRef = useRef<(() => void) | null>(null)
  const hideTimerRef = useRef<number | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [volume, setVolume] = useState(1)
  const [isMuted, setIsMuted] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isPiPActive, setIsPiPActive] = useState(false)
  const [error, setError] = useState<PlaybackError | null>(null)
  const [levels, setLevels] = useState<QualityLevel[]>([])
  const [currentLevel, setCurrentLevel] = useState(-1)
  const [showSettings, setShowSettings] = useState(false)
  const [showControls, setShowControls] = useState(true)
  const [reloadToken, setReloadToken] = useState(0)

  const fallback = usePlaybackFallback()

  // Destructure the stable callbacks so effect dependency arrays can depend on
  // them individually. Depending on the `fallback` object itself would restart
  // playback whenever the escalation state changed.
  const { escalate, settle, currentRoute, startRoute, noteRoute } = fallback

  // The parent may own the mode (so it can persist it); otherwise the player
  // keeps it locally.
  const setEffectiveMode = useCallback(
    (next: ProxyMode) => {
      if (proxyMode === undefined) fallback.setMode(next)
      onProxyModeChange?.(next)
    },
    // `fallback.setMode` is a stable state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [proxyMode, onProxyModeChange],
  )

  /**
   * The server the player is about to play.
   *
   * The channel's own list wins over the plain `url`, so a channel with
   * several servers plays the one the viewer picked. A source's own proxy
   * mode wins over the global one: a provider that only works through the
   * proxy can say so per server, even when the app is set to direct.
   */
  const source = useMemo(() => {
    if (!channel) return null
    const list = channel.sources
    if (!list || list.length === 0) return null
    // An index past the end of a shortened list would play nothing at all,
    // so it is clamped rather than trusted.
    return list[Math.min(Math.max(sourceIndex, 0), list.length - 1)] ?? null
  }, [channel, sourceIndex])

  const url = source?.url ?? channel?.url ?? ''

  /**
   * The proxy mode this attempt uses.
   *
   * A source that names its own mode overrides the global setting; `null`
   * means "follow the global setting".
   */
  const sourceMode = source?.proxyMode ?? null

  /**
   * The mode the player actually resolves routes with.
   *
   * When the source names its own mode, that mode is used — but only when
   * the parent is not managing the mode itself, because the parent's choice
   * is what the viewer sees in the settings.
   */
  const effectiveMode = sourceMode ?? proxyMode ?? fallback.mode

  /**
   * Loads the stream into the <video> element on a given route.
   *
   * @param sourceUrl The URL to load (already proxy-wrapped when routing via proxy).
   * @param route     Which route this attempt represents.
   */
  const attachStream = useCallback(
    (sourceUrl: string, route: PlaybackRoute): (() => void) => {
      const video = videoRef.current
      if (!video || !sourceUrl) return () => {}

      // Any attach that is still in flight is cancelled first. Its hls.js
      // import may not have resolved yet, and when it does it must not
      // attach to this video.
      attachCleanupRef.current?.()
      attachCleanupRef.current = null

      // Always tear down the previous source before attaching a new one.
      if (hlsRef.current) {
        hlsRef.current.destroy()
        hlsRef.current = null
      }
      video.removeAttribute('src')
      video.load()

      setError(null)
      setLevels([])
      setCurrentLevel(-1)
      setIsBuffering(true)
      setIsPlaying(false)

      // The mixed-content case is handled by the route decision, not here: an
      // `http://` stream on an `https://` page is sent through the proxy
      // instead of being failed outright.

      // Safari and iOS play HLS natively — use the browser's own pipeline there.
      if (prefersNativeHls() && video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = sourceUrl
        return () => {}
      }

      // hls.js is ~600kB, so it is loaded on demand only for HLS sources.
      let cancelled = false

      void import('hls.js')
        .then(({ default: Hls }) => {
          if (cancelled) return
          if (!Hls.isSupported()) {
            // No MSE support — fall back to whatever the browser can play natively.
            video.src = sourceUrl
            return
          }

          // hls.js recovery helpers return void, so we track attempts ourselves
          // to guarantee we only try to recover once per error type.
          let networkRecoveryAttempted = false
          let mediaRecoveryAttempted = false
          // Whether the source has already been handed to the native player.
          let nativeFallbackAttempted = false

          const hls: Hls = new Hls({
            enableWorker: true,
            lowLatencyMode: true,
            backBufferLength: 90,
            maxBufferLength: 30,
            capLevelToPlayerSize: true,
            startLevel: -1,
            // Detect a dead origin quickly. The default 20s manifest timeout
            // would stall the proxy fallback for far too long, and the
            // default 20s per-segment timeout does the same for mid-stream
            // failures.
            manifestLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 8000,
                maxLoadTimeMs: 10000,
                timeoutRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
                errorRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
              },
            },
            playlistLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 8000,
                maxLoadTimeMs: 10000,
                timeoutRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
                errorRetry: { maxNumRetry: 1, retryDelayMs: 1000, maxRetryDelayMs: 2000 },
              },
            },
          })
          hlsRef.current = hls

          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            const manifestLevels = hls.levels ?? []
            setLevels(
              manifestLevels.map((level: Level, index: number) => ({
                id: index,
                label: level.height ? `${level.height}p` : `Level ${index + 1}`,
                height: level.height,
                bitrate: level.bitrate,
              })),
            )
            setCurrentLevel(hls.currentLevel)
            setIsBuffering(false)
          })

          hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
            setCurrentLevel(hls.autoLevelEnabled ? -1 : data.level)
          })

          /**
           * Hands the source to the native <video> element.
           *
           * hls.js is given every stream, not just the ones whose URL ends in
           * `.m3u8` — a PHP redirect script or an extensionless endpoint is
           * still a valid manifest. When it turns out not to be one, the
           * browser's own player may still handle it (MP4, WebM, a native
           * MPEG-TS pipeline), so the native path is tried before the stream
           * is declared broken.
           *
           * Returns false when the native path is not available, so the caller
           * can continue with its own error handling.
           */
          const tryNativeFallback = (): boolean => {
            if (nativeFallbackAttempted) return false
            if (!video.canPlayType('video/mp4') && !video.canPlayType('video/webm')) {
              return false
            }

            nativeFallbackAttempted = true
            hls.destroy()
            hlsRef.current = null
            setIsBuffering(true)
            video.src = sourceUrl
            return true
          }

          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal) return

            const described = describeHlsError(data)

            const fail = (final: PlaybackError) => {
              // The player is torn down before the error is shown. Without
              // this, hls.js keeps retrying the dead origin behind the
              // error overlay, burning the viewer's data and holding the
              // connection open.
              if (hlsRef.current) {
                hlsRef.current.destroy()
                hlsRef.current = null
              }

              setError(final)
              setIsBuffering(false)
              settle()
              onError?.(final)
            }

            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR: {
                // A manifest that failed to load will fail again on a plain
                // reload — the manifest retry policy already burned through
                // hls.js's own attempts, so escalate straight to the proxy
                // rather than adding another 20s of waiting.
                const isManifestError = described.kind === 'manifest'

                // Mid-stream network errors (a dropped segment) are worth one
                // silent recovery, since the connection may simply have blipped.
                if (!isManifestError && !networkRecoveryAttempted) {
                  networkRecoveryAttempted = true
                  hls.startLoad()
                  return
                }

                // The source may not be a manifest at all — a PHP redirect
                // script or an extensionless endpoint. Hand it to the native
                // player before deciding the stream is broken.
                if (isManifestError && tryNativeFallback()) {
                  return
                }

                // A fatal network error is the signature of a CORS block or an
                // unreachable origin — exactly what the proxy can fix.
                const nextRoute = escalate(
                  route,
                  isManifestError ? 'manifest' : 'network',
                  effectiveMode,
                )
                if (nextRoute === 'proxy') {
                  hls.destroy()
                  hlsRef.current = null
                  setIsBuffering(true)
                  // The new attach's teardown replaces the old one, so the
                  // instance this error came from cannot outlive it.
                  attachCleanupRef.current = attachStream(
                    getProxiedUrl(url, true, proxyBase),
                    'proxy',
                  )
                  return
                }

                fail(described)
                break
              }
              case Hls.ErrorTypes.MEDIA_ERROR: {
                if (!mediaRecoveryAttempted) {
                  mediaRecoveryAttempted = true
                  hls.recoverMediaError()
                  return
                }
                fail(described)
                break
              }
              default: {
                // A manifest parsing error means the body is not a manifest.
                // The native player may still handle it.
                if (tryNativeFallback()) return

                // `fail` tears the instance down.
                fail(described)
              }
            }
          })

          hls.attachMedia(video)
          hls.loadSource(sourceUrl)
        })
        .catch(() => {
          if (cancelled) return
          const described: PlaybackError = {
            kind: 'unsupported',
            title: 'HLS playback unavailable',
            message: 'The HLS player could not be loaded in this browser.',
            hint: 'Try a different browser, or open the stream URL directly.',
          }
          setError(described)
          setIsBuffering(false)
          settle()
          onError?.(described)
        })

      return () => {
        // The teardown does two things: it cancels the pending import, and
        // it destroys the hls.js instance this attach created. Without the
        // second half the instance keeps fetching segments after the
        // viewer has moved on.
        cancelled = true

        if (hlsRef.current) {
          hlsRef.current.destroy()
          hlsRef.current = null
        }
      }
    },
    [url, onError, escalate, settle, effectiveMode, proxyBase],
  )

  useEffect(() => {
    if (!url) return

    // Decide the route for this attempt. In auto mode we always try direct
    // first — escalation happens later, only if direct playback fails. The
    // exception is an `http://` stream on an `https://` page, which the
    // browser blocks outright and which therefore always goes through the
    // proxy.
    const route = resolveRoute(url, effectiveMode, startRoute)
    const sourceUrl = route === 'proxy' ? getProxiedUrl(url, true, proxyBase) : url

    // When the player picked the proxy itself — an `http://` stream on an
    // `https://` page — `startRoute` was not consulted, so the route badge
    // and the escalation guard still need to learn about it.
    if (needsProxyForMixedContent(url)) {
      noteRoute(route)
    }

    const cleanup = attachStream(sourceUrl, route)
    attachCleanupRef.current = cleanup

    return () => {
      // The teardown the attach handed back is run first. It cancels a
      // pending hls.js import and destroys the instance it created, so
      // switching channels cannot leave an orphan playing on the same
      // `<video>`.
      cleanup?.()
      attachCleanupRef.current = null

      if (hlsRef.current) {
        hlsRef.current.destroy()
        hlsRef.current = null
      }
      const video = videoRef.current
      if (video) {
        video.removeAttribute('src')
        video.load()
      }
    }
    // `effectiveMode` is what actually changes when the user switches mode;
    // `reloadToken` forces a fresh attempt after a manual retry.
  }, [url, effectiveMode, proxyBase, attachStream, reloadToken, startRoute, noteRoute, sourceIndex])

  // Reflect the element's own media events into React state.
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const onPlay = () => setIsPlaying(true)
    const onPause = () => setIsPlaying(false)
    const onWaiting = () => setIsBuffering(true)
    // The fallback notice stays up until frames are actually flowing, so a
    // fast proxy connection does not make it flash past unreadably.
    const onPlaying = () => {
      setIsBuffering(false)
      settle()
    }
    const onCanPlay = () => setIsBuffering(false)
    const onVolumeChange = () => {
      setVolume(video.volume)
      setIsMuted(video.muted)
    }
    const onMediaError = () => {
      const mediaError = video.error
      if (!mediaError) return

      const described: PlaybackError = {
        kind: mediaError.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED ? 'unsupported' : 'unknown',
        title:
          mediaError.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
            ? 'Unsupported stream'
            : 'Playback error',
        message:
          mediaError.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
            ? 'This browser cannot play the provided stream format.'
            : 'The media element failed to load this stream.',
        hint: 'Confirm the URL points to a valid HLS, MP4 or MPEG-TS stream.',
      }

      // A native <video> load failure on a direct URL is often a CORS block
      // too — this is the path taken by MP4 streams and by Safari's native
      // HLS pipeline, neither of which routes through hls.js.
      if (mediaError.code === MediaError.MEDIA_ERR_NETWORK) {
        const nextRoute = escalate(currentRoute(), 'network', effectiveMode)
        if (nextRoute === 'proxy') {
          setIsBuffering(true)
          // The new attach's teardown replaces the old one, so the failed
          // attempt cannot outlive it.
          attachCleanupRef.current = attachStream(
            getProxiedUrl(url, true, proxyBase),
            'proxy',
          )
          return
        }
      }

      setError(described)
      setIsBuffering(false)
      settle()
      onError?.(described)
    }

    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('waiting', onWaiting)
    video.addEventListener('playing', onPlaying)
    video.addEventListener('canplay', onCanPlay)
    video.addEventListener('volumechange', onVolumeChange)
    video.addEventListener('error', onMediaError)

    return () => {
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('waiting', onWaiting)
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('canplay', onCanPlay)
      video.removeEventListener('volumechange', onVolumeChange)
      video.removeEventListener('error', onMediaError)
    }
  }, [onError, url, attachStream, escalate, currentRoute, settle, effectiveMode, proxyBase])

  // Fullscreen state can change from outside our buttons (Esc key, browser UI).
  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play().catch(() => undefined)
    else video.pause()
  }, [])

  const changeVolume = useCallback((value: number) => {
    const video = videoRef.current
    if (!video) return
    video.volume = value
    video.muted = value === 0
  }, [])

  const toggleMute = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
  }, [])

  const toggleFullscreen = useCallback(() => {
    // In mini mode the container is a 288px box in the corner — fullscreening
    // it would be pointless. The stage placeholder takes its place in the
    // flow, so that is what gets fullscreened instead.
    const target = mini ? stageRef.current : containerRef.current
    if (!target) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    else void target.requestFullscreen().catch(() => undefined)
  }, [mini])

  // Expose the playback controls so the App-level keyboard shortcuts can
  // drive them without lifting any state out of the player.
  useImperativeHandle(
    ref,
    () => ({
      togglePlay,
      toggleMute,
      toggleFullscreen,
      stage: () => stageRef.current,
    }),
    [togglePlay, toggleMute, toggleFullscreen],
  )

  const togglePiP = useCallback(async () => {
    const video = videoRef.current
    if (!video || !document.pictureInPictureEnabled) return
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await video.requestPictureInPicture()
    } catch {
      // PiP can be refused by the browser (e.g. no user gesture). Ignore silently.
    }
  }, [])

  useEffect(() => {
    const onEnter = () => {
      setIsPiPActive(true)
      onPiPChange?.(true)
    }
    const onLeave = () => {
      setIsPiPActive(false)
      onPiPChange?.(false)
    }
    const video = videoRef.current
    if (!video) return
    video.addEventListener('enterpictureinpicture', onEnter)
    video.addEventListener('leavepictureinpicture', onLeave)
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter)
      video.removeEventListener('leavepictureinpicture', onLeave)
    }
  }, [onPiPChange])

  const setQuality = useCallback((level: number) => {
    const hls = hlsRef.current
    if (hls) {
      hls.currentLevel = level
      setCurrentLevel(level)
    }
    setShowSettings(false)
  }, [])

  const retry = useCallback(() => {
    setError(null)
    setReloadToken((token) => token + 1)
  }, [])

  /** Cycles the proxy mode: auto → proxy → direct → auto. */
  const cycleProxyMode = useCallback(() => {
    const next: ProxyMode =
      effectiveMode === 'auto' ? 'proxy' : effectiveMode === 'proxy' ? 'direct' : 'auto'
    setEffectiveMode(next)
  }, [effectiveMode, setEffectiveMode])

  /** The route actually in use, which may differ from the mode in auto mode. */
  const activeRoute = fallback.route

  /** Badge text: the mode, plus the route when auto mode has escalated. */
  const proxyBadge = useMemo(() => {
    if (effectiveMode === 'auto') {
      return activeRoute === 'proxy' ? 'Auto → Proxy' : 'Auto'
    }
    return PROXY_MODE_LABELS[effectiveMode]
  }, [effectiveMode, activeRoute])

  /**
   * Whether the viewer can change the proxy mode here.
   *
   * A source that names its own mode is routed that way whatever the global
   * setting says, so offering a control that would have no effect would be a
   * lie. The badge still shows what is happening.
   */
  const proxyModeIsLocked = sourceMode !== null

  // Auto-hide the control bar while playing.
  const showControlsTemporarily = useCallback(() => {
    setShowControls(true)
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    hideTimerRef.current = window.setTimeout(() => {
      setShowControls(false)
      setShowSettings(false)
    }, CONTROLS_HIDE_DELAY)
  }, [])

  useEffect(() => {
    if (isPlaying && !showSettings) showControlsTemporarily()
    else if (!isPlaying) {
      setShowControls(true)
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    }
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    }
  }, [isPlaying, showSettings, showControlsTemporarily])

  const activeQuality = useMemo(() => {
    if (currentLevel === -1) return 'Auto'
    return levels.find((level) => level.id === currentLevel)?.label ?? `Level ${currentLevel + 1}`
  }, [currentLevel, levels])

  const ErrorIcon = error?.kind === 'network' || error?.kind === 'mixed-content' ? WifiOff : AlertTriangle

  return (
    <div
      ref={setStage}
      data-testid="video-stage"
      className="relative w-full"
    >
    {placeholder}
    <div
      ref={setContainer}
      data-testid="video-player"
      data-mini={mini ? 'true' : 'false'}
      className={`group overflow-hidden bg-black ring-1 ring-white/10 ${
        mini
          ? // In mini mode the container itself becomes the floating box. The
            // <video> never leaves the DOM, so playback and audio continue
            // uninterrupted.
            //
            // The positioning class belongs to the mode rather than being
            // shared: `relative` and `fixed` have the same specificity, so
            // carrying both would leave the winner up to Tailwind's output
            // order.
            'fixed bottom-4 right-4 z-50 aspect-video w-72 rounded-xl shadow-2xl'
          : 'relative aspect-video w-full rounded-xl shadow-2xl'
      } ${compact && !mini ? 'max-h-[42vh] mx-auto' : ''}`}
      onMouseMove={showControlsTemporarily}
      onMouseLeave={() => isPlaying && !showSettings && setShowControls(false)}
    >
      <video
        ref={videoRef}
        className={`h-full w-full bg-black ${mini ? 'object-cover' : 'object-contain'}`}
        playsInline
        autoPlay
        controls={false}
      />

      {/* Status badges — the proxy mode and the live indicator sit side by
          side. They are siblings rather than nested, since a button inside a
          button is invalid markup. */}
      <div className="absolute left-2.5 top-2.5 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={cycleProxyMode}
          disabled={proxyModeIsLocked}
          aria-label={`Proxy mode: ${PROXY_MODE_LABELS[effectiveMode]}.${
            proxyModeIsLocked ? ' This server has its own setting.' : ' Click to change.'
          }`}
          title={
            proxyModeIsLocked
              ? `This server is always routed through: ${PROXY_MODE_LABELS[effectiveMode]}`
              : `Proxy mode: ${PROXY_MODE_LABELS[effectiveMode]} (click to cycle)`
          }
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur transition-colors duration-200 ${
            effectiveMode === 'proxy'
              ? 'border-accent/50 bg-accent/25 text-white'
              : effectiveMode === 'direct'
                ? 'border-white/15 bg-black/60 text-slate-300 hover:text-white'
                : 'border-white/15 bg-black/60 text-slate-200 hover:text-white'
          } ${proxyModeIsLocked ? 'cursor-not-allowed opacity-70' : ''}`}
        >
          <Globe
            className={`h-3 w-3 ${effectiveMode === 'proxy' ? 'text-accent' : 'text-slate-400'}`}
          />
          {proxyBadge}
        </button>

        <LiveStatus hlsRef={hlsRef} videoRef={videoRef} onLiveChange={onLiveChange} />
      </div>

      {/* Fallback notice while auto mode escalates to the proxy */}
      {fallback.isFallingBack && (
        <div className="absolute inset-x-0 top-4 z-10 flex justify-center px-3">
          <div className="flex items-center gap-2 rounded-full border border-accent/40 bg-black/85 px-3 py-1.5 text-xs font-medium text-white backdrop-blur animate-fade-in">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
            Direct playback failed — retrying via proxy…
          </div>
        </div>
      )}

      {/* Click-to-toggle playback over the video surface */}
      {!error && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          // Kept out of the tab order: if it held focus, the space bar would
          // both toggle playback here and re-activate this button.
          tabIndex={-1}
          className="absolute inset-0 cursor-pointer focus:outline-none"
        />
      )}

      {/* Buffering indicator */}
      {isBuffering && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-10 w-10 animate-spin text-accent" />
            <p className="text-xs font-medium uppercase tracking-widest text-white/70">Buffering…</p>
          </div>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div
          data-testid="player-error"
          className="absolute inset-0 flex items-center justify-center bg-ink-950/95 p-6"
        >
          <div className="max-w-md animate-fade-in text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-accent">
              <ErrorIcon className="h-7 w-7" />
            </div>
            <h3 className="font-display text-lg text-white">{error.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{error.message}</p>
            {error.hint && <p className="mt-2 text-xs leading-relaxed text-slate-500">{error.hint}</p>}
            <button
              type="button"
              onClick={retry}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white shadow-glow transition-colors duration-200 hover:bg-accent-hover active:scale-95"
            >
              <RotateCcw className="h-4 w-4" />
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Empty state */}
      {!channel && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-ink-950">
          <p className="text-sm text-slate-500">Select a channel to start watching</p>
        </div>
      )}

      {/* Control bar */}
      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent transition-opacity duration-300 ${
          mini ? 'px-2 pb-2 pt-8' : 'px-3 pb-3 pt-10'
        } ${showControls || !isPlaying ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className={`icon-btn hover:bg-white/15 ${mini ? 'h-7 w-7' : ''}`}
          >
            {mini ? (
              isPlaying ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4" />
              )
            ) : isPlaying ? (
              <Pause className="h-5 w-5" />
            ) : (
              <Play className="h-5 w-5" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
            className={`icon-btn hover:bg-white/15 ${mini ? 'h-7 w-7' : ''}`}
          >
            {isMuted || volume === 0 ? (
              <VolumeX className={mini ? 'h-4 w-4' : 'h-5 w-5'} />
            ) : (
              <Volume2 className={mini ? 'h-4 w-4' : 'h-5 w-5'} />
            )}
          </button>

          {/* The volume slider and the quality menu do not fit in the mini box */}
          {!mini && (
            <input
              type="range"
              className="slider hidden w-24 sm:block"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(event) => changeVolume(Number(event.target.value))}
              aria-label="Volume"
            />
          )}

          <div className="flex-1" />

          {!mini && levels.length > 1 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowSettings((open) => !open)}
                aria-label="Quality settings"
                aria-expanded={showSettings}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-300 transition-colors duration-200 hover:bg-white/10 hover:text-white"
              >
                <Settings2 className="h-4 w-4" />
                <span className="hidden sm:inline">{activeQuality}</span>
              </button>

              {showSettings && (
                <div className="absolute bottom-11 right-0 w-36 overflow-hidden rounded-lg border border-white/10 bg-ink-900/95 py-1 shadow-xl backdrop-blur animate-fade-in">
                  <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                    Quality
                  </p>
                  <button
                    type="button"
                    onClick={() => setQuality(-1)}
                    className={`block w-full px-3 py-1.5 text-left text-sm transition-colors duration-150 hover:bg-white/10 ${
                      currentLevel === -1 ? 'text-accent' : 'text-slate-300'
                    }`}
                  >
                    Auto
                  </button>
                  {levels.map((level) => (
                    <button
                      key={level.id}
                      type="button"
                      onClick={() => setQuality(level.id)}
                      className={`block w-full px-3 py-1.5 text-left text-sm transition-colors duration-150 hover:bg-white/10 ${
                        currentLevel === level.id ? 'text-accent' : 'text-slate-300'
                      }`}
                    >
                      {level.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {typeof document !== 'undefined' && document.pictureInPictureEnabled && !mini && (
            <button
              type="button"
              onClick={togglePiP}
              aria-label="Picture in Picture"
              className={`icon-btn hover:bg-white/15 ${isPiPActive ? 'text-accent' : ''}`}
            >
              <PictureInPicture2 className="h-5 w-5" />
            </button>
          )}

          {mini ? (
            // Fullscreening the 288px box would be pointless, so the button
            // expands the player back into the page instead.
            <button
              type="button"
              onClick={onExpand}
              aria-label="Expand player"
              title="Back to the full player"
              className="icon-btn h-7 w-7 hover:bg-white/15"
            >
              <Maximize className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="icon-btn hover:bg-white/15"
            >
              {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
            </button>
          )}
        </div>
      </div>
    </div>
    </div>
  )
}

export default forwardRef(VideoPlayer)
