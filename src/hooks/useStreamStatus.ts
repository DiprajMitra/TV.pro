import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChannelStatus } from '../types'
import {
  checkStreams,
  PROBE_TIMEOUT_MS,
  type BatchProgress,
  type ProbeResult,
} from '../utils/streamStatus'
import { isCurrentRun, startRun, supersedeRun, type RunToken } from '../utils/runGuard'

/** How often settled probe results are flushed into React state. */
const FLUSH_INTERVAL_MS = 250

/**
 * Owns the stream-status state and runs the batch probe.
 *
 * Results are accumulated in a plain object and flushed to React state on a
 * timer rather than on every single probe. A probe finishes every few hundred
 * milliseconds; flushing each one would re-render the whole channel list for
 * every result.
 */
export function useStreamStatus() {
  /** Status per channel id. */
  const [statuses, setStatuses] = useState<Record<string, ChannelStatus>>({})

  /** Live progress counters for the running check. */
  const [progress, setProgress] = useState<BatchProgress | null>(null)

  /** True while a check is running. */
  const [isChecking, setIsChecking] = useState(false)

  /**
   * Results collected since the last flush.
   *
   * Kept in a ref so the batch runner can write to it without re-rendering.
   */
  const pendingRef = useRef<Record<string, ChannelStatus>>({})

  /** The abort controller for the current run, so it can be cancelled. */
  const controllerRef = useRef<AbortController | null>(null)

  /**
   * The token of the current run.
   *
   * A superseded run's callbacks must not touch the state of the run that
   * replaced it. The token is what tells the two apart — the abort
   * controller alone is not enough, because an aborted request can still
   * land its callbacks.
   */
  const runRef = useRef<RunToken | null>(null)

  /** The flush timer handle. */
  const flushTimerRef = useRef<number | null>(null)

  /** Flushes collected results into React state. */
  const flush = useCallback(() => {
    flushTimerRef.current = null
    const pending = pendingRef.current
    if (Object.keys(pending).length === 0) return

    pendingRef.current = {}
    setStatuses((current) => ({ ...current, ...pending }))
  }, [])

  /** Starts the periodic flush timer. */
  const startFlushTimer = useCallback(() => {
    if (flushTimerRef.current !== null) return
    flushTimerRef.current = window.setInterval(() => {
      flush()
    }, FLUSH_INTERVAL_MS)
  }, [flush])

  /** Stops the periodic flush timer. */
  const stopFlushTimer = useCallback(() => {
    if (flushTimerRef.current === null) return
    window.clearInterval(flushTimerRef.current)
    flushTimerRef.current = null
  }, [])

  /**
   * Runs a status check over the given channels.
   *
   * Any previously stored status is reset so a stale verdict from an earlier
   * playlist is never shown.
   *
   * @param targets   The channels to probe.
   * @param proxyBase The proxy the probes are routed through.
   */
  const check = useCallback(
    (targets: Array<{ id: string; url: string }>, proxyBase?: string) => {
      if (targets.length === 0) return

      // Cancel a run that is still in flight.
      controllerRef.current?.abort()
      if (runRef.current) supersedeRun(runRef.current)

      const controller = new AbortController()
      controllerRef.current = controller

      const run = startRun()
      runRef.current = run

      pendingRef.current = {}
      setStatuses({})
      setProgress({ completed: 0, total: targets.length, online: 0, offline: 0 })
      setIsChecking(true)
      startFlushTimer()

      void checkStreams(
        targets,
        {
          onResult: (channelId: string, result: ProbeResult) => {
            // A superseded run must not write into the run that replaced
            // it: its result would be counted as the new run's, and the
            // probe is looking at a different list of channels.
            if (!isCurrentRun(runRef.current, run)) return
            pendingRef.current[channelId] = result.status
          },
          onProgress: (next: BatchProgress) => {
            if (!isCurrentRun(runRef.current, run)) return
            setProgress(next)
          },
          onDone: () => {
            // A superseded run must not touch the state of the run that
            // replaced it. Stopping the flush timer here would leave the
            // new run's results sitting in the pending map, never
            // rendered — the progress bar would move and the green and red
            // dots would never appear.
            if (!isCurrentRun(runRef.current, run)) return

            stopFlushTimer()
            flush()
            setIsChecking(false)
            setProgress(null)
            controllerRef.current = null
            runRef.current = null
          },
        },
        { timeoutMs: PROBE_TIMEOUT_MS, signal: controller.signal, proxyBase },
      )
    },
    [flush, startFlushTimer, stopFlushTimer],
  )

  /** Cancels a running check. In-flight requests are aborted immediately. */
  const cancel = useCallback(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    // The cancelled run's callbacks must not write into the state either.
    if (runRef.current) supersedeRun(runRef.current)
    runRef.current = null
    stopFlushTimer()
    flush()
    setIsChecking(false)
    setProgress(null)
  }, [flush, stopFlushTimer])

  /** Clears every stored status. */
  const reset = useCallback(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    if (runRef.current) supersedeRun(runRef.current)
    runRef.current = null
    stopFlushTimer()
    pendingRef.current = {}
    setStatuses({})
    setProgress(null)
    setIsChecking(false)
  }, [stopFlushTimer])

  // Abort any in-flight probes when the component unmounts.
  useEffect(() => {
    return () => {
      controllerRef.current?.abort()
      if (runRef.current) supersedeRun(runRef.current)
      runRef.current = null
      if (flushTimerRef.current !== null) window.clearInterval(flushTimerRef.current)
    }
  }, [])

  /**
   * Counts per status, used to decide whether the "hide offline" toggle is
   * meaningful yet and to render the summary line.
   */
  const counts = useMemo(() => {
    let unknown = 0
    let checking = 0
    let online = 0
    let offline = 0

    for (const value of Object.values(statuses)) {
      if (value === 'online') online += 1
      else if (value === 'offline') offline += 1
      else if (value === 'checking') checking += 1
      else unknown += 1
    }

    return { unknown, checking, online, offline }
  }, [statuses])

  // The returned object is memoised so consumers can depend on it in effect
  // dependency arrays without restarting their effects.
  return useMemo(
    () => ({ statuses, counts, progress, isChecking, check, cancel, reset }),
    [statuses, counts, progress, isChecking, check, cancel, reset],
  )
}
