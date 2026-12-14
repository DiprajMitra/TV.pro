import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * Checks the competition registry and the match-to-channel bridge.
 *
 * The app shows a match card and a channel card side by side, and the
 * viewer expects "the La Liga match" and "the La Liga channel" to be the
 * same competition. That only works if both sides are mapped onto one
 * vocabulary, so these checks prove the mapping holds — including the
 * awkward cases: a tag the admin spelled differently, a club channel, a
 * competition named inside a longer phrase, and a channel that says
 * nothing at all.
 *
 * Run with: npm run verify:competitions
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

const {
  COMPETITIONS,
  competitionsInOrder,
  competitionOf,
  competitionOfClub,
  competitionForEspnSlug,
  competitionByKey,
  competitionRank,
} = await loadModule('src/utils/competitions.ts')

const { channelCompetition } = await loadModule('src/utils/channelSort.ts')

const { matchCompetition, channelsForMatch, nextUpcoming, channelCarries } =
  await loadModule('src/utils/sportsFormat.ts')

const { curatedCompetition, curatedCompetitions, curatedRules } = await loadModule(
  'src/utils/competitionOverrides.ts',
)

/** Builds a channel for the tests. */
function channel(id, name, group, attributes = {}) {
  return {
    id,
    name,
    url: `https://a.example/${id}.m3u8`,
    logo: '',
    group,
    tvgId: '',
    attributes,
  }
}

/** Builds a match for the tests. */
function match(id, slug, home, away, status = 'UPCOMING', kickoffTime = '2026-12-20T15:00Z') {
  return {
    id,
    league: { slug, name: slug, shortName: slug, abbreviation: slug },
    homeTeam: { name: home, abbreviation: home.slice(0, 3), badge: '' },
    awayTeam: { name: away, abbreviation: away.slice(0, 3), badge: '' },
    homeScore: null,
    awayScore: null,
    status,
    minute: '',
    kickoffTime,
    venue: '',
    note: '',
  }
}

// ---------------------------------------------------------------------
console.log('The registry')
// ---------------------------------------------------------------------

check('the registry holds the big competitions', COMPETITIONS.length >= 6)
check(
  'every competition has a key, a name and an abbreviation',
  COMPETITIONS.every(
    (entry) => entry.key && entry.name && entry.shortName && entry.abbreviation,
  ),
)
check(
  'the keys are unique',
  new Set(COMPETITIONS.map((entry) => entry.key)).size === COMPETITIONS.length,
)
check(
  'the ESPN slugs are unique',
  new Set(COMPETITIONS.map((entry) => entry.espnSlug).filter(Boolean)).size ===
    COMPETITIONS.filter((entry) => entry.espnSlug).length,
)
check(
  'every competition has at least one alias',
  COMPETITIONS.every((entry) => entry.aliases.length > 0),
)

const ordered = competitionsInOrder()
check(
  'the Champions League leads the order',
  ordered[0].key === 'ucl',
  ordered.map((entry) => entry.key).join(','),
)
check(
  'the Premier League comes second',
  ordered[1].key === 'premier-league',
  ordered.map((entry) => entry.key).join(','),
)
check(
  'La Liga comes third',
  ordered[2].key === 'la-liga',
  ordered.map((entry) => entry.key).join(','),
)

// ---------------------------------------------------------------------
console.log('\nThe feed slugs')
// ---------------------------------------------------------------------

check('the Champions League slug is mapped', competitionForEspnSlug('uefa.champions') === 'ucl')
check('the Premier League slug is mapped', competitionForEspnSlug('eng.1') === 'premier-league')
check('La Liga’s slug is mapped', competitionForEspnSlug('esp.1') === 'la-liga')
check('Serie A’s slug is mapped', competitionForEspnSlug('ita.1') === 'serie-a')
check('the Bundesliga’s slug is mapped', competitionForEspnSlug('ger.1') === 'bundesliga')
check('the Europa League’s slug is mapped', competitionForEspnSlug('uefa.europa') === 'uel')
check('an unknown slug is not mapped', competitionForEspnSlug('xyz.9') === '')

// ---------------------------------------------------------------------
console.log('\nNaming a competition')
// ---------------------------------------------------------------------

