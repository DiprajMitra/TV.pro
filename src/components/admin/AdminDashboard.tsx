import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Cloud,
  CloudOff,
  Download,
  LogOut,
  Upload,
  Radio,
  ListVideo,
  Loader2,
  Check,
  AlertTriangle,
  Trophy,
} from 'lucide-react'
import type { AdminChannel, AdminPlaylist, AdminState } from '../../types/admin'
import { FEATURED_GROUP } from '../../types/admin'
import type { SportsConfig, SportsMatch } from '../../types/sports'
import {
  addAdminChannel,
  addAdminPlaylist,
  clearSyncConfig,
  exportAdminState,
  fetchPublishedState,
  loadAdminState,
  loadSyncEndpoint,
  loadSyncToken,
  moveAdminChannel,
  moveAdminPlaylist,
  parseAdminBackup,
  publishAdminState,
  removeAdminChannel,
  removeAdminPlaylist,
  saveAdminState,
  saveSyncEndpoint,
  saveSyncToken,
  updateAdminChannel,
  updateAdminPlaylist,
} from '../../utils/adminStorage'
import { looksLikePlaylist, parseM3U } from '../../utils/m3uParser'
import { fetchPlaylistText } from '../../utils/proxy'
import { fetchScores } from '../../utils/sportsApi'
import { feedLeagues } from '../../utils/competitions'
import { sportsConfigOf } from '../../utils/sportsStorage'
import { signOutAdmin } from '../../router'
import AdminStatsCards from './AdminStatsCards'
import AdminPlaylistManager from './AdminPlaylistManager'
import AdminChannelManager from './AdminChannelManager'
import AdminSportsSection from './AdminSportsSection'
import StreamPreviewModal from './StreamPreviewModal'

interface AdminDashboardProps {
  /** The proxy base the health card probes. */
  proxyBase: string
  /** Called when the admin signs out, so the router can show the login screen. */
  onSignOut: () => void
}

type TabId = 'playlists' | 'channels' | 'sports'

const TABS: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: 'playlists', label: 'Playlists', icon: <ListVideo className="h-3.5 w-3.5" /> },
  { id: 'channels', label: 'Single streams', icon: <Radio className="h-3.5 w-3.5" /> },
  { id: 'sports', label: 'Sports', icon: <Trophy className="h-3.5 w-3.5" /> },
]

/**
 * The admin dashboard.
 *
 * It owns the curated dataset and every mutation of it. The dataset is held
 * in one place — React state — and written to `localStorage` on every change,
 * so there is never a second copy that can drift.
 */
