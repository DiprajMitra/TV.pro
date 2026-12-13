import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  FileUp,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import type { PlaylistSource, ProxyEndpoint, ProxyMode } from '../types'
import { STARTER_PLAYLISTS } from '../data/demoPlaylist'

interface PlaylistLoaderProps {
  open: boolean
  playlists: PlaylistSource[]
  /** The id of the saved playlist that is currently loaded. */
  activePlaylistId: string | null
  /** The proxy endpoints a playlist can be pinned to. */
  proxyEndpoints: ProxyEndpoint[]
  isLoading: boolean
  error: string | null
  proxyMode: ProxyMode
  /** The name of the proxy endpoint currently in use, shown as a badge. */
  activeProxyLabel?: string
  onProxyModeChange: (mode: ProxyMode) => void
  onClose: () => void
  onLoadUrl: (url: string, label?: string) => void
  onLoadFile: (file: File) => void
  onLoadDemo: () => void
  onRemovePlaylist: (id: string) => void
  onRenamePlaylist: (id: string, label: string) => void
  onRefreshPlaylist: (id: string) => void
  onChangePlaylistEpg: (id: string, epgUrl: string) => void
  onChangePlaylistProxy: (id: string, proxyId: string | null) => void
}

/** The three routing modes, with a short explanation for each. */
const MODE_OPTIONS: { value: ProxyMode; label: string; description: string }[] = [
  {
    value: 'auto',
    label: 'Auto',
    description: 'Try the direct URL first, then retry through the proxy if it fails.',
  },
  {
    value: 'proxy',
    label: 'Force Proxy',
    description: 'Always route playlist and stream requests through the proxy.',
  },
  {
    value: 'direct',
    label: 'Direct',
    description: 'Never use the proxy. Fails fast on CORS-blocked providers.',
  },
]

/** The two tabs of the manager. */
const TABS = [
  { id: 'load', label: 'Load' },
  { id: 'manage', label: 'Manage' },
] as const

/** Which tab is showing. */
type TabId = (typeof TABS)[number]['id']

/**
 * The playlist manager.
 *
 * One dialog with two tabs. "Load" adds a playlist; "Manage" holds the saved
 * ones — renaming them, refreshing them, pinning a proxy and giving them a
 * programme guide.
 *
 * The default tab is "Load" even when playlists exist, so the button that
 * opens this dialog always lands where the user expects to type a URL.
 */