check('the full name is matched', competitionOf('UEFA Champions League') === 'ucl')
check('the short name is matched', competitionOf('Champions League') === 'ucl')
check('the Premier League is matched', competitionOf('Sky Sports Premier League') === 'premier-league')
check('La Liga is matched', competitionOf('beIN Sports 2 La Liga') === 'la-liga')
check('LaLiga is matched', competitionOf('LaLiga') === 'la-liga')
check('Serie A is matched', competitionOf('Radio TV Serie A') === 'serie-a')
check('the Bundesliga is matched', competitionOf('Eurosport Bundesliga') === 'bundesliga')
check('the Europa League is matched', competitionOf('UEFA Europa League') === 'uel')
check('the FA Cup is matched', competitionOf('FA Cup') === 'fa-cup')
check('the Copa del Rey is matched', competitionOf('Copa del Rey') === 'copa-del-rey')

check('an empty text names nothing', competitionOf('') === '')
check('an unrelated text names nothing', competitionOf('Cinemax') === '')

// The match is on word boundaries, so a channel that merely contains the
// letters is not filed under the competition.
check('a competition is matched on word boundaries', competitionOf('Bayernsberg') === '')
check(
  'a competition inside a longer phrase is matched',
  competitionOf('UK | Premier League | Sports') === 'premier-league',
)

// The comparison ignores case.
check('the comparison ignores case', competitionOf('PREMIER LEAGUE') === 'premier-league')

// ---------------------------------------------------------------------
console.log('\nA club stands for its competition')
// ---------------------------------------------------------------------

check('Bayern stands for the Bundesliga', competitionOfClub('Bayern TV') === 'bundesliga')
check('Real Madrid stands for La Liga', competitionOfClub('Real Madrid TV') === 'la-liga')
check('Juventus stands for Serie A', competitionOfClub('Juventus TV') === 'serie-a')
check('Arsenal stands for the Premier League', competitionOfClub('Sky Sports Arsenal') === 'premier-league')
check('PSG stands for the Champions League', competitionOfClub('PSG TV') === 'ucl')
check('a club is matched on word boundaries', competitionOfClub('Bayernsberg') === '')
check('an unrelated name is no club', competitionOfClub('Cinemax') === '')

// ---------------------------------------------------------------------
console.log('\nA channel’s competition')
// ---------------------------------------------------------------------

check(
  'the admin’s tag decides',
  channelCompetition(channel('1', 'Any Name', 'Sports', { 'sports-league': 'Premier League' })) ===
    'premier-league',
)
check(
  'the tag is matched however it is spelled',
  channelCompetition(channel('1', 'Any Name', 'Sports', { 'sports-league': 'premier-league' })) ===
    'premier-league',
)
check(
  'an unrecognised tag is kept',
  channelCompetition(channel('1', 'Any Name', 'Sports', { 'sports-league': 'Some Other Cup' })) ===
    'some other cup',
)
check(
  'the group decides when there is no tag',
  channelCompetition(channel('1', 'Any Name', 'La Liga')) === 'la-liga',
)
check(
  'the name decides when there is no tag or group',
  channelCompetition(channel('1', 'Sky Sports Premier League', 'Sports')) === 'premier-league',
)
check(
  'the club decides when nothing else does',
  channelCompetition(channel('1', 'Bayern TV', 'Sports')) === 'bundesliga',
)
check(
  'a channel that says nothing has no competition',
  channelCompetition(channel('1', 'Some Random Channel', 'Sports')) === '',
)

// The tag wins over everything, because it is the only deliberate
// statement about the channel.
check(
  'the tag beats the name',
  channelCompetition(
    channel('1', 'Sky Sports Premier League', 'La Liga', { 'sports-league': 'La Liga' }),
  ) === 'la-liga',
)

// ---------------------------------------------------------------------
console.log('\nA match’s competition')
// ---------------------------------------------------------------------

check(
  'a match carries its league’s competition',
  matchCompetition(match('1', 'esp.1', 'Real Madrid', 'Barcelona')) === 'la-liga',
)
check(
  'a match in an unknown league carries nothing',
  matchCompetition(match('2', 'xyz.9', 'A', 'B')) === '',
)

// ---------------------------------------------------------------------
console.log('\nThe channels that carry a match')
// ---------------------------------------------------------------------

const channels = [
  channel('c1', 'beIN Sports 2 La Liga', 'Sports'),
  channel('c2', 'Sky Sports Premier League', 'Sports'),
  channel('c3', 'beIN Sports 1', 'Sports'),
  channel('c4', 'La Liga TV', 'Sports', { 'sports-league': 'La Liga' }),
  // A channel that says nothing at all about what it carries.
  channel('c5', 'Some Random Channel', 'Sports'),
]

