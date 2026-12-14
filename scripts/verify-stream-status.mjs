import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * Checks the stream-status probe's run guard.
 *
 * The probe is a long job that can be superseded: the user hits "check
 * again" while the first run is still in flight. The first run is aborted,
 * but an aborted request still lands its callbacks — the abort only
 * prevents the *response*, not the code that was already scheduled.
 *
 * The failure this guards against is silent. A superseded run's "done"
 * callback stops the *new* run's flush timer, so the new run's verdicts
 * accumulate in a map nobody reads: the progress bar moves and the green
 * and red dots never appear. Nothing throws. The probe just quietly stops
 * reporting.
 *
 * These checks exercise the guard as a pure function, so they run in plain
 * Node with no browser.
 *
 * Run with: npm run verify:stream-status
 */

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

let passed = 0
let failed = 0

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failed += 1
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

/** Bundles a module so it can be exercised without a browser. */
async function loadModule(entry) {
  const result = await build({
    entryPoints: [path.join(ROOT, entry)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'node20',
  })

  const code = result.outputFiles[0].text
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

const { startRun, supersedeRun, isCurrentRun } = await loadModule('src/utils/runGuard.ts')

// ---------------------------------------------------------------------
console.log('A fresh run')
// ---------------------------------------------------------------------

const first = startRun()

check('a fresh run is the current run', isCurrentRun(first, first))
check('a fresh run is not superseded', first.superseded === false)

// ---------------------------------------------------------------------
console.log('\nA superseded run')
// ---------------------------------------------------------------------

const second = startRun()
supersedeRun(first)

check('a superseded run is not the current run', isCurrentRun(second, first) === false)
check('a superseded run says so', first.superseded === true)
check('the replacement run is still current', isCurrentRun(second, second))

// ---------------------------------------------------------------------
console.log('\nA cancelled run')
// ---------------------------------------------------------------------

// A cancelled run is superseded too: `cancel()` nulls the current run, so
// there is no current run at all.
const third = startRun()
supersedeRun(third)

check('a cancelled run is not current', isCurrentRun(null, third) === false)
check('no current run rejects every callback', isCurrentRun(null, third) === false)
check('no current run rejects a fresh run too', isCurrentRun(null, startRun()) === false)

// ---------------------------------------------------------------------
console.log('\nThe run that replaced it')
// ---------------------------------------------------------------------

// The dangerous case: the old run's callbacks arrive *after* the new run
// has started. Every one of them must be rejected, or the old run writes
// into the new run's state.
const oldRun = startRun()
const newRun = startRun()
supersedeRun(oldRun)

let oldResultsWritten = 0
let oldProgressWritten = 0
let oldDoneFired = 0

const guardResult = isCurrentRun(newRun, oldRun)
if (guardResult) oldResultsWritten += 1
if (guardResult) oldProgressWritten += 1
if (guardResult) oldDoneFired += 1

check('a late result from the old run is discarded', oldResultsWritten === 0)
check('a late progress update from the old run is discarded', oldProgressWritten === 0)
check('the old run\'s done callback does not fire', oldDoneFired === 0)

// ---------------------------------------------------------------------
console.log('\nThe flush timer')
// ---------------------------------------------------------------------

// The concrete symptom: the old run's "done" stops the new run's flush
// timer. Model the timer as a flag and prove the old run's done cannot
// clear it.
let flushTimerRunning = true

const stopFlushTimer = () => {
  flushTimerRunning = false
}

const oldDone = () => {
  if (!isCurrentRun(newRun, oldRun)) return
  stopFlushTimer()
}

oldDone()

check('the old run cannot stop the new run\'s flush timer', flushTimerRunning === true)

const newDone = () => {
  if (!isCurrentRun(newRun, newRun)) return
  stopFlushTimer()
}

newDone()
check('the new run can stop its own flush timer', flushTimerRunning === false)

// ---------------------------------------------------------------------
console.log('\nTwo runs racing')
// ---------------------------------------------------------------------

// The user hits "check" twice in a row. The second run supersedes the
// first; the first's callbacks must all be inert.
const race = [startRun(), startRun(), startRun()]
supersedeRun(race[0])
supersedeRun(race[1])

const accepted = race.filter((token) => isCurrentRun(race[2], token))
check('only the last run is accepted', accepted.length === 1 && accepted[0] === race[2])

// ---------------------------------------------------------------------
console.log('\nThe guard is not a shared flag')
// ---------------------------------------------------------------------

// Two independent runs must not share state: superseding one must not
// affect the other. A module-level boolean would break this.
const independent = startRun()
supersedeRun(third)
check('superseding one run leaves another alone', isCurrentRun(independent, independent))
check('the independent run is not marked superseded', independent.superseded === false)

console.log(`\n${passed} passed, ${failed} failed.`)
if (failed > 0) process.exit(1)