export function PlaylistLoader({
  open,
  playlists,
  activePlaylistId,
  proxyEndpoints,
  isLoading,
  error,
  proxyMode,
  activeProxyLabel,
  onProxyModeChange,
  onClose,
  onLoadUrl,
  onLoadFile,
  onLoadDemo,
  onRemovePlaylist,
  onRenamePlaylist,
  onRefreshPlaylist,
  onChangePlaylistEpg,
  onChangePlaylistProxy,
}: PlaylistLoaderProps) {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [tab, setTab] = useState<TabId>('load')
  /** The id of the playlist being renamed, if any. */
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  /**
   * The close handler, kept in a ref.
   *
   * The caller passes an inline arrow, so its identity changes on every
   * render. Reading it through a ref keeps the focus trap's effect from
   * re-running — and re-running it would reset the tab under the user's
   * cursor.
   */
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Move focus into the dialog when it opens, and restore it on close.
  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null

    // The dialog always opens on the Load tab. The button that opens it is
    // the one people reach for to type a URL, so landing on Manage — where
    // the URL field does not even exist — would be a surprise.
    setTab('load')
    setRenamingId(null)
    inputRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current()
        return
      }
      // Keep tab focus inside the dialog.
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previouslyFocused?.focus()
    }
  }, [open])

  if (!open) return null

  const submitUrl = () => {
    const trimmed = url.trim()
    if (!trimmed) return
    onLoadUrl(trimmed, name.trim() || undefined)
    setUrl('')
    setName('')
  }

  /**
   * The name a playlist would be given if it were saved now.
   *
   * The hostname is a sensible default, but the field is never overwritten
   * while the user is typing in it — the name is theirs.
   */
  const namePlaceholder = (() => {
    const trimmed = url.trim()
    if (!trimmed) return 'Football'
    try {
      const parsed = new URL(trimmed)
      return parsed.protocol === 'file:'
        ? (parsed.pathname.split('/').pop() ?? trimmed)
        : parsed.hostname || trimmed
    } catch {
      return trimmed
    }
  })()

  /** Starts renaming a playlist. */
  const startRename = (playlist: PlaylistSource) => {
    setRenamingId(playlist.id)
    setRenameValue(playlist.label)
  }

  /** Commits a rename. An empty name leaves the playlist as it was. */
  const commitRename = (id: string) => {
    const trimmed = renameValue.trim()
    setRenamingId(null)
    if (trimmed) onRenamePlaylist(id, trimmed)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="playlist-dialog-title"
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 id="playlist-dialog-title" className="font-display text-lg text-white">
            Playlist manager
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="icon-btn">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div role="tablist" aria-label="Playlist manager sections" className="flex gap-1 border-b border-white/10 px-5 pt-3">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`playlist-tab-${entry.id}`}
              aria-selected={tab === entry.id}
              aria-controls={`playlist-panel-${entry.id}`}
              onClick={() => setTab(entry.id)}
              className={`rounded-t-lg px-3 py-2 text-sm font-medium transition-colors duration-200 ${
                tab === entry.id
                  ? 'border-b-2 border-accent text-white'
                  : 'border-b-2 border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto p-5">
          {tab === 'load' ? (
            <div
              role="tabpanel"
              id="playlist-panel-load"
              aria-labelledby="playlist-tab-load"
              className="space-y-5"
            >
              {/* CORS proxy mode */}
              <section className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="text-sm font-medium text-slate-200">CORS proxy</span>
                  {activeProxyLabel && (
                    <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                      {activeProxyLabel}
                    </span>
                  )}
                </div>
                <div
                  role="radiogroup"
                  aria-label="CORS proxy mode"
                  className="grid gap-1.5 sm:grid-cols-3"
                >
                  {MODE_OPTIONS.map((option) => {
                    const selected = proxyMode === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => onProxyModeChange(option.value)}
                        className={`rounded-lg border px-2.5 py-2 text-left transition-colors duration-200 ${
                          selected
                            ? 'border-accent/60 bg-accent/15 text-white'
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/20 hover:bg-white/[0.07]'
                        }`}
                      >
                        <span className="block text-sm font-semibold">{option.label}</span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                          {option.description}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-500">
                  The proxy adds the CORS headers most IPTV providers omit. <strong>Auto</strong> is
                  recommended — it only falls back to the proxy when a direct attempt fails.
                </p>
              </section>

              {/* Remote URL */}
              <section>
                <label
                  htmlFor="playlist-url"
                  className="mb-2 block text-sm font-medium text-slate-300"
                >
                  Playlist URL
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      ref={inputRef}
                      id="playlist-url"
                      type="url"
                      inputMode="url"
                      placeholder="https://example.com/playlist.m3u"
                      value={url}
                      onChange={(event) => setUrl(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') submitUrl()
                      }}
                      className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={submitUrl}
                    disabled={isLoading || !url.trim()}
                    className="shrink-0 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                  >
                    {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Load'}
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  The provider must send CORS headers for the playlist to load from a browser.
                </p>
              </section>

              {/* Name */}
              <section>
                <label
                  htmlFor="playlist-name"
                  className="mb-2 block text-sm font-medium text-slate-300"
                >
                  Name
                </label>
                <input
                  id="playlist-name"
                  type="text"
                  placeholder={namePlaceholder}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') submitUrl()
                  }}
                  className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
                />
                <p className="mt-2 text-xs text-slate-500">
                  Optional — it makes the playlist easy to recognise in the manager.
                </p>
              </section>

              {/* Local file */}
              <section>
                <span className="mb-2 block text-sm font-medium text-slate-300">Local file</span>
                <label
                  htmlFor="playlist-file"
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 bg-white/[0.03] px-4 py-6 text-sm text-slate-400 transition-colors duration-200 hover:border-accent/50 hover:bg-accent/5 hover:text-slate-200"
                >
                  <FileUp className="h-5 w-5" />
                  Choose a .m3u file
                  <input
                    id="playlist-file"
                    type="file"
                    accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      if (file) onLoadFile(file)
                      event.target.value = ''
                    }}
                  />
                </label>
              </section>

              {/* Demo + starters */}
              <section>
                <span className="mb-2 block text-sm font-medium text-slate-300">Quick start</span>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={onLoadDemo}
                    disabled={isLoading}
                    className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-left text-sm font-medium text-slate-200 transition-colors duration-200 hover:border-white/20 hover:bg-white/10 disabled:opacity-40"
                  >
                    Load demo playlist
                  </button>
                  {STARTER_PLAYLISTS.map((starter) => (
                    <button
                      key={starter.url}
                      type="button"
                      onClick={() => onLoadUrl(starter.url)}
                      disabled={isLoading}
                      className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-left text-sm text-slate-300 transition-colors duration-200 hover:border-white/20 hover:bg-white/10 hover:text-white disabled:opacity-40"
                    >
                      {starter.label}
                    </button>
                  ))}
                </div>
              </section>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2.5 text-sm text-rose-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          ) : (
            <div
              role="tabpanel"
              id="playlist-panel-manage"
              aria-labelledby="playlist-tab-manage"
              className="space-y-3"
            >
              {playlists.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  No saved playlists yet. Load one from the Load tab.
                </p>
              ) : (
                <ul className="space-y-3">
                  {playlists.map((playlist) => {
                    const isActive = playlist.id === activePlaylistId

                    return (
                      <li
                        key={playlist.id}
                        data-testid="playlist-row"
                        data-playlist-id={playlist.id}
                        className="rounded-lg border border-white/10 bg-white/[0.03] p-3"
                      >
                        <div className="flex items-center gap-2">
                          {renamingId === playlist.id ? (
                            <input
                              data-testid="playlist-rename-input"
                              aria-label={`New name for ${playlist.label}`}
                              type="text"
                              value={renameValue}
                              autoFocus
                              onChange={(event) => setRenameValue(event.target.value)}
                              onBlur={() => commitRename(playlist.id)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') commitRename(playlist.id)
                                if (event.key === 'Escape') setRenamingId(null)
                              }}
                              className="min-w-0 flex-1 rounded-lg border border-accent/60 bg-white/5 px-2 py-1.5 text-sm text-white focus:outline-none"
                            />
                          ) : (
                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-white">
                              {playlist.label}
                            </span>
                          )}

                          {isActive && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-accent/50 bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-white">
                              <Check className="h-2.5 w-2.5 text-accent" aria-hidden="true" />
                              Active
                            </span>
                          )}
                        </div>

                        <p className="mt-0.5 truncate text-xs text-slate-500" title={playlist.url}>
                          {playlist.url}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            data-testid="playlist-load"
                            onClick={() => onLoadUrl(playlist.url, playlist.label)}
                            disabled={isLoading}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-white transition-colors duration-200 hover:bg-accent-hover disabled:opacity-40"
                          >
                            {isLoading ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Link2 className="h-3.5 w-3.5" />
                            )}
                            Load
                          </button>

                          <button
                            type="button"
                            data-testid="playlist-refresh"
                            aria-label={`Refresh ${playlist.label}`}
                            onClick={() => onRefreshPlaylist(playlist.id)}
                            disabled={isLoading}
                            className="icon-btn h-8 w-8"
                          >
                            <RefreshCw className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            aria-label={`Rename ${playlist.label}`}
                            onClick={() => startRename(playlist)}
                            className="icon-btn h-8 w-8"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            aria-label={`Remove ${playlist.label}`}
                            onClick={() => onRemovePlaylist(playlist.id)}
                            className="icon-btn h-8 w-8"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>

                          <select
                            aria-label={`Proxy for ${playlist.label}`}
                            value={playlist.proxyId ?? ''}
                            onChange={(event) =>
                              onChangePlaylistProxy(
                                playlist.id,
                                event.target.value === '' ? null : event.target.value,
                              )
                            }
                            className="ml-auto max-w-[9rem] rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-slate-300 focus:border-accent/60 focus:outline-none"
                          >
                            <option value="">Active proxy</option>
                            {proxyEndpoints.map((endpoint) => (
                              <option key={endpoint.id} value={endpoint.id}>
                                {endpoint.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="mt-2.5">
                          <label
                            htmlFor={`playlist-epg-${playlist.id}`}
                            className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500"
                          >
                            EPG guide URL
                          </label>
                          <input
                            id={`playlist-epg-${playlist.id}`}
                            data-testid="playlist-epg-input"
                            type="url"
                            inputMode="url"
                            placeholder="https://example.com/guide.xml.gz"
                            defaultValue={playlist.epgUrl ?? ''}
                            onBlur={(event) =>
                              onChangePlaylistEpg(playlist.id, event.target.value)
                            }
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                onChangePlaylistEpg(playlist.id, event.currentTarget.value)
                              }
                            }}
                            className="w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-xs text-white placeholder:text-slate-500 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
                          />
                          <p className="mt-1 text-[11px] leading-snug text-slate-500">
                            Optional. Plain XMLTV (<code>.xml</code>) or gzipped (<code>.xml.gz</code>).
                          </p>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default PlaylistLoader
