import { useCallback, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Radio,
  Search,
  Server,
  Trash2,
  Trophy,
  X,
} from 'lucide-react'
import type { AdminProxyMode } from '../../types/admin'
import { ADMIN_PROXY_MODE_LABELS, ADMIN_PROXY_MODES } from '../../types/admin'
import type {
  FeaturedMatchLink,
  SportsConfig,
  SportsPlaylist,
} from '../../types/sports'
import type { SportsMatch } from '../../types/sports'

interface AdminSportsSectionProps {
  /** The sports configuration the dashboard owns. */
  config: SportsConfig
  /** Applies a change to the configuration. */
  onChange: (config: SportsConfig) => void
  /**
   * The matches the feed currently shows.
   *
   * The dashboard offers them as a list so the admin can attach a server to
   * a match without having to find and copy its id.
   */
  liveMatches: SportsMatch[]
  /** Whether the live matches are still loading. */
  matchesLoading: boolean
  /**
   * Fetches a playlist and counts its channels.
   *
   * Returns the channel count on success, or a message describing what went
   * wrong — the caller needs both, so the result is one value rather than a
   * count plus a separate error channel.
   */
  onPreview: (url: string) => Promise<{ count: number } | { error: string }>
  /**
   * Whether the playlists below have reached the shared store.
   *
   * Until they have, they are on this device only.
   */
  published: boolean
}

/**
 * The sports tab of the dashboard.
 *
 * Three things are configured here:
 *
 * 1. **Sports playlists** — the M3U files the sports channels come from.
 * 2. **Sports channels** — single streams, tagged with a sport and a league.
 * 3. **Featured match links** — the servers attached to a specific match,
 *    which is what makes a match card in the hub playable.
 */
