/**
 * Verifies the pure live-latency helpers.
 *
 * These functions decide when the LIVE badge turns gray, and they are the part
 * of the live indicator that is hardest to exercise against a real stream —
 * most public HLS test streams are VOD. Keeping them free of React and
 * hls.js imports means they can be checked in plain Node.
 *
 * Run with: npm run verify:latency
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const outFile = join(mkdtempSync(join(tmpdir(), 'live-latency-')), 'liveLatency.mjs')

execFileSync(
  'npx',
  ['esbuild', 'src/utils/liveLatency.ts', '--bundle', '--format=esm', `--outfile=${outFile}`],
  { stdio: 'inherit' },
)

const { computeLiveThreshold, isBehindLiveEdge, formatLiveLabel } = await import(
  pathToFileURL(outFile).href
)

const cases = [
  ['no hold-back and no target duration falls back to the default', computeLiveThreshold(null, null), 10],
  ['undefined inputs fall back to the default', computeLiveThreshold(undefined, undefined), 10],
  ['the target latency plus half a target duration', computeLiveThreshold(10, 4), 12],
  ['a long hold-back produces a long threshold', computeLiveThreshold(30, 10), 35],
  ['the threshold never drops below the floor', computeLiveThreshold(0.5, 0.5), 5],
  ['a missing hold-back falls back to the default plus the slack', computeLiveThreshold(null, 4), 12],
  [
    "hls.js's default sync distance is three target durations",
    computeLiveThreshold(33, 11),
    38.5,
  ],
  ['within the threshold counts as live', isBehindLiveEdge(3, 7), false],
  ['past the threshold counts as behind', isBehindLiveEdge(8, 7), true],
  ['a live badge reads LIVE', formatLiveLabel(2, false), 'LIVE'],
  ['a behind badge shows the gap', formatLiveLabel(12, true), 'LIVE −12s'],
]

let failures = 0

for (const [name, actual, expected] of cases) {
  const pass = actual === expected
  if (!pass) failures += 1
  const detail = pass ? '' : ` — expected ${JSON.stringify(expected)}`
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail}`)
}

console.log(`\n${cases.length - failures}/${cases.length} checks passed`)
process.exit(failures === 0 ? 0 : 1)