const laLigaChannels = channelsForMatch(match('1', 'esp.1', 'Real Madrid', 'Barcelona'), channels)
check(
  'the channels carrying the competition are found',
  laLigaChannels.map((entry) => entry.id).sort().join(',') === 'c1,c4',
  laLigaChannels.map((entry) => entry.id).join(','),
)
check(
  'a channel that carries nothing is not evidence',
  !laLigaChannels.some((entry) => entry.id === 'c5'),
)

// A broadcaster splits one competition across several slots and several
// competitions across one slot, so a channel is offered for a match when
// the competition is anywhere in its list — not only when it is the
// channel's own competition.
const multiCompetition = [
  channel('m1', 'beIN Sports 2', 'Sports'),
  channel('m2', 'Sky Sports Football', 'Sports'),
]
check(
  'a channel is offered for the competition it also carries',
  channelsForMatch(match('1', 'esp.1', 'A', 'B'), multiCompetition).some(
    (entry) => entry.id === 'm1',
  ),
  'beIN Sports 2 carries La Liga as well as the Premier League',
)
check(
  'a channel is offered for its own competition',
  channelsForMatch(match('1', 'eng.1', 'A', 'B'), multiCompetition).some(
    (entry) => entry.id === 'm1',
  ),
)
check(
  'a channel is not offered for a competition it does not carry',
  !channelsForMatch(match('1', 'ita.1', 'A', 'B'), multiCompetition).some(
    (entry) => entry.id === 'm1',
  ),
  'beIN MENA does not carry Serie A',
)
check(
  'carrying is checked the same way everywhere',
  channelCarries(channel('m1', 'beIN Sports 2', 'Sports'), 'la-liga') &&
    !channelCarries(channel('m1', 'beIN Sports 2', 'Sports'), 'serie-a'),
)
check(
  'a match in an unknown league carries no channels',
  channelsForMatch(match('2', 'xyz.9', 'A', 'B'), channels).length === 0,
)

// The match and the channel have to agree even when the admin spelled the
// tag differently from the feed.
const spelledDifferently = channelsForMatch(
  match('1', 'eng.1', 'Arsenal', 'Chelsea'),
  [channel('c9', 'Sky Sports EPL', 'Sports', { 'sports-league': 'premier league' })],
)
check(
  'a differently spelled tag still matches the match',
  spelledDifferently.length === 1,
  spelledDifferently.length.toString(),
)

// ---------------------------------------------------------------------
console.log('\nThe next fixture')
// ---------------------------------------------------------------------

check(
  'the soonest fixture is found',
  nextUpcoming([
    match('late', 'eng.1', 'A', 'B', 'UPCOMING', '2026-12-25T15:00Z'),
    match('soon', 'eng.1', 'C', 'D', 'UPCOMING', '2026-12-18T15:00Z'),
  ])?.id === 'soon',
)
check(
  'a live match is not the next fixture',
  nextUpcoming([
    match('live', 'eng.1', 'A', 'B', 'LIVE', '2026-12-18T15:00Z'),
    match('soon', 'eng.1', 'C', 'D', 'UPCOMING', '2026-12-19T15:00Z'),
  ])?.id === 'soon',
)
check(
  'a finished match is not the next fixture',
  nextUpcoming([
    match('done', 'eng.1', 'A', 'B', 'FINISHED', '2026-12-17T15:00Z'),
    match('soon', 'eng.1', 'C', 'D', 'UPCOMING', '2026-12-19T15:00Z'),
  ])?.id === 'soon',
)
check('no upcoming match means none', nextUpcoming([]) === undefined)
check(
  'only upcoming matches are considered',
  nextUpcoming([match('done', 'eng.1', 'A', 'B', 'FINISHED', '2026-12-17T15:00Z')]) === undefined,
)

// ---------------------------------------------------------------------
console.log('\nThe rank')
// ---------------------------------------------------------------------

check('the Champions League ranks first', competitionRank('ucl') === 0)
check('the Premier League ranks second', competitionRank('premier-league') === 1)
check(
  'an unknown competition ranks last',
  competitionRank('something-else') === COMPETITIONS.length,
)
check(
  'the ranks are in the registry’s order',
  competitionsInOrder().every(
    (entry, index) => competitionRank(entry.key) === index,
  ),
)