export function AdminSportsSection({
  config,
  onChange,
  liveMatches,
  matchesLoading,
  onPreview,
  published,
}: AdminSportsSectionProps) {
  /* --- Sports playlists ------------------------------------------------- */

  const [playlistName, setPlaylistName] = useState('')
  const [playlistUrl, setPlaylistUrl] = useState('')
  const [playlistProxy, setPlaylistProxy] = useState<AdminProxyMode>('auto')
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [playlistNotice, setPlaylistNotice] = useState<{ message: string; ok: boolean } | null>(null)

  /* --- Sports channels -------------------------------------------------- */

  const [channelTitle, setChannelTitle] = useState('')
  const [channelUrl, setChannelUrl] = useState('')
  const [channelLogo, setChannelLogo] = useState('')
  const [channelSport, setChannelSport] = useState('Football')
  const [channelLeague, setChannelLeague] = useState('')
  const [channelProxy, setChannelProxy] = useState<AdminProxyMode>('auto')

  /* --- Featured match links --------------------------------------------- */

  const [linkMatchId, setLinkMatchId] = useState('')
  const [linkLabel, setLinkLabel] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [linkProxy, setLinkProxy] = useState<AdminProxyMode>('auto')

  const canAddPlaylist = playlistName.trim().length > 0 && playlistUrl.trim().length > 0
  const canAddChannel = channelTitle.trim().length > 0 && channelUrl.trim().length > 0
  const canAddLink = linkMatchId.trim().length > 0 && linkUrl.trim().length > 0

  /** Adds a sports playlist. */
  const addPlaylist = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault()
      if (!canAddPlaylist) return

      const order = config.playlists.reduce((max, entry) => Math.max(max, entry.order), -1) + 1

      onChange({
        ...config,
        playlists: [
          ...config.playlists,
          {
            id: `spl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
            name: playlistName.trim(),
            url: playlistUrl.trim(),
            proxyMode: playlistProxy,
            active: true,
            order,
          },
        ],
      })

      setPlaylistName('')
      setPlaylistUrl('')
      setPlaylistProxy('auto')
    },
    [canAddPlaylist, config, onChange, playlistName, playlistUrl, playlistProxy],
  )

  /**
   * Runs a parse check on a sports playlist.
   *
   * The result is shown inline rather than in a modal: the admin wants to
   * know the channel count, not to be taken away from the list to read it.
   */
  const checkPlaylist = useCallback(
    async (playlist: SportsPlaylist) => {
      setCheckingId(playlist.id)
      const result = await onPreview(playlist.url)
      setCheckingId(null)

      if ('error' in result) {
        setPlaylistNotice({ message: result.error, ok: false })
        return
      }

      setPlaylistNotice({
        message: `Parsed successfully — ${result.count} channels detected.`,
        ok: true,
      })
      onChange({
        ...config,
        playlists: config.playlists.map((entry) =>
          entry.id === playlist.id ? { ...entry, lastChannelCount: result.count } : entry,
        ),
      })
    },
    [config, onChange, onPreview],
  )

  /** Adds a sports channel. */
  const addChannel = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault()
      if (!canAddChannel) return

      const order = config.channels.reduce((max, entry) => Math.max(max, entry.order), -1) + 1

      onChange({
        ...config,
        channels: [
          ...config.channels,
          {
            id: `sch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
            title: channelTitle.trim(),
            url: channelUrl.trim(),
            logo: channelLogo.trim(),
            sport: channelSport.trim() || 'Football',
            league: channelLeague.trim(),
            proxyMode: channelProxy,
            active: true,
            order,
          },
        ],
      })

      setChannelTitle('')
      setChannelUrl('')
      setChannelLogo('')
      setChannelLeague('')
    },
    [
      canAddChannel,
      config,
      onChange,
      channelTitle,
      channelUrl,
      channelLogo,
      channelSport,
      channelLeague,
      channelProxy,
    ],
  )

  /** Adds a stream server to a match. */
  const addLink = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault()
      if (!canAddLink) return

      const matchId = linkMatchId.trim()
      const order = config.matchLinks
        .filter((entry) => entry.matchId === matchId)
        .reduce((max, entry) => Math.max(max, entry.order), -1) + 1

      onChange({
        ...config,
        matchLinks: [
          ...config.matchLinks,
          {
            id: `sml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
            matchId,
            label: linkLabel.trim() || 'Server',
            url: linkUrl.trim(),
            proxyMode: linkProxy,
            order,
          },
        ],
      })

      setLinkLabel('')
      setLinkUrl('')
      setLinkProxy('auto')
    },
    [canAddLink, config, onChange, linkMatchId, linkLabel, linkUrl, linkProxy],
  )

  /**
   * The servers grouped by the match they belong to.
   *
   * The grouping is done here rather than in the list so the admin sees the
   * servers of a match together — the way the hub will present them.
   */
  const linksByMatch = useMemo(() => {
    const map = new Map<string, FeaturedMatchLink[]>()
    for (const link of config.matchLinks) {
      const existing = map.get(link.matchId)
      if (existing) existing.push(link)
      else map.set(link.matchId, [link])
    }
    for (const list of map.values()) list.sort((a, b) => a.order - b.order)
    return map
  }, [config.matchLinks])

  /** The name of a match, for the server list's heading. */
  const matchName = useCallback(
    (matchId: string) => {
      const match = liveMatches.find((entry) => entry.id === matchId)
      if (match) return `${match.homeTeam.name} vs ${match.awayTeam.name}`

      // The match is not on right now — it may have finished, or the feed
      // has moved on. The id is still shown so the admin can tell which
      // entry they are looking at.
      return `Match ${matchId}`
    },
    [liveMatches],
  )

  return (
    <div className="space-y-5">
      {/* ---------------------------------------------------------------- */}
      <section className="rounded-2xl border border-white/10 bg-ink-900/40 p-4 sm:p-5">
        <header className="mb-4">
          <h2 className="font-display text-lg tracking-wide text-white">Sports playlists</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            The M3U files the Sports Hub draws its channels from. Their channels join the strip at
            the top of the hub, the fallback list on every match card, and the channel list in the
            player.
          </p>
          {!published && (
            <p
              role="status"
              data-testid="admin-sports-local-notice"
              className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              On this device only until you publish them to the shared store.
            </p>
          )}
        </header>

        <form
          onSubmit={addPlaylist}
          data-testid="admin-sports-playlist-form"
          className="mb-5 grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 lg:grid-cols-[1fr_1.6fr_auto_auto]"
        >
          <Field label="Name">
            <input
              id="admin-sports-playlist-name"
              type="text"
              value={playlistName}
              onChange={(event) => setPlaylistName(event.target.value)}
              placeholder="Football M3U"
              className={inputClass}
            />
          </Field>

          <Field label="M3U URL">
            <input
              id="admin-sports-playlist-url"
              type="url"
              value={playlistUrl}
              onChange={(event) => setPlaylistUrl(event.target.value)}
              placeholder="https://example.com/sports.m3u"
              className={inputClass}
            />
          </Field>

          <Field label="Proxy mode">
            <select
              id="admin-sports-playlist-proxy"
              value={playlistProxy}
              onChange={(event) => setPlaylistProxy(event.target.value as AdminProxyMode)}
              className={inputClass}
            >
              {ADMIN_PROXY_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {ADMIN_PROXY_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
          </Field>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={!canAddPlaylist}
              data-testid="admin-sports-playlist-add"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 lg:w-auto"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
        </form>

        {config.playlists.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            No sports playlists yet. Add one above.
          </p>
        ) : (
          <ul className="space-y-2" data-testid="admin-sports-playlist-list">
            {config.playlists.map((playlist, index) => (
              <li
                key={playlist.id}
                data-testid="admin-sports-playlist-row"
                data-playlist-id={playlist.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-ink-900/60 p-3"
              >
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...config,
                        playlists: config.playlists.map((entry) =>
                          entry.id === playlist.id
                            ? { ...entry, order: Math.max(0, entry.order - 1) }
                            : entry,
                        ),
                      })
                    }
                    disabled={index === 0}
                    aria-label={`Move ${playlist.name} up`}
                    className="icon-btn h-6 w-6 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...config,
                        playlists: config.playlists.map((entry) =>
                          entry.id === playlist.id
                            ? { ...entry, order: entry.order + 1 }
                            : entry,
                        ),
                      })
                    }
                    disabled={index === config.playlists.length - 1}
                    aria-label={`Move ${playlist.name} down`}
                    className="icon-btn h-6 w-6 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium text-white">{playlist.name}</p>
                    {playlist.active ? (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                        Live
                      </span>
                    ) : (
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Hidden
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500" title={playlist.url}>
                    {playlist.url}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-600">
                    {ADMIN_PROXY_MODE_LABELS[playlist.proxyMode]}
                    {playlist.lastChannelCount !== undefined &&
                      ` · ${playlist.lastChannelCount} channels last seen`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void checkPlaylist(playlist)}
                    disabled={checkingId === playlist.id}
                    data-testid="admin-sports-playlist-preview"
                    aria-label={`Preview ${playlist.name}`}
                    title="Fetch the playlist and count its channels"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors duration-200 hover:bg-white/10 hover:text-white disabled:opacity-50"
                  >
                    {checkingId === playlist.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    Preview
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...config,
                        playlists: config.playlists.map((entry) =>
                          entry.id === playlist.id
                            ? { ...entry, active: !entry.active }
                            : entry,
                        ),
                      })
                    }
                    aria-label={playlist.active ? `Hide ${playlist.name}` : `Publish ${playlist.name}`}
                    aria-pressed={playlist.active}
                    className={`icon-btn h-8 w-8 ${playlist.active ? 'text-emerald-400' : ''}`}
                  >
                    {playlist.active ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...config,
                        playlists: config.playlists.filter((entry) => entry.id !== playlist.id),
                      })
                    }
                    aria-label={`Delete ${playlist.name}`}
                    className="icon-btn h-8 w-8 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {playlistNotice && (
          <div
            role="status"
            data-testid="admin-sports-playlist-result"
            className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
              playlistNotice.ok
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/25 bg-rose-500/10 text-rose-200'
            }`}
          >
            {playlistNotice.ok ? (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <Radio className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span className="min-w-0 flex-1">{playlistNotice.message}</span>
            <button
              type="button"
              onClick={() => setPlaylistNotice(null)}
              aria-label="Dismiss the preview result"
              className="shrink-0 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* ---------------------------------------------------------------- */}
      <section className="rounded-2xl border border-white/10 bg-ink-900/40 p-4 sm:p-5">
        <header className="mb-4">
          <h2 className="font-display text-lg tracking-wide text-white">Sports channels</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Single streams, tagged with their sport and league. They appear in the strip at the top
            of the hub and in the fallback list on every match card.
          </p>
        </header>

        <form
          onSubmit={addChannel}
          data-testid="admin-sports-channel-form"
          className="mb-5 grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 lg:grid-cols-[1.2fr_1.6fr_1fr_1fr_1fr_auto]"
        >
          <Field label="Title">
            <input
              id="admin-sports-channel-title"
              type="text"
              value={channelTitle}
              onChange={(event) => setChannelTitle(event.target.value)}
              placeholder="Sky Sports Main Event"
              className={inputClass}
            />
          </Field>

          <Field label="Stream URL">
            <input
              id="admin-sports-channel-url"
              type="url"
              value={channelUrl}
              onChange={(event) => setChannelUrl(event.target.value)}
              placeholder="https://example.com/sports.m3u8"
              className={inputClass}
            />
          </Field>

          <Field label="Sport">
            <input
              id="admin-sports-channel-sport"
              type="text"
              value={channelSport}
              onChange={(event) => setChannelSport(event.target.value)}
              placeholder="Football"
              className={inputClass}
            />
          </Field>

          <Field label="League">
            <input
              id="admin-sports-channel-league"
              type="text"
              value={channelLeague}
              onChange={(event) => setChannelLeague(event.target.value)}
              placeholder="Premier League"
              className={inputClass}
            />
          </Field>

          <Field label="Logo URL">
            <input
              id="admin-sports-channel-logo"
              type="url"
              value={channelLogo}
              onChange={(event) => setChannelLogo(event.target.value)}
              placeholder="https://…/logo.png"
              className={inputClass}
            />
          </Field>

          <div className="flex flex-col items-end justify-between gap-2">
            <Field label="Proxy mode">
              <select
                id="admin-sports-channel-proxy"
                value={channelProxy}
                onChange={(event) => setChannelProxy(event.target.value as AdminProxyMode)}
                className={`${inputClass} max-w-[10rem]`}
              >
                {ADMIN_PROXY_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {ADMIN_PROXY_MODE_LABELS[mode]}
                  </option>
                ))}
              </select>
            </Field>

            <button
              type="submit"
              disabled={!canAddChannel}
              data-testid="admin-sports-channel-add"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 lg:w-auto"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
        </form>

        {config.channels.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            No sports channels yet. Add one above.
          </p>
        ) : (
          <ul className="space-y-2" data-testid="admin-sports-channel-list">
            {config.channels.map((channel) => (
              <li
                key={channel.id}
                data-testid="admin-sports-channel-row"
                data-channel-id={channel.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-ink-900/60 p-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium text-white">{channel.title}</p>
                    {channel.active ? (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                        Live
                      </span>
                    ) : (
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Hidden
                      </span>
                    )}
                    {channel.sport && (
                      <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                        {channel.sport}
                      </span>
                    )}
                    {channel.league && (
                      <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-accent-soft">
                        {channel.league}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500" title={channel.url}>
                    {channel.url}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <select
                    value={channel.proxyMode}
                    onChange={(event) =>
                      onChange({
                        ...config,
                        channels: config.channels.map((entry) =>
                          entry.id === channel.id
                            ? { ...entry, proxyMode: event.target.value as AdminProxyMode }
                            : entry,
                        ),
                      })
                    }
                    aria-label={`Proxy mode for ${channel.title}`}
                    className="rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-slate-200 focus:border-accent/60 focus:outline-none"
                  >
                    {ADMIN_PROXY_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {ADMIN_PROXY_MODE_LABELS[mode]}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...config,
                        channels: config.channels.map((entry) =>
                          entry.id === channel.id ? { ...entry, active: !entry.active } : entry,
                        ),
                      })
                    }
                    aria-label={channel.active ? `Hide ${channel.title}` : `Publish ${channel.title}`}
                    aria-pressed={channel.active}
                    className={`icon-btn h-8 w-8 ${channel.active ? 'text-emerald-400' : ''}`}
                  >
                    {channel.active ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...config,
                        channels: config.channels.filter((entry) => entry.id !== channel.id),
                      })
                    }
                    aria-label={`Delete ${channel.title}`}
                    className="icon-btn h-8 w-8 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------------------------------------------------------------- */}
      <section className="rounded-2xl border border-white/10 bg-ink-900/40 p-4 sm:p-5">
        <header className="mb-4">
          <h2 className="font-display text-lg tracking-wide text-white">Featured match links</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            The servers attached to a specific match. A match with no servers falls back to the
            whole sports lineup.
          </p>
        </header>

        <form
          onSubmit={addLink}
          data-testid="admin-sports-link-form"
          className="mb-5 grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 lg:grid-cols-[1.4fr_1fr_1.6fr_auto_auto]"
        >
          <Field label="Match">
            <select
              id="admin-sports-link-match"
              value={linkMatchId}
              onChange={(event) => setLinkMatchId(event.target.value)}
              className={inputClass}
            >
              <option value="">
                {matchesLoading ? 'Loading matches…' : 'Select a match…'}
              </option>
              {liveMatches.map((match) => (
                <option key={match.id} value={match.id}>
                  {match.homeTeam.name} vs {match.awayTeam.name} · {match.league.shortName}
                </option>
              ))}
              {/* A match that has finished is no longer in the feed's live
                  list, but its servers may still be attached. The existing
                  entries stay selectable so they can be managed. */}
              {[...linksByMatch.keys()]
                .filter((id) => !liveMatches.some((match) => match.id === id))
                .map((id) => (
                  <option key={id} value={id}>
                    {matchName(id)} (not currently listed)
                  </option>
                ))}
            </select>
          </Field>

          <Field label="Server label">
            <input
              id="admin-sports-link-label"
              type="text"
              value={linkLabel}
              onChange={(event) => setLinkLabel(event.target.value)}
              placeholder="Server 1 - HD"
              className={inputClass}
            />
          </Field>

          <Field label="Stream URL">
            <input
              id="admin-sports-link-url"
              type="url"
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              placeholder="https://example.com/server1.m3u8"
              className={inputClass}
            />
          </Field>

          <Field label="Proxy mode">
            <select
              id="admin-sports-link-proxy"
              value={linkProxy}
              onChange={(event) => setLinkProxy(event.target.value as AdminProxyMode)}
              className={`${inputClass} max-w-[10rem]`}
            >
              {ADMIN_PROXY_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {ADMIN_PROXY_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
          </Field>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={!canAddLink}
              data-testid="admin-sports-link-add"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 lg:w-auto"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
        </form>

        {/* The fallback toggle */}
        <label className="mb-4 flex items-start gap-2.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5">
          <input
            id="admin-sports-show-all"
            type="checkbox"
            checked={config.showAllChannelsOnMatchCards}
            onChange={(event) =>
              onChange({ ...config, showAllChannelsOnMatchCards: event.target.checked })
            }
            className="mt-0.5 h-4 w-4 rounded border-white/20 bg-white/5 text-accent focus:ring-accent"
          />
          <span>
            <span className="block text-xs font-medium text-white">
              Show all sports M3U channels on match cards
            </span>
            <span className="block text-[11px] text-slate-500">
              Every sports channel is offered alongside the match&apos;s own servers, not only when
              a match has none.
            </span>
          </span>
        </label>

        {config.matchLinks.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            No match servers yet. Pick a match above and add one.
          </p>
        ) : (
          <ul className="space-y-3" data-testid="admin-sports-link-list">
            {[...linksByMatch.entries()].map(([matchId, links]) => (
              <li key={matchId} data-testid="admin-sports-link-group" data-match-id={matchId}>
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Trophy className="h-3.5 w-3.5 text-accent" />
                  {matchName(matchId)}
                </p>

                <ul className="space-y-1.5">
                  {links.map((link, index) => (
                    <li
                      key={link.id}
                      data-testid="admin-sports-link-row"
                      data-link-id={link.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-2"
                    >
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-soft">
                        <Server className="h-2.5 w-2.5" />
                        {link.label}
                      </span>

                      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-500">
                        {link.url}
                      </span>

                      <span className="text-[10px] text-slate-600">
                        {ADMIN_PROXY_MODE_LABELS[link.proxyMode]}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...config,
                              matchLinks: config.matchLinks.map((entry) =>
                                entry.id === link.id
                                  ? { ...entry, order: Math.max(0, entry.order - 1) }
                                  : entry,
                              ),
                            })
                          }
                          disabled={index === 0}
                          aria-label={`Move ${link.label} up`}
                          className="icon-btn h-6 w-6 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...config,
                              matchLinks: config.matchLinks.map((entry) =>
                                entry.id === link.id
                                  ? { ...entry, order: entry.order + 1 }
                                  : entry,
                              ),
                            })
                          }
                          disabled={index === links.length - 1}
                          aria-label={`Move ${link.label} down`}
                          className="icon-btn h-6 w-6 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...config,
                              matchLinks: config.matchLinks.filter((entry) => entry.id !== link.id),
                            })
                          }
                          aria-label={`Delete ${link.label}`}
                          className="icon-btn h-6 w-6 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

const inputClass =
  'w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-600 transition-colors duration-200 focus:border-accent/60 focus:outline-none'

interface FieldProps {
  label: string
  children: React.ReactNode
}

function Field({ label, children }: FieldProps) {
  return (
    <label className="block">
      <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-500">
        {label}
      </span>
      <span className="mt-1.5 block">{children}</span>
    </label>
  )
}

export default AdminSportsSection
