import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * Checks the proxy URL helpers.
 *
 * The proxy is the app's escape hatch from CORS, so the one thing it must
 * never do is wrap a URL twice. A self-referential URL — a proxy pointing
 * at itself — returns the proxy's own error page instead of the stream,
 * and the failure looks like a dead channel rather than a bug.
 *
 * These checks are pure functions, so they run in plain Node.
 *
 * Run with: npm run verify:proxy-urls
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

const { getProxiedUrl, isProxiedUrl, unwrapProxiedUrl, normalizeBase, setKnownProxyBases } =
  await loadModule('src/utils/proxy.ts')

// ---------------------------------------------------------------------
console.log('Normalising a base')
// ---------------------------------------------------------------------

check('a base is normalised', normalizeBase('https://a.example/') === 'https://a.example')
check(
  'a base under a path keeps the path',
  normalizeBase('https://a.example/proxy/') === 'https://a.example/proxy',
)
check('an empty base is not usable', normalizeBase('') === null)
check('a non-http base is not usable', normalizeBase('ftp://a.example') === null)
check('a nonsense base is not usable', normalizeBase('not a url') === null)

// ---------------------------------------------------------------------
console.log('\nWrapping a URL')
// ---------------------------------------------------------------------

setKnownProxyBases(['https://known.example'])

const wrapped = getProxiedUrl('https://stream.example/live.m3u8', true, 'https://known.example')
check('the URL is wrapped', wrapped.includes('stream.example'), wrapped)
check('the target is carried as a parameter', wrapped.includes('?url='), wrapped)
check(
  'the target survives the encoding',
  decodeURIComponent(wrapped.split('?url=')[1]) === 'https://stream.example/live.m3u8',
  wrapped,
)
check('a URL is not wrapped when the proxy is off', getProxiedUrl('https://a.example/x', false) === 'https://a.example/x')
check('an empty URL is left alone', getProxiedUrl('', true) === '')

// ---------------------------------------------------------------------
console.log('\nWrapping is idempotent')
// ---------------------------------------------------------------------

check('a wrapped URL is recognised', isProxiedUrl(wrapped))
check(
  'wrapping a wrapped URL changes nothing',
  getProxiedUrl(wrapped, true, 'https://known.example') === wrapped,
  getProxiedUrl(wrapped, true, 'https://known.example'),
)
check(
  'the wrapped URL unwraps to the original',
  unwrapProxiedUrl(wrapped) === 'https://stream.example/live.m3u8',
  String(unwrapProxiedUrl(wrapped)),
)
check('an unwrapped URL does not unwrap', unwrapProxiedUrl('https://stream.example/x') === null)

// ---------------------------------------------------------------------
console.log('\nAn unregistered base')
// ---------------------------------------------------------------------

// The base the app is about to use is checked even when it has not been
// registered — a new endpoint must not produce a self-referential URL.
const unregistered = getProxiedUrl(
  'https://stream.example/live.m3u8',
  true,
  'https://unregistered.example',
)
check(
  'an unregistered base still wraps the URL',
  unregistered.includes('unregistered.example'),
  unregistered,
)
check(
  'an unregistered base is still recognised as a proxy',
  isProxiedUrl(unregistered, 'https://unregistered.example'),
  unregistered,
)
check(
  'wrapping through an unregistered base twice changes nothing',
  getProxiedUrl(unregistered, true, 'https://unregistered.example') === unregistered,
  getProxiedUrl(unregistered, true, 'https://unregistered.example'),
)
check(
  'without the base the unregistered proxy is not recognised',
  isProxiedUrl(unregistered) === false,
  unregistered,
)

// ---------------------------------------------------------------------
console.log('\nSeveral bases at once')
// ---------------------------------------------------------------------

setKnownProxyBases(['https://one.example', 'https://two.example'])

const throughOne = getProxiedUrl('https://stream.example/a.m3u8', true, 'https://one.example')
const throughTwo = getProxiedUrl('https://stream.example/a.m3u8', true, 'https://two.example')

check('both bases wrap the URL', throughOne !== throughTwo)
check('the first base is recognised', isProxiedUrl(throughOne))
check('the second base is recognised', isProxiedUrl(throughTwo))
check(
  'a URL wrapped through one base is not re-wrapped through another',
  getProxiedUrl(throughOne, true, 'https://two.example') === throughOne,
  getProxiedUrl(throughOne, true, 'https://two.example'),
)

console.log(`\n${passed} passed, ${failed} failed.`)
if (failed > 0) process.exit(1)