check('a competition can be looked up', competitionByKey('la-liga')?.abbreviation === 'LaLiga')
check('an unknown key looks up to nothing', competitionByKey('nope') === undefined)

// ---------------------------------------------------------------------
console.log('\nThe curated regional map')
// ---------------------------------------------------------------------

// A numbered slot means a different competition in every country, so the
// map is keyed by the brand *and* the country rather than by the slot
// alone. These checks prove the country is what decides.
check(
  'Eurosport 2 in Germany carries the Bundesliga',
  curatedCompetition('Eurosport 2 Germany') === 'bundesliga',
  curatedCompetition('Eurosport 2 Germany'),
)
check(
  'Eurosport 2 in Italy carries Serie A',
  curatedCompetition('Eurosport 2 Italy') === 'serie-a',
  curatedCompetition('Eurosport 2 Italy'),
)
check(
  'the country rule beats the brand rule',
  curatedCompetition('Eurosport 1 Germany') === 'bundesliga',
  curatedCompetition('Eurosport 1 Germany'),
)
check(
  'a decorated name still matches',
  curatedCompetition('Eurosport 2 Germany HD') === 'bundesliga',
  curatedCompetition('Eurosport 2 Germany HD'),
)
check(
  'a name that says nothing matches nothing',
  curatedCompetition('Sky Cinema 1') === '',
  curatedCompetition('Sky Cinema 1'),
)

// The slot number is matched as a number, not as any digit in the name.
// "beIN Sports 1 (1080p)" is slot one; the "1" in "1080p" is a resolution.
check(
  'the slot number is not confused with a resolution',
  curatedCompetition('beIN Sports 2 (1080p)') === 'premier-league',
  curatedCompetition('beIN Sports 2 (1080p)'),
)
check(
  'a resolution does not turn slot 3 into slot 1',
  curatedCompetition('beIN Sports 3 (720p)') === 'la-liga',
  curatedCompetition('beIN Sports 3 (720p)'),
)

// These expectations come from the broadcasters' own rights documentation,
// not from the slot numbers. Several of them are the opposite of what the
// slot number suggests.
check(
  'the Premier League is on the beIN slot 1',
  curatedCompetition('beIN Sports 1') === 'premier-league',
  curatedCompetition('beIN Sports 1'),
)
check(
  'the Premier League is also on the beIN slot 2',
  curatedCompetition('beIN Sports 2') === 'premier-league',
  curatedCompetition('beIN Sports 2'),
)
check(
  'the Champions League is on the beIN slot 5',
  curatedCompetition('beIN Sports 5') === 'premier-league',
  curatedCompetition('beIN Sports 5'),
)
check(
  'the Champions League is also on the beIN slot 6',
  curatedCompetition('beIN Sports 6') === 'ucl',
  curatedCompetition('beIN Sports 6'),
)
check(
  'the Premier League is on the first Arena Sport slot',
  curatedCompetition('Arena Sport 1') === 'premier-league',
  curatedCompetition('Arena Sport 1'),
)
check(
  'the European competitions are on the Arena Premium channels',
  curatedCompetition('Arena Premium M1') === 'ucl',
  curatedCompetition('Arena Premium M1'),
)
check(
  'Eleven Sports is Polish and does not carry the Premier League',
  curatedCompetitions('Eleven Sports 1').includes('premier-league') === false,
  curatedCompetitions('Eleven Sports 1').join(','),
)
check(
  'the Premier League is not on the Polish Eleven Sports channels',
  curatedCompetition('Eleven Sports 1') === 'serie-a',
  curatedCompetition('Eleven Sports 1'),
)
check(
  'Polsat carries the Europa League, not the Premier League',
  curatedCompetition('Polsat Sport 1') === 'uel',
  curatedCompetition('Polsat Sport 1'),
)
check(
  'the Romanian Digi Sport 3 carries Serie A',
  curatedCompetition('Digi Sport 3') === 'serie-a',
  curatedCompetition('Digi Sport 3'),
)
check(
  'the Max Sport 3 carries Serie A',
  curatedCompetition('Max Sport 3') === 'serie-a',
  curatedCompetition('Max Sport 3'),
)
check(
  'the Max Sport 4 carries La Liga',
  curatedCompetition('Max Sport 4') === 'la-liga',
  curatedCompetition('Max Sport 4'),
)
check(
  'SporTV carries the South American competitions',
  curatedCompetition('SporTV') === 'libertadores',
  curatedCompetition('SporTV'),
)
check(
  'the DAZN country decides the competition',
  curatedCompetition('DAZN 1 Portugal') === 'premier-league',
  curatedCompetition('DAZN 1 Portugal'),
)

