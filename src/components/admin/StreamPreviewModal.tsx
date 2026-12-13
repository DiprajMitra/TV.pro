import { useCallback, useEffect, useRef, useState } from 'react'
import type Hls from 'hls.js'
import type { ErrorData } from 'hls.js'
import { AlertTriangle, Loader2, Play, X } from 'lucide-react'

interface StreamPreviewModalProps {
  /** The stream URL to test. Empty means the modal is closed. */
  url: string
  /** The title shown above the player. */
  title: string
  /** Called when the modal is dismissed. */
  onClose: () => void
}

type TestState = 'idle' | 'loading' | 'playing' | 'error'

/**
 * Detects browsers that should use native HLS playback instead of hls.js.
 *
 * Safari and iOS are the only platforms with a usable native HLS pipeline;
 * everywhere else hls.js is required.
 */
function prefersNativeHls(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/i.test(ua) || /Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua)
}

/**
 * A small HLS preview used to check a stream before it is published.
 *
 * It deliberately does not go through the proxy: the admin wants to know
 * whether the link itself works, not whether the proxy can reach it. The
 * playback path mirrors the main player's — native HLS where the browser has
 * it, hls.js everywhere else — so a stream that plays here plays there.
 */
export function StreamPreviewModal({ url, title, onClose }: StreamPreviewModalProps) {
  const [state, setState] = useState<TestState>('idle')
  const [message, setMessage] = useState<string | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)

  /**
   * Closes the modal, keeping the callback identity stable so the effect
   * below does not tear the stream down on every render.
   */
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // Tear the stream down whenever the modal closes or the URL changes.
  useEffect(() => {
    if (!url) return

    const video = videoRef.current
    if (!video) return

    let cancelled = false

    const teardown = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy()
        hlsRef.current = null
      }
      video.removeAttribute('src')
      video.load()
    }

    setState('loading')
    setMessage(null)

    const isHlsSource = /\.m3u8(\?.*)?$/i.test(url)

    if (!isHlsSource) {
      video.src = url
      setState('playing')
    } else if (prefersNativeHls() && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url
      setState('playing')
    } else {
      void import('hls.js')
        .then(({ default: Hls }) => {
          if (cancelled) return

          if (!Hls.isSupported()) {
            setState('error')
            setMessage('This browser cannot play HLS streams.')
            return
          }

          const hls: Hls = new Hls({
            enableWorker: true,
            lowLatencyMode: true,
            startLevel: -1,
            manifestLoadPolicy: {
              default: {
                maxTimeToFirstByteMs: 8000,
                maxLoadTimeMs: 10000,
                timeoutRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
                errorRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
              },
            },
          })

          hlsRef.current = hls

          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (cancelled) return
            setState('playing')
            void video.play().catch(() => {
              // Autoplay can be refused; the admin can press play manually.
            })
          })

          hls.on(Hls.Events.ERROR, (_event: string, data: ErrorData) => {
            if (cancelled) return
            if (!data.fatal) return

            if (data.type === 'networkError') {
              setState('error')
              setMessage(
                'The manifest could not be loaded. The link may be dead, or it may refuse cross-origin requests.',
              )
              hls.destroy()
              hlsRef.current = null
              return
            }

            if (data.type === 'mediaError') {
              hls.recoverMediaError()
              return
            }

            setState('error')
            setMessage(data.details || 'The stream could not be played.')
            hls.destroy()
            hlsRef.current = null
          })

          hls.attachMedia(video)
          hls.loadSource(url)
        })
        .catch(() => {
          if (cancelled) return
          setState('error')
          setMessage('Could not load the HLS player.')
        })
    }

    return () => {
      cancelled = true
      teardown()
    }
  }, [url])

  // Escape closes the modal.
  useEffect(() => {
    if (!url) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [url])

  /** Starts playback that the browser refused to autostart. */
  const play = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    void video.play()
  }, [])

  if (!url) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Test stream: ${title}`}
      data-testid="stream-preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              Test stream
            </p>
            <p className="truncate text-sm font-medium text-white">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="icon-btn"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-video w-full bg-black">
          <video
            ref={videoRef}
            className="h-full w-full"
            playsInline
            muted
            controls
            data-testid="stream-preview-video"
          />

          {state === 'loading' && (
            <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/60 text-sm text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              Connecting…
            </div>
          )}

          {state === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 px-6 text-center">
              <AlertTriangle className="h-6 w-6 text-rose-400" />
              <p className="text-sm text-slate-200">{message}</p>
            </div>
          )}

          {state === 'playing' && (
            <button
              type="button"
              onClick={play}
              aria-label="Play stream"
              className="absolute inset-0 flex items-center justify-center bg-black/10 opacity-0 transition-opacity duration-200 hover:opacity-100"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/70 text-white">
                <Play className="h-6 w-6" />
              </span>
            </button>
          )}
        </div>

        <div className="border-t border-white/10 px-4 py-3">
          <p className="truncate font-mono text-[11px] text-slate-500">{url}</p>
        </div>
      </div>
    </div>
  )
}

export default StreamPreviewModal
