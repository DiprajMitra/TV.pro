import { useEffect, useRef, useState } from 'react'
import { AlertCircle, FileUp, Link2, Loader2, Trash2, X } from 'lucide-react'
import type { PlaylistSource, ProxyMode } from '../types'
import { STARTER_PLAYLISTS } from '../data/demoPlaylist'

interface PlaylistLoaderProps {
  open: boolean
  playlists: PlaylistSource[]
  isLoading: boolean
  error: string | null
  proxyMode: ProxyMode
  onProxyModeChange: (mode: ProxyMode) => void
  onClose: () => void
  onLoadUrl: (url: string) => void
  onLoadFile: (file: File) => void
  onLoadDemo: () => void
  onRemovePlaylist: (id: string) => void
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
    description: 'Always route playlist and stream requests through the Worker.',
  },
  {
    value: 'direct',
    label: 'Direct',
    description: 'Never use the proxy. Fails fast on CORS-blocked providers.',
  },
]

export function PlaylistLoader({
  open,
  playlists,
  isLoading,
  error,
  proxyMode,
  onProxyModeChange,
  onClose,
  onLoadUrl,
  onLoadFile,
  onLoadDemo,
  onRemovePlaylist,
}: PlaylistLoaderProps) {
  const [url, setUrl] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  // Move focus into the dialog when it opens, and restore it on close.
  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    inputRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
        return
      }
      // Keep tab focus inside the dialog.
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
  }, [open, onClose])

  if (!open) return null

  const submitUrl = () => {
    const trimmed = url.trim()
    if (!trimmed) return
    onLoadUrl(trimmed)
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
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 id="playlist-dialog-title" className="font-display text-lg text-white">
            Load playlist
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="icon-btn">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="space-y-5 p-5">
          {/* CORS proxy mode */}
          <section className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-medium text-slate-200">CORS proxy</span>
              <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                Worker
              </span>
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
              The Worker adds the CORS headers most IPTV providers omit. <strong>Auto</strong> is
              recommended — it only falls back to the proxy when a direct attempt fails.
            </p>
          </section>

          {/* Remote URL */}
          <section>
            <label htmlFor="playlist-url" className="mb-2 block text-sm font-medium text-slate-300">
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

          {/* Saved playlists */}
          {playlists.length > 0 && (
            <section>
              <span className="mb-2 block text-sm font-medium text-slate-300">Recent playlists</span>
              <ul className="space-y-2">
                {playlists.map((playlist) => (
                  <li
                    key={playlist.id}
                    className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => onLoadUrl(playlist.url)}
                      disabled={isLoading}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate text-sm font-medium text-slate-200">
                        {playlist.label}
                      </span>
                      <span className="block truncate text-xs text-slate-500">{playlist.url}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemovePlaylist(playlist.id)}
                      aria-label={`Remove ${playlist.label}`}
                      className="icon-btn h-8 w-8"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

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
      </div>
    </div>
  )
}

export default PlaylistLoader
