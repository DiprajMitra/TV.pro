/**
 * A guard against a superseded run writing into the run that replaced it.
 *
 * The pattern: a long job is started, it is superseded by a newer one, and
 * the old job's callbacks — which may fire late, after an abort — must not
 * touch the new job's state.
 *
 * This is easy to get wrong and hard to see. The symptom is not an error
 * message; it is state that silently stops updating. A superseded run's
 * "done" callback stops the *new* run's timer, so the new run's results
 * accumulate where nothing ever reads them: the progress bar moves and the
 * results never appear.
 *
 * The guard is a plain object rather than a React hook so it can be
 * exercised without a browser.
 */

/**
 * The identity of the run that is currently in flight.
 *
 * The object is compared by reference, so every run gets its own.
 */
export interface RunToken {
  /** Whether the run has been superseded or cancelled. */
  readonly superseded: boolean
}

/**
 * Starts a run and returns its token.
 *
 * @returns The token for the new run.
 */
export function startRun(): RunToken {
  return { superseded: false }
}

/**
 * Marks a run as superseded.
 *
 * @param token The run to supersede.
 */
export function supersedeRun(token: RunToken): void {
  ;(token as { superseded: boolean }).superseded = true
}

/**
 * Whether a run is still the current one.
 *
 * A callback from a run that has been superseded must return early rather
 * than write into the state of the run that replaced it.
 *
 * @param current The token of the current run, or null when there is none.
 * @param token   The token of the run the callback belongs to.
 * @returns True when the callback may proceed.
 */
export function isCurrentRun(current: RunToken | null, token: RunToken): boolean {
  if (!current) return false
  if (current.superseded) return false
  return current === token
}
