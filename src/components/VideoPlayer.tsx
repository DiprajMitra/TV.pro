import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type Hls from 'hls.js'
import type { ErrorData, Level } from 'hls.js'
import {
  AlertTriangle,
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
import type { Channel, PlaybackError, QualityLevel } from '../types'

interface VideoPlayerProps {
  channel: Channel | null
  /** Called when playback fails, so the parent can surface a summary of the error. */
  onError?: (error: PlaybackError) => void
}

const CONTROLS_HIDE_DELAY = 2800

/** Builds a player-facing error from an hls.js error payload. */
function describeHlsError(data: ErrorData): PlaybackError {
  const detail = data.details ?? ''

  if (data.type === 'networkError') {
    if (detail.includes('manifestLoadError') || detail.includes('manifestLoadTimeOut')) {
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
 * Detects the classic "loaded an http:// stream on an https:// page" problem,
 * which browsers block silently — hls.js reports it as a manifest load failure.
 */
function detectMixedContent(url: string): PlaybackError | null {
  if (typeof window === 'undefined') return null
  if (window.location.protocol !== 'https:') return null
  if (!url.startsWith('http://')) return null

  return {
    kind: 'mixed-content',
    title: 'Mixed content blocked',
    message: 'This channel uses an insecure http:// URL, which your browser blocks on an https:// page.',
    hint: 'Ask your provider for an https:// stream, or serve the app over http:// locally.',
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

export function VideoPlayer({ channel, onError }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const hlsRef = useRef<Hls | null>(null)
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

  const url = channel?.url ?? ''

  /** Loads the stream into the <video> element, tearing down any previous source. */
  const attachStream = useCallback(() => {
    const video = videoRef.current
    if (!video || !url) return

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

    const mixedContent = detectMixedContent(url)
    if (mixedContent) {
      setError(mixedContent)
      setIsBuffering(false)
      onError?.(mixedContent)
      return
    }

    const isHlsSource = /\.m3u8(\?.*)?$/i.test(url)

    if (!isHlsSource) {
      // Native playback for MP4/WebM and any other format the browser understands.
      video.src = url
      return
    }

    // Safari and iOS play HLS natively — use the browser's own pipeline there.
    if (prefersNativeHls() && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url
      return
    }

    // hls.js is ~600kB, so it is loaded on demand only for HLS sources.
    let cancelled = false

    void import('hls.js')
      .then(({ default: Hls }) => {
        if (cancelled) return
        if (!Hls.isSupported()) {
          // No MSE support — fall back to whatever the browser can play natively.
          video.src = url
          return
        }

        // hls.js recovery helpers return void, so we track attempts ourselves
        // to guarantee we only try to recover once per error type.
        let networkRecoveryAttempted = false
        let mediaRecoveryAttempted = false

        const hls: Hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
          backBufferLength: 90,
          maxBufferLength: 30,
          capLevelToPlayerSize: true,
          startLevel: -1,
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

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return

          const fail = (described: PlaybackError) => {
            setError(described)
            setIsBuffering(false)
            onError?.(described)
          }

          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR: {
              // Attempt one silent recovery before surfacing the error to the user.
              if (!networkRecoveryAttempted) {
                networkRecoveryAttempted = true
                hls.startLoad()
                return
              }
              fail(describeHlsError(data))
              break
            }
            case Hls.ErrorTypes.MEDIA_ERROR: {
              if (!mediaRecoveryAttempted) {
                mediaRecoveryAttempted = true
                hls.recoverMediaError()
                return
              }
              fail(describeHlsError(data))
              break
            }
            default: {
              fail(describeHlsError(data))
              hls.destroy()
              hlsRef.current = null
            }
          }
        })

        hls.attachMedia(video)
        hls.loadSource(url)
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
        onError?.(described)
      })

    return () => {
      cancelled = true
    }
  }, [url, onError])

  useEffect(() => {
    attachStream()

    return () => {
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
  }, [attachStream, reloadToken])

  // Reflect the element's own media events into React state.
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const onPlay = () => setIsPlaying(true)
    const onPause = () => setIsPlaying(false)
    const onWaiting = () => setIsBuffering(true)
    const onPlaying = () => setIsBuffering(false)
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
        hint: 'Confirm the URL points to a valid HLS (.m3u8) or MP4 stream.',
      }
      setError(described)
      setIsBuffering(false)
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
  }, [onError])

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
    const container = containerRef.current
    if (!container) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    else void container.requestFullscreen().catch(() => undefined)
  }, [])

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
    const onEnter = () => setIsPiPActive(true)
    const onLeave = () => setIsPiPActive(false)
    const video = videoRef.current
    if (!video) return
    video.addEventListener('enterpictureinpicture', onEnter)
    video.addEventListener('leavepictureinpicture', onLeave)
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter)
      video.removeEventListener('leavepictureinpicture', onLeave)
    }
  }, [])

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
      ref={containerRef}
      className="group relative aspect-video w-full overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/10"
      onMouseMove={showControlsTemporarily}
      onMouseLeave={() => isPlaying && !showSettings && setShowControls(false)}
    >
      <video
        ref={videoRef}
        className="h-full w-full bg-black object-contain"
        playsInline
        autoPlay
        controls={false}
      />

      {/* Click-to-toggle playback over the video surface */}
      {!error && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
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
        <div className="absolute inset-0 flex items-center justify-center bg-ink-950/95 p-6">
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
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 pb-3 pt-10 transition-opacity duration-300 ${
          showControls || !isPlaying ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="icon-btn hover:bg-white/15"
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
            className="icon-btn hover:bg-white/15"
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="h-5 w-5" />
            ) : (
              <Volume2 className="h-5 w-5" />
            )}
          </button>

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

          <div className="flex-1" />

          {levels.length > 1 && (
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

          {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
            <button
              type="button"
              onClick={togglePiP}
              aria-label="Picture in Picture"
              className={`icon-btn hover:bg-white/15 ${isPiPActive ? 'text-accent' : ''}`}
            >
              <PictureInPicture2 className="h-5 w-5" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="icon-btn hover:bg-white/15"
          >
            {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
          </button>
        </div>
      </div>
    </div>
  )
}

export default VideoPlayer
