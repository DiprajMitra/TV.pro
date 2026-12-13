import { useCallback, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { AdminPlaylist, AdminProxyMode } from '../../types/admin'
import { ADMIN_PROXY_MODE_LABELS } from '../../types/admin'

interface AdminPlaylistManagerProps {
  playlists: AdminPlaylist[]
  onAdd: (playlist: Omit<AdminPlaylist, 'id' | 'order'>) => void
  onUpdate: (id: string, changes: Partial<Omit<AdminPlaylist, 'id'>>) => void
  onRemove: (id: string) => void
  onMove: (id: string, offset: number) => void
  /**
   * Fetches a playlist and reports how many channels it contains.
   *
   * Returns the channel count on success, or a message describing what went
   * wrong — the caller needs both, so the result is one value rather than a
   * count plus a separate error channel.
   */
  onPreview: (url: string) => Promise<{ count: number } | { error: string }>
  /**
   * Whether the playlists below have reached the shared store.
   *
   * Until they have, they are on this device only — and copy that says
   * otherwise would be a lie the admin has no way to spot.
   */
  published: boolean
}

type EditingId = string | null

/**
 * The playlist tab of the dashboard.
 *
 * Every control writes straight through to the parent, which owns the dataset
 * and persists it — this component holds no copy of the list, so what is on
 * screen is always what is stored.
 */
export function AdminPlaylistManager({
  playlists,
  onAdd,
  onUpdate,
  onRemove,
  onMove,
  onPreview,
  published,
}: AdminPlaylistManagerProps) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [proxyMode, setProxyMode] = useState<AdminProxyMode>('auto')
  const [editingId, setEditingId] = useState<EditingId>(null)
  const [editingName, setEditingName] = useState('')
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ url: string; message: string; ok: boolean } | null>(null)

  const canAdd = name.trim().length > 0 && url.trim().length > 0

  /** Adds the playlist described by the form. */
  const add = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault()
      if (!canAdd) return

      onAdd({ name: name.trim(), url: url.trim(), proxyMode, active: true })
      setName('')
      setUrl('')
      setProxyMode('auto')
    },
    [canAdd, name, url, proxyMode, onAdd],
  )

  /**
   * Runs a parse check on a playlist.
   *
   * The result is shown inline rather than in a modal: the admin wants to know
   * the channel count, not to be taken away from the list to read it.
   */
  const check = useCallback(
    async (playlist: AdminPlaylist) => {
      setCheckingId(playlist.id)
      const result = await onPreview(playlist.url)
      setCheckingId(null)

      if ('error' in result) {
        setPreview({ url: playlist.url, message: result.error, ok: false })
        return
      }

      setPreview({
        url: playlist.url,
        message: `Parsed successfully — ${result.count} channels detected.`,
        ok: true,
      })
      onUpdate(playlist.id, { lastCheckedAt: Date.now(), lastChannelCount: result.count })
    },
    [onPreview, onUpdate],
  )

  /** Starts editing a playlist's name. */
  const startEditing = useCallback((playlist: AdminPlaylist) => {
    setEditingId(playlist.id)
    setEditingName(playlist.name)
  }, [])

  /** Commits the edit. */
  const commitEditing = useCallback(
    (id: string) => {
      const trimmed = editingName.trim()
      if (trimmed) onUpdate(id, { name: trimmed })
      setEditingId(null)
      setEditingName('')
    },
    [editingName, onUpdate],
  )

  return (
    <section className="rounded-2xl border border-white/10 bg-ink-900/40 p-4 sm:p-5">
      <header className="mb-4">
        <h2 className="font-display text-lg tracking-wide text-white">Playlist manager</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          {published
            ? 'Remote M3U playlists published to every visitor of the player.'
            : 'Remote M3U playlists. These are on this device only until you publish them to the shared store.'}
        </p>
      </header>

      {/* Add form */}
      <form
        onSubmit={add}
        data-testid="admin-playlist-form"
        className="mb-5 grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 lg:grid-cols-[1fr_1.6fr_auto_auto]"
      >
        <Field label="Name">
          <input
            id="admin-playlist-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Football"
            className={inputClass}
          />
        </Field>

        <Field label="M3U URL">
          <input
            id="admin-playlist-url"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://example.com/playlist.m3u"
            className={inputClass}
          />
        </Field>

        <Field label="Proxy mode">
          <select
            id="admin-playlist-proxy"
            value={proxyMode}
            onChange={(event) => setProxyMode(event.target.value as AdminProxyMode)}
            className={inputClass}
          >
            {(Object.keys(ADMIN_PROXY_MODE_LABELS) as AdminProxyMode[]).map((mode) => (
              <option key={mode} value={mode}>
                {ADMIN_PROXY_MODE_LABELS[mode]}
              </option>
            ))}
          </select>
        </Field>

        <div className="flex items-end">
          <button
            type="submit"
            disabled={!canAdd}
            data-testid="admin-playlist-add"
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 lg:w-auto"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </div>
      </form>

      {/* The list */}
      {playlists.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">
          No playlists yet. Add one above to publish it to the player.
        </p>
      ) : (
        <ul className="space-y-2" data-testid="admin-playlist-list">
          {playlists.map((playlist, index) => (
            <li
              key={playlist.id}
              data-testid="admin-playlist-row"
              data-playlist-id={playlist.id}
              className="rounded-xl border border-white/10 bg-ink-900/60 p-3"
            >
              <div className="flex flex-wrap items-start gap-3">
                {/* Reorder */}
                <div className="flex flex-col gap-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onMove(playlist.id, -1)}
                    disabled={index === 0}
                    aria-label={`Move ${playlist.name} up`}
                    className="icon-btn h-6 w-6 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMove(playlist.id, 1)}
                    disabled={index === playlists.length - 1}
                    aria-label={`Move ${playlist.name} down`}
                    className="icon-btn h-6 w-6 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Identity */}
                <div className="min-w-0 flex-1">
                  {editingId === playlist.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editingName}
                        onChange={(event) => setEditingName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') commitEditing(playlist.id)
                          if (event.key === 'Escape') setEditingId(null)
                        }}
                        aria-label={`New name for ${playlist.name}`}
                        data-testid="admin-playlist-rename-input"
                        className={inputClass}
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => commitEditing(playlist.id)}
                        aria-label={`Save the new name for ${playlist.name}`}
                        className="icon-btn"
                      >
                        <Check className="h-4 w-4 text-emerald-400" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        aria-label={`Cancel renaming ${playlist.name}`}
                        className="icon-btn"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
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
                  )}

                  <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500" title={playlist.url}>
                    {playlist.url}
                  </p>

                  <p className="mt-1 text-[11px] text-slate-600">
                    {ADMIN_PROXY_MODE_LABELS[playlist.proxyMode]}
                    {playlist.lastChannelCount !== undefined &&
                      ` · ${playlist.lastChannelCount} channels last seen`}
                  </p>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void check(playlist)}
                    disabled={checkingId === playlist.id}
                    data-testid="admin-playlist-preview"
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
                    onClick={() => startEditing(playlist)}
                    aria-label={`Rename ${playlist.name}`}
                    className="icon-btn h-8 w-8"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdate(playlist.id, { active: !playlist.active })}
                    aria-label={playlist.active ? `Hide ${playlist.name}` : `Publish ${playlist.name}`}
                    aria-pressed={playlist.active}
                    title={playlist.active ? 'Hide from the player' : 'Publish to the player'}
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
                    onClick={() => onRemove(playlist.id)}
                    aria-label={`Delete ${playlist.name}`}
                    className="icon-btn h-8 w-8 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {preview && (
        <div
          role="status"
          data-testid="admin-playlist-preview-result"
          className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
            preview.ok
              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/25 bg-rose-500/10 text-rose-200'
          }`}
        >
          {preview.ok ? (
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span className="min-w-0 flex-1">{preview.message}</span>
          <button
            type="button"
            onClick={() => setPreview(null)}
            aria-label="Dismiss the preview result"
            className="shrink-0 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </section>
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

export default AdminPlaylistManager