export function AdminDashboard({ proxyBase, onSignOut }: AdminDashboardProps) {
  const [state, setState] = useState<AdminState>(() => loadAdminState())
  const [tab, setTab] = useState<TabId>('playlists')
  const [notice, setNotice] = useState<{ message: string; ok: boolean } | null>(null)

  // The sync configuration is remembered on this device, so the admin does
  // not have to retype the token after every tab close.
  const [syncEndpoint, setSyncEndpoint] = useState(() => loadSyncEndpoint())
  const [syncToken, setSyncToken] = useState(() => loadSyncToken())
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'ok' | 'error'>('idle')

  /**
   * When the shared store was last published, or null when it never was.
   *
   * The admin needs to know whether what they are looking at has actually
   * reached the store. Without this, a dashboard whose playlists are still
   * local looks exactly like one that has published them.
   */
  const [publishedAt, setPublishedAt] = useState<number | null>(null)

  const [testing, setTesting] = useState<AdminChannel | null>(null)

  /**
   * The matches the feed is currently showing.
   *
   * The sports tab needs them so the admin can attach a server to a match
   * by picking it from a list rather than pasting an id.
   */
  const [liveMatches, setLiveMatches] = useState<SportsMatch[]>([])
  const [matchesLoading, setMatchesLoading] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)

  /**
   * Loads the live matches for the sports tab.
   *
   * It runs once, when the tab is opened for the first time — the matches
   * are only needed to pick one, so fetching them on every dashboard load
   * would be a request nobody uses.
   */
  const loadMatches = useCallback(async () => {
    setMatchesLoading(true)
    try {
      const feed = await fetchScores(feedLeagues(), undefined, proxyBase)
      setLiveMatches(feed.matches)
    } finally {
      setMatchesLoading(false)
    }
  }, [proxyBase])

  // Load the matches the first time the sports tab is opened.
  const matchesLoadedRef = useRef(false)
  useEffect(() => {
    if (tab !== 'sports' || matchesLoadedRef.current) return
    matchesLoadedRef.current = true
    void loadMatches()
  }, [tab, loadMatches])

  /** Applies a change to the dataset and persists it. */
  const commit = useCallback((next: AdminState) => {
    setState(next)
    saveAdminState(next)
  }, [])

  // Show a transient notice about the last action.
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const addPlaylist = useCallback(
    (playlist: Omit<AdminPlaylist, 'id' | 'order'>) => {
      commit(addAdminPlaylist(state, playlist))
      setNotice({ message: `Added "${playlist.name}".`, ok: true })
    },
    [commit, state],
  )

  const editPlaylist = useCallback(
    (id: string, changes: Partial<Omit<AdminPlaylist, 'id'>>) => {
      commit(updateAdminPlaylist(state, id, changes))
    },
    [commit, state],
  )

  const deletePlaylist = useCallback(
    (id: string) => {
      commit(removeAdminPlaylist(state, id))
      setNotice({ message: 'Playlist removed.', ok: true })
    },
    [commit, state],
  )

  const shiftPlaylist = useCallback(
    (id: string, offset: number) => {
      commit(moveAdminPlaylist(state, id, offset))
    },
    [commit, state],
  )

  const addChannel = useCallback(
    (channel: Omit<AdminChannel, 'id' | 'order'>) => {
      commit(addAdminChannel(state, channel))
      setNotice({ message: `Added "${channel.title}".`, ok: true })
    },
    [commit, state],
  )

  const editChannel = useCallback(
    (id: string, changes: Partial<Omit<AdminChannel, 'id'>>) => {
      commit(updateAdminChannel(state, id, changes))
    },
    [commit, state],
  )

  const deleteChannel = useCallback(
    (id: string) => {
      commit(removeAdminChannel(state, id))
      setNotice({ message: 'Stream removed.', ok: true })
    },
    [commit, state],
  )

  const shiftChannel = useCallback(
    (id: string, offset: number) => {
      commit(moveAdminChannel(state, id, offset))
    },
    [commit, state],
  )

  /**
   * Fetches a playlist and counts its channels.
   *
   * The extension is never consulted — playlists are routinely served as
   * `.txt` or from an extensionless path — so the body is read as text and
   * judged by its content.
   *
   * A failed direct request is retried through the proxy: most providers
   * simply do not send CORS headers, and reporting "unreachable" for a
   * playlist the app can in fact load would be misleading.
   */
  const previewPlaylist = useCallback(async (url: string) => {
    try {
      const { text } = await fetchPlaylistText(url, 'auto')

      if (!looksLikePlaylist(text)) {
        return { error: 'That URL did not return an M3U playlist.' }
      }

      const parsed = parseM3U(text, url)
      if (parsed.channels.length === 0) {
        return { error: 'No playable channels were found in that playlist.' }
      }

      return { count: parsed.channels.length }
    } catch (error) {
      return {
        error:
          error instanceof TypeError
            ? 'Could not reach that URL. It may block cross-origin requests from the browser.'
            : error instanceof Error
              ? error.message
              : 'Unknown error while fetching the playlist.',
      }
    }
  }, [])

  /**
   * Downloads the dataset as a JSON file.
   *
   * The file is built from the in-memory state rather than read back out of
   * storage, so it always reflects what the admin sees.
   */
  const exportJson = useCallback(() => {
    const blob = new Blob([exportAdminState(state)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `tvpro-admin-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    setNotice({ message: 'Backup exported.', ok: true })
  }, [state])

  /**
   * Restores a dataset from a JSON file.
   *
   * The imported file replaces the current dataset outright — a restore is a
   * restore, not a merge, and merging would make it impossible to remove an
   * entry by restoring an older backup.
   */
  const importJson = useCallback(
    async (file: File) => {
      const text = await file.text()
      const parsed = parseAdminBackup(text)

      if (!parsed) {
        setNotice({ message: 'That file is not a TV.Pro admin backup.', ok: false })
        return
      }

      commit(parsed)
      setNotice({
        message: `Restored ${parsed.playlists.length} playlists and ${parsed.channels.length} streams.`,
        ok: true,
      })
    },
    [commit],
  )

  /**
   * Publishes the dataset to the shared store.
   *
   * The token is saved so the next change can be published without typing it
   * again, and it is remembered on this device rather than dying with the tab.
   */
  const publish = useCallback(async () => {
    const endpoint = syncEndpoint.trim()
    const token = syncToken.trim()

    if (!endpoint || !token) {
      setNotice({ message: 'Set a sync endpoint and an admin token first.', ok: false })
      return
    }

    setSyncState('syncing')
    saveSyncEndpoint(endpoint)
    saveSyncToken(token)

    const error = await publishAdminState({ endpoint, token }, state)

    if (error) {
      setSyncState('error')
      setNotice({ message: error, ok: false })
      return
    }

    setSyncState('ok')
    setPublishedAt(Date.now())
    setNotice({ message: 'Published to the shared store.', ok: true })
  }, [syncEndpoint, syncToken, state])

  /**
   * Pulls the shared store and adopts it.
   *
   * This is how a second device picks up what the first one published.
   */
  const pull = useCallback(async () => {
    const endpoint = syncEndpoint.trim()
    if (!endpoint) {
      setNotice({ message: 'Set a sync endpoint first.', ok: false })
      return
    }

    setSyncState('syncing')
    saveSyncEndpoint(endpoint)

    const published = await fetchPublishedState(endpoint)
    if (!published) {
      setSyncState('error')
      setNotice({ message: 'Could not read the shared store.', ok: false })
      return
    }

    commit(published)
    setSyncState('ok')
    // The store holds a copy now, so the dashboard is in step with it.
    setPublishedAt(published.updatedAt || Date.now())
    setNotice({
      message: `Pulled ${published.playlists.length} playlists and ${published.channels.length} streams.`,
      ok: true,
    })
  }, [syncEndpoint, commit])

  /** Forgets the sync configuration. */
  const forgetSync = useCallback(() => {
    clearSyncConfig()
    setSyncEndpoint('')
    setSyncToken('')
    setSyncState('idle')
    setPublishedAt(null)
  }, [])

  const activePlaylists = useMemo(
    () => state.playlists.filter((playlist) => playlist.active),
    [state.playlists],
  )
  const publishedChannels = useMemo(
    () => state.channels.filter((channel) => channel.featured),
    [state.channels],
  )

  /**
   * The sports configuration.
   *
   * It is read out of the dataset rather than kept in its own state, so the
   * sports tab and the rest of the dashboard can never disagree about what
   * is published.
   */
  const sportsConfig = useMemo(() => sportsConfigOf(state), [state])

  /**
   * Writes the sports configuration back into the dataset.
   *
   * The timestamp is bumped so the shared store sees the change.
   */
  const changeSports = useCallback(
    (next: SportsConfig) => {
      commit({ ...state, sports: next, updatedAt: Date.now() })
    },
    [commit, state],
  )

  /**
   * Whether the shared store is configured.
   *
   * Derived from the endpoint and the token rather than read from storage, so
   * it reflects what the admin has typed right now — and so the render does
   * not hit storage on every pass.
   */
  const syncConfigured = syncEndpoint.trim().length > 0 && syncToken.trim().length > 0

  /**
   * Whether what is on screen has reached the shared store.
   *
   * The store is only written when the admin presses Publish, so a dashboard
   * whose playlists are still local looks exactly like one that has published
   * them — and the tabs below say "published to every visitor", which is the
   * one thing the admin most needs to be true.
   */
  const published = syncConfigured && publishedAt !== null

  return (
    <div className="min-h-screen bg-ink-950">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-ink-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent shadow-glow">
            <Radio className="h-4 w-4 text-white" />
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="font-display text-lg leading-tight tracking-wide text-white">
              TV.Pro Admin
            </h1>
            <p className="truncate text-[11px] text-slate-500">
              {activePlaylists.length} live playlist{activePlaylists.length === 1 ? '' : 's'} ·{' '}
              {publishedChannels.length} pinned stream
              {publishedChannels.length === 1 ? '' : 's'}
            </p>
          </div>

          <button
            type="button"
            onClick={exportJson}
            data-testid="admin-export"
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition-colors duration-200 hover:bg-white/10 hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="admin-import"
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition-colors duration-200 hover:bg-white/10 hover:text-white"
          >
            <Upload className="h-3.5 w-3.5" />
            Import
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            data-testid="admin-import-input"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void importJson(file)
            }}
          />

          <button
            type="button"
            onClick={() => {
              signOutAdmin()
              onSignOut()
            }}
            data-testid="admin-logout"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 transition-colors duration-200 hover:border-rose-500/40 hover:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        <AdminStatsCards
          activePlaylistCount={activePlaylists.length}
          totalPlaylistCount={state.playlists.length}
          channelCount={publishedChannels.length}
          totalChannelCount={state.channels.length}
          proxyBase={proxyBase}
        />

        {/* Cloud sync */}
        <section className="rounded-2xl border border-white/10 bg-ink-900/40 p-4 sm:p-5">
          <header className="mb-3 flex items-center gap-2">
            {syncConfigured ? (
              <Cloud className="h-4 w-4 text-accent" />
            ) : (
              <CloudOff className="h-4 w-4 text-slate-500" />
            )}
            <h2 className="font-display text-lg tracking-wide text-white">Shared store</h2>
            <span className="text-[11px] text-slate-600">
              {syncConfigured ? 'configured' : 'local only'}
            </span>
          </header>

          <p className="mb-3 text-xs text-slate-500">
            Optional. Point this at the Cloudflare worker&apos;s KV store and the curated lists
            reach every visitor of the player, on any device. The token is remembered on this
            device.
          </p>

          {/* Whether the store actually holds what the admin is looking at.
              A configured store that was never published looks exactly like a
              published one from the dashboard alone, and the difference is
              whether any visitor sees the playlists at all. */}
          {!syncConfigured ? (
            <p
              role="status"
              data-testid="admin-sync-local-notice"
              className="mb-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200"
            >
              Your playlists are only on this device. Set a worker endpoint and an admin token,
              then publish, and they will reach every visitor of the player.
            </p>
          ) : publishedAt === null ? (
            <p
              role="status"
              data-testid="admin-sync-unpublished-notice"
              className="mb-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200"
            >
              Not published yet. The playlists below are on this device only — press Publish to
              send them to the shared store.
            </p>
          ) : (
            <p
              role="status"
              data-testid="admin-sync-published-notice"
              className="mb-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200"
            >
              Published to the shared store {new Date(publishedAt).toLocaleString()}. Press
              Publish again after any change, or the store keeps the older copy.
            </p>
          )}

          <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr_auto_auto_auto]">
            <label className="block">
              <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                Worker endpoint
              </span>
              <input
                type="url"
                value={syncEndpoint}
                onChange={(event) => setSyncEndpoint(event.target.value)}
                placeholder="https://tv-pro.dipraj-mitra123.workers.dev"
                data-testid="admin-sync-endpoint"
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-600 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                Admin token
              </span>
              <input
                type="password"
                value={syncToken}
                onChange={(event) => setSyncToken(event.target.value)}
                placeholder="••••••••"
                data-testid="admin-sync-token"
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-600 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
              />
            </label>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => void publish()}
                disabled={syncState === 'syncing'}
                data-testid="admin-sync-publish"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95 disabled:opacity-50 lg:w-auto"
              >
                {syncState === 'syncing' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Cloud className="h-4 w-4" />
                )}
                Publish
              </button>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => void pull()}
                disabled={syncState === 'syncing'}
                data-testid="admin-sync-pull"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-white/5 px-4 text-sm font-semibold text-slate-200 transition-colors duration-200 hover:bg-white/10 hover:text-white disabled:opacity-50 lg:w-auto"
              >
                Pull
              </button>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={forgetSync}
                className="inline-flex h-10 w-full items-center justify-center rounded-lg px-3 text-xs font-medium text-slate-500 transition-colors duration-200 hover:text-slate-300 lg:w-auto"
              >
                Forget
              </button>
            </div>
          </div>
        </section>

        {/* Tabs */}
        <div role="tablist" aria-label="Admin sections" className="flex gap-1.5">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              onClick={() => setTab(entry.id)}
              data-testid={`admin-tab-${entry.id}`}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors duration-200 ${
                tab === entry.id
                  ? 'bg-accent/15 text-white ring-1 ring-inset ring-accent/40'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {entry.icon}
              {entry.label}
            </button>
          ))}
        </div>

        {tab === 'playlists' ? (
          <AdminPlaylistManager
            playlists={state.playlists}
            onAdd={addPlaylist}
            onUpdate={editPlaylist}
            onRemove={deletePlaylist}
            onMove={shiftPlaylist}
            onPreview={previewPlaylist}
            published={published}
          />
        ) : tab === 'channels' ? (
          <AdminChannelManager
            channels={state.channels}
            onAdd={addChannel}
            onUpdate={editChannel}
            onRemove={deleteChannel}
            onMove={shiftChannel}
            onTest={setTesting}
          />
        ) : (
          <AdminSportsSection
            config={sportsConfig}
            onChange={changeSports}
            liveMatches={liveMatches}
            matchesLoading={matchesLoading}
            onPreview={previewPlaylist}
            published={published}
          />
        )}

        {notice && (
          <div
            role="status"
            data-testid="admin-notice"
            className={`fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border px-4 py-2.5 text-xs shadow-xl ${
              notice.ok
                ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-100'
                : 'border-rose-500/30 bg-rose-500/15 text-rose-100'
            }`}
          >
            {notice.ok ? (
              <Check className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            {notice.message}
          </div>
        )}
      </main>

      <StreamPreviewModal
        url={testing?.url ?? ''}
        title={testing?.title ?? ''}
        onClose={() => setTesting(null)}
      />

      {/* The group the pinned streams are filed under, referenced by the player. */}
      <span className="sr-only" data-testid="admin-featured-group">
        {FEATURED_GROUP}
      </span>
    </div>
  )
}

export default AdminDashboard