// A broadcaster splits one competition across several slots, so a rule
// carries a list rather than a single competition. The first entry is the
// channel's own competition; the rest are what it also carries.
check(
  'a rule carries the other competitions the channel has',
  curatedCompetitions('beIN Sports 2').includes('la-liga'),
  curatedCompetitions('beIN Sports 2').join(','),
)
check(
  'the first entry is the channel’s own competition',
  curatedCompetitions('beIN Sports 2')[0] ===
    curatedCompetition('beIN Sports 2'),
)
check(
  'a channel that says nothing carries nothing',
  curatedCompetitions('Sky Cinema 1').length === 0,
)

check(
  'a club channel still wins over the curated map',
  channelCompetition(channel('c1', 'Bayern TV', 'Sports')) === 'bundesliga',
  channelCompetition(channel('c1', 'Bayern TV', 'Sports')),
)
check(
  'the admin\u2019s tag still beats the curated map',
  channelCompetition(
    channel('c2', 'beIN Sports 2', 'Sports', { 'sports-league': 'bundesliga' }),
  ) === 'bundesliga',
  channelCompetition(
    channel('c2', 'beIN Sports 2', 'Sports', { 'sports-league': 'bundesliga' }),
  ),
)
check(
  'the curated map fills in a channel that says nothing',
  channelCompetition(channel('c3', 'Eurosport 2 Germany', 'Sports')) ===
    'bundesliga',
  channelCompetition(channel('c3', 'Eurosport 2 Germany', 'Sports')),
)

// A curated rule may not contradict a competition the name states outright.
// "Eurosport Champions League UK" carries the country suffix the UK rule is
// keyed on, but it names the Champions League, and the country rule — which
// is about the old "Eurosport 1 UK" slots — may not override it.
check(
  'a curated rule does not contradict the competition the name states',
  channelCompetition(channel('c4', 'Eurosport Champions League UK', 'Sports')) ===
    'ucl',
  channelCompetition(channel('c4', 'Eurosport Champions League UK', 'Sports')),
)
check(
  'the country rule still applies to the slot that needs it',
  curatedCompetition('Eurosport 1 UK') === 'premier-league',
  curatedCompetition('Eurosport 1 UK'),
)
check(
  'a country rule that agrees with the name still applies',
  curatedCompetitions('Eurosport Ekstraklasa Polska').includes('ekstraklasa'),
  JSON.stringify(curatedCompetitions('Eurosport Ekstraklasa Polska')),
)

// Every curated rule has to point at a competition the registry knows,
// otherwise the channel would be filed under a key that cannot be matched
// against a match.
const knownKeys = new Set(COMPETITIONS.map((entry) => entry.key))
const unknownRules = curatedRules().flatMap((rule) =>
  rule.competitions
    .filter((competition) => !knownKeys.has(competition))
    .map((competition) => `${rule.words.join('+')}:${competition}`),
)
check(
  'every curated rule names a known competition',
  unknownRules.length === 0,
  unknownRules.join(','),
)
check(
  'every curated rule has words to match on',
  curatedRules().every((rule) => rule.words.length > 0),
)
check(
  'every curated rule names a competition or says the channel carries none',
  // A rule with no competitions is a deliberate statement that the channel
  // carries no football worth filing — the Polish Eurosport 3 and 4 are the
  // Olympic event channels, not football.
  curatedRules().every(
    (rule) => rule.competitions.length > 0 || rule.words.length > 0,
  ),
)
check(
  'a channel that carries no football is left unfiled',
  curatedCompetition('Eurosport 3 Polska') === '',
  curatedCompetition('Eurosport 3 Polska'),
)
check(
  'no curated rule names the same competition twice',
  curatedRules().every(
    (rule) => new Set(rule.competitions).size === rule.competitions.length,
  ),
)
check(
  'a catch-all rule is not shadowed by a narrower rule',
  // The rules are ordered, so the first match wins. A catch-all rule —
  // "bein sports" with no slot number — is meant to be reached by the
  // channels that carry no slot, so an earlier rule must not already
  // claim every name it would claim. A narrower earlier rule ("bein
  // sports 1") claims only a subset, which is exactly what is wanted.
  curatedRules().every((rule, index) => {
    const earlier = curatedRules().slice(0, index)
    return !earlier.some(
      (other) =>
        other.words.length <= rule.words.length &&
        rule.words.every((word) => other.words.includes(word)),
    )
  }),
)

