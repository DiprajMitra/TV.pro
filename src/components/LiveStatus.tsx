import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type Hls from 'hls.js'
import { Radio, RotateCcw } from 'lucide-react'
import type { LiveStatus as LiveStatusValue } from '../types'
import { computeLiveThreshold, formatLiveLabel, isBehindLiveEdge } from '../utils/liveLatency'

/** How often the live-edge readout is refreshed. */
const POLL_INTERVAL_MS = 1000

interface LiveStatusProps {
  /** The active hls.js instance, or null before one exists. */
  hlsRef: RefObject<Hls | null>
  /** The video element, used for the sync-to-live seek. */
  videoRef: RefObject<HTMLVideoElement | null>
  /** Notified when the stream turns out to be live, or stops being live. */
  onLiveChange?: (isLive: boolean) => void
}

/**
 * The LIVE badge and the sync-to-live control.
 *
 * This lives in its own component on purpose. The latency readout changes
 * about once a second; if that state lived in `VideoPlayer`, the whole player
 * subtree would re-render every second. As a child component, only the badge
 * re-renders.
 *
 * Nothing is rendered for a stream that is not live — a VOD file has no live
 * edge to be behind. The native Safari/iOS path has no hls.js instance at
 * all, so it renders nothing too.
 */
export function LiveStatus({ hlsRef, videoRef, onLiveChange }: LiveStatusProps) {
  const [status, setStatus] = useState<LiveStatusValue | null>(null)

  /** The last values written to state, so unchanged readings are skipped. */
  const lastRef = useRef<LiveStatusValue | null>(null)

  /** The live-ness last reported upstream. */
  const reportedLiveRef = useRef(false)

  /**
   * Seeks to the live edge.
   *
   * `liveSyncPosition` is an absolute timestamp that moves with the playlist,
   * so it has to be read at the moment of the click rather than cached.
   */
  const syncToLive = useCallback(() => {
    const hls = hlsRef.current
    const video = videoRef.current
    if (!hls || !video) return

    const position = hls.liveSyncPosition
    if (position === null || position === undefined) return

    video.currentTime = position
  }, [hlsRef, videoRef])

  useEffect(() => {
    const read = () => {
      const hls = hlsRef.current
      if (!hls) return

      const details = hls.latestLevelDetails

      // `details.live` starts out true and is only cleared by an
      // #EXT-X-ENDLIST, so a playlist that has not been parsed yet would
      // look live. Requiring at least one segment rules that out.
      const isLive = details?.live === true && details.fragments.length > 0

      if (isLive !== reportedLiveRef.current) {
        reportedLiveRef.current = isLive
        onLiveChange?.(isLive)
      }

      if (!isLive) {
        // A stream that stopped being live (it ended) should clear the badge.
        if (lastRef.current !== null) {
          lastRef.current = null
          setStatus(null)
        }
        return
      }

      // hls.js reports the latency as a delta — the seconds behind the live
      // edge — not as an absolute position.
      const latency = hls.latency
      const threshold = computeLiveThreshold(hls.targetLatency, details?.targetduration)
      const latencySeconds = Math.max(0, Math.round(latency))
      const isBehind = isBehindLiveEdge(latency, threshold)

      const previous = lastRef.current
      if (
        previous &&
        previous.latencySeconds === latencySeconds &&
        previous.isBehind === isBehind &&
        previous.threshold === threshold
      ) {
        return
      }

      const next: LiveStatusValue = { isLive: true, latencySeconds, isBehind, threshold }
      lastRef.current = next
      setStatus(next)
    }

    read()
    const timer = window.setInterval(read, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [hlsRef, onLiveChange])

  // Report a stream that is no longer live when the player goes away.
  useEffect(
    () => () => {
      if (reportedLiveRef.current) {
        reportedLiveRef.current = false
        onLiveChange?.(false)
      }
    },
    [onLiveChange],
  )

  if (!status) return null

  const label = formatLiveLabel(status.latencySeconds, status.isBehind)

  return (
    <div className="flex items-center gap-1.5">
      <span
        role="status"
        aria-live="polite"
        data-testid="live-badge"
        data-latency={status.latencySeconds}
        data-threshold={status.threshold}
        title={
          status.isBehind
            ? `${status.latencySeconds}s behind the live edge`
            : 'Playing at the live edge'
        }
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur transition-colors duration-200 ${
          status.isBehind
            ? 'border-white/15 bg-black/60 text-slate-400'
            : 'border-accent/50 bg-accent/25 text-white'
        }`}
      >
        <Radio
          className={`h-3 w-3 ${status.isBehind ? 'text-slate-500' : 'text-accent'}`}
          aria-hidden="true"
        />
        {label}
      </span>

      {status.isBehind && (
        <button
          type="button"
          onClick={syncToLive}
          data-testid="sync-to-live"
          aria-label="Sync to live"
          title="Jump to the live edge"
          className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/60 px-2 py-1 text-[11px] font-medium text-slate-200 backdrop-blur transition-colors duration-200 hover:bg-black/85 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Sync to live
        </button>
      )}
    </div>
  )
}

export default LiveStatus
