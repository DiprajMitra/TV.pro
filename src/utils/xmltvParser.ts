/**
 * XMLTV guide parsing.
 *
 * XMLTV is a flat XML format: a `<tv>` element holding `<channel>` elements and
 * `<programme>` elements, each with simple attributes and simple text children.
 * This module reads exactly that — it does not build a tree.
 *
 * The module is deliberately free of DOM, React and browser globals, so it can
 * be bundled and exercised in plain Node (`npm run verify:xmltv`), the same
 * way `liveLatency.ts` is.
 *
 * A malformed guide must never break the player, so the scanner degrades to
 * "fewer programmes and a warning" rather than throwing.
 */

import type { EpgChannel, EpgNowNext, EpgProgramme, ParsedEpg } from '../types'

/** The five entities XML defines. */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

/**
 * The XMLTV timestamp format.
 *
 * `YYYYMMDDHHMMSS +ZZZZ` — the hours, minutes, seconds and the offset are all
 * optional, so the pattern makes each of them a separate group.
 */
const TIMESTAMP_PATTERN =
  /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?\s*([+-]\d{4})?$/

/** The attribute pattern: `name="value"`, `name='value'` or `name=value`. */
const ATTRIBUTE_PATTERN = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'`=<>]+))/g

/** The child elements of `<programme>` that carry text we keep. */
const PROGRAMME_TEXT_ELEMENTS = new Set(['title', 'sub-title', 'desc', 'category'])

/**
 * Decodes XML entities in text content and attribute values.
 *
 * Handles the five predefined entities plus numeric character references.
 * Unknown entities are left as written rather than dropped, so a guide that
 * uses a vendor-specific entity still shows something.
 */
export function decodeXmlEntities(value: string): string {
  if (!value || value.indexOf('&') === -1) return value

  return value.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (match, entity: string) => {
      if (entity.startsWith('#x')) {
        const code = Number.parseInt(entity.slice(2), 16)
        return Number.isFinite(code) ? String.fromCodePoint(code) : match
      }
      if (entity.startsWith('#')) {
        const code = Number.parseInt(entity.slice(1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : match
      }
      return NAMED_ENTITIES[entity.toLowerCase()] ?? match
    },
  )
}

/**
 * Parses an XMLTV timestamp into epoch milliseconds.
 *
 * The format is `YYYYMMDDHHMMSS +ZZZZ` (e.g. `20261213120000 +0000`). The
 * timezone offset is optional and defaults to UTC.
 *
 * The ranges are checked by hand because `Date.UTC` rolls a month of 13 over
 * into the next year instead of rejecting it.
 *
 * @returns The instant in epoch ms, or null when the value is not a timestamp
 *          we can understand.
 */
export function parseXmltvTime(value: string): number | null {
  if (!value) return null

  const match = TIMESTAMP_PATTERN.exec(value.trim())
  if (!match) return null

  const [, year, month, day, hour = '0', minute = '0', second = '0', offset] = match

  const monthNumber = Number(month)
  const dayNumber = Number(day)
  const hourNumber = Number(hour)
  const minuteNumber = Number(minute)
  const secondNumber = Number(second)

  if (monthNumber < 1 || monthNumber > 12) return null
  if (dayNumber < 1 || dayNumber > 31) return null
  if (hourNumber > 23 || minuteNumber > 59 || secondNumber > 59) return null

  const utc = Date.UTC(
    Number(year),
    monthNumber - 1,
    dayNumber,
    hourNumber,
    minuteNumber,
    secondNumber,
  )

  if (!Number.isFinite(utc)) return null
  if (!offset) return utc

  // The offset is the timestamp's own local offset, so `12:00 +0200` is
  // `10:00 UTC`.
  const sign = offset.startsWith('-') ? -1 : 1
  const offsetMinutes = Number(offset.slice(1, 3)) * 60 + Number(offset.slice(3, 5))
  return utc - sign * offsetMinutes * 60_000
}

/**
 * Normalises an identifier for matching.
 *
 * XMLTV ids are case-sensitive and often padded, while the `tvg-id` in a
 * playlist is neither — so both sides are trimmed, their internal whitespace
 * collapsed and their case folded before they are compared.
 *
 * Whitespace runs collapse to a single space rather than vanishing, so
 * `"BBC 1"` and `"BBC1"` stay different: matching them would show the wrong
 * programme rather than no programme.
 */
export function normalizeEpgId(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** The parts of an XMLTV timestamp, split into wall-clock time and offset. */
interface TimestampParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  /** The offset in minutes east of UTC. */
  offsetMinutes: number
}

/**
 * Splits an XMLTV timestamp into its wall-clock time and its offset.
 *
 * Returns null when the value is not a timestamp we can understand.
 */
function readTimestampParts(value: string): TimestampParts | null {
  if (!value) return null

  const match = TIMESTAMP_PATTERN.exec(value.trim())
  if (!match) return null

  const [, year, month, day, hour = '0', minute = '0', second = '0', offset] = match

  const monthNumber = Number(month)
  const dayNumber = Number(day)
  const hourNumber = Number(hour)
  const minuteNumber = Number(minute)
  const secondNumber = Number(second)

  if (monthNumber < 1 || monthNumber > 12) return null
  if (dayNumber < 1 || dayNumber > 31) return null
  if (hourNumber > 23 || minuteNumber > 59 || secondNumber > 59) return null

  let offsetMinutes = 0
  if (offset) {
    const sign = offset.startsWith('-') ? -1 : 1
    offsetMinutes = sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(3, 5)))
  }

  return {
    year: Number(year),
    month: monthNumber,
    day: dayNumber,
    hour: hourNumber,
    minute: minuteNumber,
    offsetMinutes,
  }
}