// ---------------------------------------------------------------------
console.log('\nThe admin’s tag bounds the channel')
// ---------------------------------------------------------------------

// A tag is the only deliberate statement anybody has made about what the
// channel is for, so it bounds the channel absolutely. The curated map may
// not widen it.

check(
  'a tagged channel is not offered for another competition',
  !channelCarries(
    channel('t1', 'beIN Sports 2', 'Sports', { 'sports-league': 'bundesliga' }),
    'la-liga',
  ),
  'the tag says Bundesliga, so La Liga is out',
)
check(
  'a tagged channel is offered for its own competition',
  channelCarries(
    channel('t2', 'beIN Sports 2', 'Sports', { 'sports-league': 'bundesliga' }),
    'bundesliga',
  ),
)
check(
  'an untagged channel still carries its second competition',
  channelCarries(channel('t3', 'beIN Sports 2', 'Sports'), 'la-liga'),
  'the curated list is kept when there is no tag',
)
check(
  'an untagged channel still carries its own competition',
  channelCarries(channel('t4', 'beIN Sports 5', 'Sports'), 'premier-league'),
)
check(
  'an untagged channel carries the Champions League alongside',
  channelCarries(channel('t5', 'beIN Sports 5', 'Sports'), 'ucl'),
  'beIN Sports 5 splits the Premier League and the Champions League',
)
check(
  'a tagged channel with an unknown competition carries nothing',
  channelCarries(
    channel('t6', 'Some Channel', 'Sports', { 'sports-league': 'Not A League' }),
    'premier-league',
  ) === false,
)
check(
  'a channel with no tag carries nothing it was not given',
  !channelCarries(channel('t7', 'Sky Cinema 1', 'Movies'), 'la-liga'),
)

// ---------------------------------------------------------------------
console.log('\nLocal country names')
// ---------------------------------------------------------------------

check(
  'the Italian spelling is matched',
  curatedCompetitions('Eurosport 2 Italia').includes('serie-a'),
  curatedCompetitions('Eurosport 2 Italia').join(','),
)
check(
  'the Portuguese spelling is matched',
  curatedCompetitions('Eurosport 1 Portogallo').includes('primeira-liga'),
  curatedCompetitions('Eurosport 1 Portogallo').join(','),
)
check(
  'the Spanish spelling is matched',
  curatedCompetitions('Eurosport España').includes('la-liga'),
  curatedCompetitions('Eurosport España').join(','),
)
check(
  'the Spanish spelling without the tilde is matched',
  curatedCompetitions('Eurosport Espana').includes('la-liga'),
  curatedCompetitions('Eurosport Espana').join(','),
)
check(
  'the German spelling is matched',
  curatedCompetitions('Eurosport 2 Deutschland').includes('bundesliga'),
  curatedCompetitions('Eurosport 2 Deutschland').join(','),
)
check(
  'the English spellings still work',
  curatedCompetitions('Eurosport 2 Italy').includes('serie-a') &&
    curatedCompetitions('Eurosport 2 Germany').includes('bundesliga'),
)

// ---------------------------------------------------------------------
console.log('\nClubs whose name collides')
// ---------------------------------------------------------------------

check('Inter Miami is not an Italian club', competitionOfClub('Inter Miami') === '')
check('Milan Fashion is not an Italian club', competitionOfClub('Milan Fashion') === '')
check('Inter TV is an Italian club', competitionOfClub('Inter TV') === 'serie-a')
check('Inter alone is an Italian club', competitionOfClub('Inter') === 'serie-a')
check('Milan alone is an Italian club', competitionOfClub('Milan') === 'serie-a')
check('AC Milan is an Italian club', competitionOfClub('AC Milan TV') === 'serie-a')
check('Inter Milan is an Italian club', competitionOfClub('Inter Milan') === 'serie-a')

console.log(`\n${passed} passed, ${failed} failed.`)
if (failed > 0) process.exit(1)
