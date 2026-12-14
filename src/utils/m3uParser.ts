import type { Channel, ParsedPlaylist, StreamSource } from '../types'

/**
 * Parser for extended M3U / M3U8 playlists.
 *
 * Supports the `#EXTM3U` header, `#EXTINF` entries with the usual `tvg-*`
 * attributes, `#EXTGRP` group overrides, `#EXTVLCOPT`/`#KODIPROP` option
 * lines and plain URL lines. Unrecognised `#`-prefixed directives are ignored.
 */

/** Attribute that appears before the comma in an `#EXTINF` line. */
const ATTR_PATTERN = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"|([a-zA-Z0-9_-]+)\s*=\s*'([^']*)'|([a-zA-Z0-9_-]+)\s*=\s*([^\s,]+)/g

/** Strips a UTF-8 BOM and normalises line endings. */
function normaliseInput(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

/**
 * Extracts `key="value"` pairs from the attribute section of an `#EXTINF` line.
 * Keys are lower-cased so lookups stay predictable.
 */
export function parseAttributes(attrString: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  if (!attrString) return attributes

  ATTR_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = ATTR_PATTERN.exec(attrString)) !== null) {
    const key = (match[1] ?? match[3] ?? match[5] ?? '').toLowerCase()
    const value = match[2] ?? match[4] ?? match[6] ?? ''
    if (key) attributes[key] = value.trim()
  }

  return attributes
}

/**
 * Finds the index of the first comma that is not inside a quoted value.
 *
 * Attribute values may legitimately contain commas (e.g. a `tvg-logo` data
 * URI), so a naive `indexOf(',')` would truncate the attribute section and
 * corrupt the channel name.
 */
function findUnquotedComma(value: string): number {
  let quote: '"' | "'" | null = null

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]

    if (quote) {
      if (char === quote) quote = null
      continue
    }

    if (char === '"' || char === "'") {
      quote = char
      continue
    }

    if (char === ',') return index
  }

  return -1
}

/**
 * Splits an `#EXTINF` line into its attribute section and its display name.
 *
 * `#EXTINF:-1 tvg-id="a" tvg-logo="l.png",Channel Name` yields
 * `{ attributes: { 'tvg-id': 'a', 'tvg-logo': 'l.png' }, name: 'Channel Name' }`.
 */
export function parseExtInf(line: string): { duration: number; attributes: Record<string, string>; name: string } {
  // Everything after the `#EXTINF:` marker.
  const body = line.slice(line.indexOf(':') + 1)

  // The duration is the first token; it is usually "-1" for live streams.
  const durationMatch = body.match(/^\s*(-?\d+(?:\.\d+)?)/)
  const duration = durationMatch ? Number.parseFloat(durationMatch[1]) : -1

  const remainder = body.slice(durationMatch ? durationMatch[0].length : 0)

  // The display name is whatever follows the first comma outside of quotes.
  const commaIndex = findUnquotedComma(remainder)
  const attrString = commaIndex === -1 ? remainder : remainder.slice(0, commaIndex)
  const name = commaIndex === -1 ? '' : remainder.slice(commaIndex + 1).trim()

  return { duration, attributes: parseAttributes(attrString), name }
}

/**
 * A short, stable digest of a string.
 *
 * Used to derive an id for channels whose name contains no Latin characters —
 * a Chinese or Bangla name slugs to the empty string, and the raw stream URL
 * would make an unreadable and unstable id.
 *
 * FNV-1a: small, dependency-free and deterministic across runs.
 */
function shortHash(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36).padStart(7, '0')
}

/**
 * Builds a deterministic identifier for a channel.
 * Prefers `tvg-id`, falls back to a slug of the channel name.
 */
function buildId(name: string, url: string, tvgId: string, taken: Set<string>): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  const base = tvgId || slug || `ch-${shortHash(name || url)}` || url

  let id = base
  let suffix = 2
  while (taken.has(id)) {
    id = `${base}-${suffix++}`
  }
  taken.add(id)
  return id
}

/**
 * Whether a blob of text looks like an M3U playlist.
 *
 * Deliberately checks for the two markers that actually carry channel data —
 * `#EXTM3U` (the header) and `#EXTINF` (an entry) — rather than the loose
 * `#EXT` prefix, which also matches `#EXTVLCOPT` and friends.
 *
 * A playlist need not start with `#EXTM3U`: plenty of providers omit the
 * header and emit `#EXTINF` lines alone, so either marker is enough. The
 * leading-whitespace allowance covers a file that begins with blank lines or
 * a byte-order mark.
 *
 * The check is on the *content*, never on the URL's extension: playlists are
 * routinely served as `.txt` (GitHub Gist raw links) or from an
 * extensionless path.
 */
export function looksLikePlaylist(text: string): boolean {
  if (!text) return false
  return /^\s*#EXTM3U/im.test(text) || /^\s*#EXTINF:/im.test(text)
}

/**
 * Parses a raw M3U/M3U8 playlist into a strongly typed channel list.
 *
 * @param raw    The full playlist text.
 * @param source Optional base URL used to resolve relative stream/logo paths.
 */
