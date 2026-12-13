import { useCallback, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  EyeOff,
  Pencil,
  Play,
  Pin,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import type { AdminChannel } from '../../types/admin'

interface AdminChannelManagerProps {
  channels: AdminChannel[]
  onAdd: (channel: Omit<AdminChannel, 'id' | 'order'>) => void
  onUpdate: (id: string, changes: Partial<Omit<AdminChannel, 'id'>>) => void
  onRemove: (id: string) => void
  onMove: (id: string, offset: number) => void
  /** Opens the HLS preview modal for a stream. */
  onTest: (channel: AdminChannel) => void
}

type EditingId = string | null

/**
 * The single-stream tab of the dashboard.
 *
 * This is where a live match goes: one `.m3u8` link, a title, and a category.
 * The stream is pinned to the top of the player's channel list by default,
 * because a match that is on now is worth more than a catalogue entry.
 */
export function AdminChannelManager({
  channels,
  onAdd,
  onUpdate,
  onRemove,
  onMove,
  onTest,
}: AdminChannelManagerProps) {
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [category, setCategory] = useState('')
  const [logo, setLogo] = useState('')
  const [featured, setFeatured] = useState(true)
  const [editingId, setEditingId] = useState<EditingId>(null)
  const [draft, setDraft] = useState({ title: '', url: '', category: '', logo: '' })

  const canAdd = title.trim().length > 0 && url.trim().length > 0

  /** Adds the stream described by the form. */
  const add = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault()
      if (!canAdd) return

      onAdd({
        title: title.trim(),
        url: url.trim(),
        category: category.trim() || 'Featured',
        logo: logo.trim(),
        featured,
      })

      setTitle('')
      setUrl('')
      setCategory('')
      setLogo('')
      setFeatured(true)
    },
    [canAdd, title, url, category, logo, featured, onAdd],
  )

  /** Starts editing a stream. */
  const startEditing = useCallback((channel: AdminChannel) => {
    setEditingId(channel.id)
    setDraft({
      title: channel.title,
      url: channel.url,
      category: channel.category,
      logo: channel.logo,
    })
  }, [])

  /** Commits the edit. */
  const commitEditing = useCallback(
    (id: string) => {
      const title = draft.title.trim()
      if (title) {
        const url = draft.url.trim()
        const category = draft.category.trim()
        onUpdate(id, {
          title,
          logo: draft.logo.trim(),
          // An empty field leaves the existing value alone rather than
          // clearing it — the URL and the category are both required for the
          // stream to be usable.
          ...(url ? { url } : {}),
          ...(category ? { category } : {}),
        })
      }
      setEditingId(null)
    },
    [draft, onUpdate],
  )

  return (
    <section className="rounded-2xl border border-white/10 bg-ink-900/40 p-4 sm:p-5">
      <header className="mb-4">
        <h2 className="font-display text-lg tracking-wide text-white">Single streams &amp; match links</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Standalone live streams — a match, a channel with no playlist. Featured ones are pinned
          to the top of the player.
        </p>
      </header>

      <form
        onSubmit={add}
        data-testid="admin-channel-form"
        className="mb-5 grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 lg:grid-cols-[1fr_1.6fr_1fr_1fr_auto]"
      >
        <Field label="Title">
          <input
            id="admin-channel-title"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Arsenal vs Chelsea"
            className={inputClass}
          />
        </Field>

        <Field label="Stream URL">
          <input
            id="admin-channel-url"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://example.com/live/stream.m3u8"
            className={inputClass}
          />
        </Field>

        <Field label="Category">
          <input
            id="admin-channel-category"
            type="text"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            placeholder="Football"
            className={inputClass}
          />
        </Field>

        <Field label="Logo URL">
          <input
            id="admin-channel-logo"
            type="url"
            value={logo}
            onChange={(event) => setLogo(event.target.value)}
            placeholder="https://…/logo.png"
            className={inputClass}
          />
        </Field>

        <div className="flex flex-col items-end justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-300">
            <input
              id="admin-channel-featured"
              type="checkbox"
              checked={featured}
              onChange={(event) => setFeatured(event.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-white/5 text-accent focus:ring-accent"
            />
            Pin to top
          </label>

          <button
            type="submit"
            disabled={!canAdd}
            data-testid="admin-channel-add"
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 lg:w-auto"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </div>
      </form>

      {channels.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">
          No custom streams yet. Add a match link above.
        </p>
      ) : (
        <ul className="space-y-2" data-testid="admin-channel-list">
          {channels.map((channel, index) => (
            <li
              key={channel.id}
              data-testid="admin-channel-row"
              data-channel-id={channel.id}
              className="rounded-xl border border-white/10 bg-ink-900/60 p-3"
            >
              {editingId === channel.id ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
                    aria-label={`New title for ${channel.title}`}
                    data-testid="admin-channel-edit-title"
                    className={inputClass}
                    autoFocus
                  />
                  <input
                    type="url"
                    value={draft.url}
                    onChange={(event) => setDraft((current) => ({ ...current, url: event.target.value }))}
                    aria-label={`New URL for ${channel.title}`}
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={draft.category}
                    onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))}
                    aria-label={`New category for ${channel.title}`}
                    className={inputClass}
                  />
                  <input
                    type="url"
                    value={draft.logo}
                    onChange={(event) => setDraft((current) => ({ ...current, logo: event.target.value }))}
                    aria-label={`New logo URL for ${channel.title}`}
                    className={inputClass}
                  />
                  <div className="flex gap-2 sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => commitEditing(channel.id)}
                      data-testid="admin-channel-edit-save"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-colors duration-200 hover:bg-emerald-500/25"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 transition-colors duration-200 hover:bg-white/10"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-start gap-3">
                  <div className="flex flex-col gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onMove(channel.id, -1)}
                      disabled={index === 0}
                      aria-label={`Move ${channel.title} up`}
                      className="icon-btn h-6 w-6 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMove(channel.id, 1)}
                      disabled={index === channels.length - 1}
                      aria-label={`Move ${channel.title} down`}
                      className="icon-btn h-6 w-6 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-white">{channel.title}</p>
                      {channel.featured && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-soft">
                          <Pin className="h-2.5 w-2.5" />
                          Featured
                        </span>
                      )}
                      {channel.category && (
                        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                          {channel.category}
                        </span>
                      )}
                    </div>

                    <p
                      className="mt-0.5 truncate font-mono text-[11px] text-slate-500"
                      title={channel.url}
                    >
                      {channel.url}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onTest(channel)}
                      data-testid="admin-channel-test"
                      aria-label={`Test ${channel.title}`}
                      title="Play this stream in a preview"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors duration-200 hover:bg-white/10 hover:text-white"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Test
                    </button>

                    <button
                      type="button"
                      onClick={() => startEditing(channel)}
                      aria-label={`Edit ${channel.title}`}
                      className="icon-btn h-8 w-8"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onUpdate(channel.id, { featured: !channel.featured })}
                      aria-label={
                        channel.featured ? `Unpin ${channel.title}` : `Pin ${channel.title}`
                      }
                      aria-pressed={channel.featured}
                      title={channel.featured ? 'Unpin from the top of the player' : 'Pin to the top of the player'}
                      className={`icon-btn h-8 w-8 ${channel.featured ? 'text-accent' : ''}`}
                    >
                      {channel.featured ? (
                        <Pin className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemove(channel.id)}
                      aria-label={`Delete ${channel.title}`}
                      className="icon-btn h-8 w-8 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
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

export default AdminChannelManager