/** Pads a number to two digits. */
function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

/** The month names, for the long form of a timestamp. */
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

/**
 * Formats an XMLTV timestamp as a wall-clock time in the guide's own offset.
 *
 * The guide's offset is used rather than the viewer's local time: a guide is
 * published for a particular region, and converting it to the viewer's zone
 * would show a programme an hour early or late.
 */
export function formatEpgTimestamp(raw: string): string {
  const parts = readTimestampParts(raw)
  if (!parts) return ''
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`
}

/** Formats an XMLTV timestamp as a full, readable date and time. */
export function formatEpgTimestampLong(raw: string): string {
  const parts = readTimestampParts(raw)
  if (!parts) return ''

  const month = MONTH_NAMES[parts.month - 1] ?? String(parts.month)
  return `${parts.day} ${month} ${parts.year}, ${pad2(parts.hour)}:${pad2(parts.minute)}`
}

/**
 * Indexes programmes by the normalised names their channel is known by.
 *
 * A guide channel is known by its `id` and by its `display-name`, and
 * playlists match on either — so both keys are indexed. The programmes of a
 * channel are sorted by start time, so the now/next lookup is a scan that
 * stops as soon as it passes the current instant.
 *
 * @param programmes The programmes to index.
 * @param channels   The guide's channels, used for the display-name keys.
 */
export function indexProgrammes(
  programmes: EpgProgramme[],
  channels?: Map<string, EpgChannel>,
): Map<string, EpgProgramme[]> {
  const index = new Map<string, EpgProgramme[]>()

  /** Adds a programme to the bucket for a key. */
  const add = (key: string, programme: EpgProgramme) => {
    if (!key) return
    const bucket = index.get(key)
    if (bucket) bucket.push(programme)
    else index.set(key, [programme])
  }

  for (const programme of programmes) {
    const channelId = normalizeEpgId(programme.channelId)
    add(channelId, programme)

    // The same programme, filed under the channel's display name as well.
    const channel = channels?.get(programme.channelId)
    if (channel) {
      const nameKey = normalizeEpgId(channel.name)
      if (nameKey && nameKey !== channelId) add(nameKey, programme)
    }
  }

  for (const bucket of index.values()) {
    bucket.sort((a, b) => a.start - b.start)
  }

  return index
}

/**
 * Chooses the programme that is on now, and the one that follows it.
 *
 * "Now" is the programme whose `[start, stop)` window contains the given
 * instant — the stop is exclusive. "Next" is the earliest programme that
 * starts at or after the current programme's stop.
 *
 * When no programme is airing — a gap between programmes — the upcoming
 * programme is reported with `isGap` set, so the panel can label it "Coming
 * up" rather than claiming something is playing.
 */
export function selectNowNext(programmes: EpgProgramme[], now: number): EpgNowNext {
  const empty: EpgNowNext = { now: null, next: null, isGap: false }
  if (programmes.length === 0) return empty

  const sorted = [...programmes].sort((a, b) => a.start - b.start)

  let current: EpgProgramme | null = null
  for (const programme of sorted) {
    if (programme.start <= now && now < programme.stop) {
      current = programme
      break
    }
  }

  if (current) {
    return { now: current, next: findNext(sorted, current.stop), isGap: false }
  }

  // A gap: nothing covers this instant. The most useful thing to show is what
  // is about to start.
  const upcoming = sorted.find((programme) => programme.start > now)
  if (upcoming) {
    return { now: upcoming, next: findNext(sorted, upcoming.stop), isGap: true }
  }

  // The guide has nothing left today.
  return empty
}

/**
 * Finds the first programme that starts at or after the given instant.
 */
function findNext(sorted: EpgProgramme[], from: number): EpgProgramme | null {
  for (const programme of sorted) {
    if (programme.start >= from) return programme
  }
  return null
}

/** Reads the attributes of a tag into a plain object. */
function readAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {}

  ATTRIBUTE_PATTERN.lastIndex = 0
  let match = ATTRIBUTE_PATTERN.exec(source)
  while (match !== null) {
    const name = match[1].toLowerCase()
    const value = match[3] ?? match[4] ?? match[5] ?? ''
    attributes[name] = decodeXmlEntities(value)
    match = ATTRIBUTE_PATTERN.exec(source)
  }

  return attributes
}

/** The element being built when the scanner is inside one. */
interface OpenElement {
  name: string
  attributes: Record<string, string>
}

/**
 * Parses an XMLTV guide into programmes and channels.
 *
 * @param raw The XMLTV document.
 */
export function parseXmltv(raw: string): ParsedEpg {
  const programmes: EpgProgramme[] = []
  const channels = new Map<string, EpgChannel>()
  const warnings: string[] = []
  let totalEntries = 0

  if (!raw) {
    return { programmes, channels, totalEntries, warnings }
  }

  /** The stack of elements we are currently inside. */
  const stack: OpenElement[] = []

  /** The text collected for the innermost element. */
  let text = ''

  /** Whether the innermost text came from a CDATA section. */
  let textIsCdata = false

  /** The programme being built, when we are inside one. */
  let currentProgramme: EpgProgramme | null = null

  /** The channel being built, when we are inside one. */
  let currentChannel: EpgChannel | null = null

  /** The name of the element the collected text belongs to. */
  let textTarget: string | null = null

  /**
   * Finishes a programme, recording it when it is usable.
   */
  const finishProgramme = () => {
    const programme = currentProgramme
    currentProgramme = null
    if (!programme) return

    if (!programme.channelId) {
      warnings.push('Skipped a programme with no channel attribute.')
      return
    }
    if (programme.start === 0 && programme.stop === 0) {
      warnings.push(`Skipped a programme with an unreadable time: ${programme.startRaw}`)
      return
    }
    if (programme.stop <= programme.start) {
      warnings.push(`Skipped a programme that ends before it starts: ${programme.startRaw}`)
      return
    }

    programmes.push(programme)
  }

  /**
   * Applies the collected text to the element it belongs to.
   */
  const applyText = () => {
    if (!textTarget || text === '') return

    const value = textIsCdata ? text : decodeXmlEntities(text).trim()
    if (value === '') return

    if (currentProgramme) {
      if (textTarget === 'title') currentProgramme.title = value
      else if (textTarget === 'sub-title') currentProgramme.subtitle = value
      else if (textTarget === 'desc') currentProgramme.description = value
      else if (textTarget === 'category') currentProgramme.category = value
    } else if (currentChannel && textTarget === 'display-name') {
      currentChannel.name = value
    }
  }

  let index = 0

  while (index < raw.length) {
    const open = raw.indexOf('<', index)
    if (open === -1) {
      text += raw.slice(index)
      break
    }

    if (open > index) {
      text += raw.slice(index, open)
    }

    // --- Comments -------------------------------------------------------
    if (raw.startsWith('<!--', open)) {
      const end = raw.indexOf('-->', open + 4)
      index = end === -1 ? raw.length : end + 3
      continue
    }

    // --- CDATA ----------------------------------------------------------
    if (raw.startsWith('<![CDATA[', open)) {
      const end = raw.indexOf(']]>', open + 9)
      const content = end === -1 ? raw.slice(open + 9) : raw.slice(open + 9, end)
      text += content
      textIsCdata = true
      index = end === -1 ? raw.length : end + 3
      continue
    }

    // --- DOCTYPE --------------------------------------------------------
    if (raw.startsWith('<!', open)) {
      const end = raw.indexOf('>', open)
      index = end === -1 ? raw.length : end + 1
      continue
    }

    // --- Processing instructions ----------------------------------------
    if (raw.startsWith('<?', open)) {
      const end = raw.indexOf('?>', open)
      index = end === -1 ? raw.length : end + 2
      continue
    }

    // --- Closing tag ----------------------------------------------------
    if (raw.startsWith('</', open)) {
      const end = raw.indexOf('>', open)
      const name = raw.slice(open + 2, end === -1 ? raw.length : end).trim().toLowerCase()
      index = end === -1 ? raw.length : end + 1

      // The text belongs to the element being closed.
      applyText()
      text = ''
      textIsCdata = false
      textTarget = null

      if (name === 'programme') {
        finishProgramme()
      } else if (name === 'channel') {
        if (currentChannel && currentChannel.id) {
          channels.set(currentChannel.id, currentChannel)
        }
        currentChannel = null
      }

      // Pop the stack up to and including the matching element.
      let position = -1
      for (let index = stack.length - 1; index >= 0; index -= 1) {
        if (stack[index].name === name) {
          position = index
          break
        }
      }
      if (position !== -1) stack.length = position
      continue
    }

    // --- Opening tag ----------------------------------------------------
    const end = raw.indexOf('>', open)
    if (end === -1) {
      text += raw.slice(open)
      break
    }

    let source = raw.slice(open + 1, end)
    const selfClosing = source.endsWith('/')
    if (selfClosing) source = source.slice(0, -1)

    index = end + 1

    const nameMatch = /^([\w:.-]+)/.exec(source)
    if (!nameMatch) continue

    const name = nameMatch[1].toLowerCase()
    const attributes = readAttributes(source.slice(nameMatch[1].length))

    if (name === 'programme') {
      totalEntries += 1

      const startRaw = attributes.start ?? ''
      const stopRaw = attributes.stop ?? ''

      currentProgramme = {
        channelId: attributes.channel ?? '',
        title: '',
        subtitle: '',
        description: '',
        category: '',
        start: parseXmltvTime(startRaw) ?? 0,
        stop: parseXmltvTime(stopRaw) ?? 0,
        startRaw,
        stopRaw,
      }

      if (selfClosing) {
        finishProgramme()
        continue
      }
    } else if (name === 'channel') {
      currentChannel = { id: attributes.id ?? '', name: '' }

      if (selfClosing) {
        if (currentChannel.id) channels.set(currentChannel.id, currentChannel)
        currentChannel = null
        continue
      }
    }

    stack.push({ name, attributes })

    // Text that follows this tag belongs to it, until the next tag.
    text = ''
    textIsCdata = false
    textTarget = PROGRAMME_TEXT_ELEMENTS.has(name)
      ? name
      : name === 'display-name'
        ? name
        : null
  }

  // An unclosed tag at the end of the document simply ends the scan.
  return { programmes, channels, totalEntries, warnings }
}
