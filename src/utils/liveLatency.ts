/**
 * Live-edge latency math.
 *
 * These helpers are deliberately free of React and hls.js imports so the
 * threshold logic can be exercised in isolation — it is the part of the live
 * indicator that is easy to get subtly wrong and hard to test against a real
 * stream.
 */

/**
 * Threshold used when the server tells us nothing about its hold-back.
 *
 * Matches hls.js's own default sync distance, so a stream that says nothing
 * is judged against the same yardstick hls.js uses to keep the viewer in
 * place.
 */
export const DEFAULT_TARGET_LATENCY_SECONDS = 10

/**
 * The floor for the "behind live" threshold.
 *
 * A stream with a very short target duration would otherwise produce a
 * threshold of a fraction of a second, and the badge would flap between live
 * and behind on every playlist update.
 */
export const MIN_THRESHOLD_SECONDS = 5

/**
 * How many extra target durations of drift are tolerated before the viewer
 * counts as "behind live".
 *
 * The threshold is the distance hls.js intends to keep from the live edge
 * (`hls.targetLatency`) plus this margin. hls.js's `targetLatency` is
 * already the right yardstick: it is the playlist's `HOLD-BACK` when the
 * server declares one, and otherwise `liveSyncDurationCount` (3) times the
 * target duration.
 *
 * The margin has to exist at all, because `hls.latency` is the *measured*
 * distance from the edge while `targetLatency` is the *intended* one, and
 * the two never agree exactly — the viewer is normally a little behind the
 * intent, and the badge would otherwise sit gray the whole time. Half a
 * target duration is enough to cover that gap without hiding a real drift:
 * the viewer who falls a full segment behind the intent is genuinely behind.
 */
export const TARGET_DURATION_MULTIPLIER = 0.5

/**
 * Computes how far behind the live edge the viewer may drift before the
 * badge turns gray.
 *
 * @param targetLatency  The distance hls.js intends to keep behind the edge
 *                       (`HOLD-BACK` / `PART-HOLD-BACK`, or the configured
 *                       live-sync distance), or null when it is unknown.
 * @param targetDuration The playlist's target duration in seconds.
 */
export function computeLiveThreshold(
  targetLatency: number | null | undefined,
  targetDuration: number | null | undefined,
): number {
  const duration = targetDuration && targetDuration > 0 ? targetDuration : 0
  const slack = duration * TARGET_DURATION_MULTIPLIER

  // Without a target latency we only know the target duration, so the slack
  // alone has to carry the threshold.
  const base =
    targetLatency && targetLatency > 0 ? targetLatency : DEFAULT_TARGET_LATENCY_SECONDS

  return Math.max(base + slack, MIN_THRESHOLD_SECONDS)
}

/**
 * Whether the viewer has fallen behind the live edge.
 *
 * @param latency   Seconds behind the live edge (hls.js reports this as a
 *                  delta, not an absolute position).
 * @param threshold The threshold from {@link computeLiveThreshold}.
 */
export function isBehindLiveEdge(latency: number, threshold: number): boolean {
  return latency > threshold
}

/**
 * Formats the badge text.
 *
 * When the viewer is behind, the gap is shown so the badge is actionable
 * rather than just alarming.
 */
export function formatLiveLabel(latencySeconds: number, isBehind: boolean): string {
  if (!isBehind) return 'LIVE'
  const seconds = Math.max(0, Math.round(latencySeconds))
  return `LIVE −${seconds}s`
}