export function parseM3U(raw: string, source?: string): ParsedPlaylist {
  const channels: Channel[] = []
  const warnings: string[] = []
  const takenIds = new Set<string>()

  const text = normaliseInput(raw ?? '')
  const lines = text.split('\n')

  let pending: { attributes: Record<string, string>; name: string; group: string } | null = null
  let pendingGroup = ''
  let totalEntries = 0

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    if (line.startsWith('#')) {
      if (line.startsWith('#EXTINF:')) {
        totalEntries += 1
        const parsed = parseExtInf(line)
        // `#EXTGRP` may appear before or after the `#EXTINF` line it applies to,
        // so the group is carried on the pending entry rather than reset here.
        pending = { attributes: parsed.attributes, name: parsed.name, group: pendingGroup }
        pendingGroup = ''
      } else if (line.startsWith('#EXTGRP:')) {
        // `#EXTGRP:Group Name` overrides the group of the next entry.
        pendingGroup = line.slice('#EXTGRP:'.length).trim()
        if (pending) pending.group = pendingGroup
      }
      // #EXTM3U, #EXTVLCOPT, #KODIPROP and friends carry no channel data we need.
      continue
    }

    // A bare line is a stream URL.
    const url = resolveUrl(line, source)

    if (!pending) {
      warnings.push(`Skipped URL with no #EXTINF entry: ${truncate(line)}`)
      continue
    }

    const attributes = { ...pending.attributes }
    const group = pending.group || attributes['group-title'] || attributes['group'] || ''
    const name = pending.name || attributes['tvg-name'] || 'Unnamed channel'
    const tvgId = attributes['tvg-id'] || ''

    // `tvg-id` and `tvg-logo` have dedicated fields, and `group-title` and
    // `group` become the channel's group — so only those are dropped here.
    // `tvg-name` is kept: the EPG guide uses it to match a channel that has no
    // `tvg-id`.
    const { 'tvg-id': _a, 'tvg-logo': _b, 'group-title': _d, group: _e, ...rest } = attributes

    channels.push({
      id: buildId(name, url, tvgId, takenIds),
      name,
      url,
      logo: resolveUrl(attributes['tvg-logo'] || '', source),
      group,
      tvgId,
      attributes: rest,
    })

    pending = null
    pendingGroup = ''
  }

  if (pending) {
    warnings.push('Playlist ended with an #EXTINF entry that had no stream URL.')
  }

  return { channels, totalEntries, warnings }
}

/** Resolves a possibly relative URL against the playlist's base URL. */
export function resolveUrl(value: string, base?: string): string {
  if (!value) return ''
  if (!base) return value
  try {
    return new URL(value, base).toString()
  } catch {
    return value
  }
}

function truncate(value: string, max = 60): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

/**
 * Extracts the distinct, non-empty groups from a channel list,
 * ordered by first appearance.
 */
export function extractGroups(channels: Channel[]): string[] {
  const groups: string[] = []
  const seen = new Set<string>()

  for (const channel of channels) {
    const group = channel.group.trim()
    if (!group || seen.has(group)) continue
    seen.add(group)
    groups.push(group)
  }

  return groups
}

/**
 * The key two entries must share to be treated as the same channel.
 *
 * The name is matched case-insensitively and without its decoration, because
 * providers spell the same channel several ways: "Sky Sports Main Event",
 * "Sky Sports Main Event HD", "SKY SPORTS MAIN EVENT". Stripping the
 * resolution suffix and the surrounding punctuation leaves the channel's
 * identity.
 */
function serverGroupKey(name: string): string {
  return name
    .toLowerCase()
    // A trailing resolution, quality or language marker is decoration.
    .replace(/\b(uhd|fhd|hd|sd|4k|1080p?|720p?|576p?|480p?|raw|backup|feed|alternative|alt)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Groups channels that share a name into one channel with several servers.
 *
 * Providers publish the same channel on more than one URL — an HD rendition
 * and an SD one, or the same feed on two CDNs. Listed separately, the viewer
 * sees a channel list padded with near-duplicates and has to guess which one
 * to open; listed together, the player can fall back to the next server when
 * the first one fails.
 *
 * Only channels whose *decoration-stripped* names agree are merged, and a
 * channel that already has servers of its own is never merged into another.
 * The first entry seen wins the position, logo and group, so the order the
 * provider published is preserved.
 *
 * A channel with only one URL is returned untouched — no empty `sources`
 * array is attached, because "this channel has one server" and "this channel
 * has no server list" are different things.
 */
export function mergeServers(channels: Channel[]): Channel[] {
  /** The merged channel for each group key. */
  const merged = new Map<string, Channel>()
  /** The order the groups were first seen in. */
  const order: string[] = []

  for (const channel of channels) {
    // A channel that already carries a server list is a curated one — the
    // admin attached those servers on purpose, and merging it away would
    // throw away that curation.
    if (channel.sources && channel.sources.length > 0) {
      const key = ` curated:${channel.id}`
      merged.set(key, channel)
      order.push(key)
      continue
    }

    const key = serverGroupKey(channel.name)
    const existing = merged.get(key)

    if (!existing) {
      merged.set(key, channel)
      order.push(key)
      continue
    }

    // The same channel on a second URL: keep the first one's identity and
    // record the new URL as another server.
    const sources = sourcesOf(existing)
    const alreadyListed = sources.some((source) => source.url === channel.url)

    if (!alreadyListed) {
      sources.push({
        url: channel.url,
        label: `Server ${sources.length + 1}`,
        proxyMode: null,
        order: sources.length,
      })
    }

    // The server list is attached either way. A channel that reached this
    // point has been seen twice, so it has a server list even when the two
    // entries named the same URL — a channel with one server and a channel
    // with no server list are different things.
    merged.set(key, { ...existing, sources })
  }

  return order.map((key) => merged.get(key)!).filter(Boolean)
}

/**
 * The channel's server list, or a single-entry list built from its URL.
 *
 * Used so the caller never has to handle both shapes.
 */
export function sourcesOf(channel: Channel): StreamSource[] {
  if (channel.sources && channel.sources.length > 0) return channel.sources
  return [{ url: channel.url, label: 'Server 1', proxyMode: null, order: 0 }]
}
