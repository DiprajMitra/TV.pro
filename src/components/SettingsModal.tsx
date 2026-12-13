import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Network, Pencil, Plus, Server, Trash2, X } from 'lucide-react'
import type { ProxyEndpoint } from '../types'
import { normalizeBase } from '../utils/proxy'

interface SettingsModalProps {
  open: boolean
  /** Every configured proxy endpoint, in display order. */
  endpoints: ProxyEndpoint[]
  /** The globally selected endpoint id. */
  activeId: string
  /** The endpoint the current playlist is pinned to, or null when it follows the global selection. */
  playlistProxyId: string | null
  onClose: () => void
  /** Replaces the endpoint list and persists it. */
  onEndpointsChange: (endpoints: ProxyEndpoint[]) => void
  /** Selects the globally active endpoint. */
  onActiveChange: (id: string) => void
  /** Pins the current playlist to an endpoint, or clears the pin with null. */
  onPlaylistProxyChange: (id: string | null) => void
}

/** The endpoint being edited, plus the draft values of its form. */
interface EndpointDraft {
  id: string
  label: string
  url: string
  description: string
}

/** Turns an endpoint into an editable draft. */
function toDraft(endpoint: ProxyEndpoint): EndpointDraft {
  return {
    id: endpoint.id,
    label: endpoint.label,
    url: endpoint.url,
    description: endpoint.description,
  }
}

/** An empty draft for a brand new endpoint. */
function emptyDraft(): EndpointDraft {
  return { id: '', label: '', url: '', description: '' }
}

/**
 * The settings modal.
 *
 * Owns the proxy endpoint list: adding, editing, removing, choosing the
 * globally active one, and pinning the playlist on screen to an endpoint.
 *
 * The saved playlists live in the playlist manager, not here — one place
 * owns each entity, so there is never a second copy of the same list.
 *
 * Changes are applied immediately rather than behind a save button, because
 * the user needs to see which endpoint a stream actually goes through.
 */
export function SettingsModal({
  open,
  endpoints,
  activeId,
  playlistProxyId,
  onClose,
  onEndpointsChange,
  onActiveChange,
  onPlaylistProxyChange,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<EndpointDraft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLInputElement>(null)

  // Move focus into the dialog when it opens, and restore it on close.
  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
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
  }, [open, onClose])

  // Clear the form when the modal is reopened, so a half-finished edit does
  // not greet the user on their next visit.
  useEffect(() => {
    if (!open) {
      setDraft(null)
      setError(null)
    }
  }, [open])

  /** The endpoint the current playlist resolves to, and where it comes from. */
  const playlistResolution = useMemo(() => {
    if (playlistProxyId) {
      const pinned = endpoints.find((endpoint) => endpoint.id === playlistProxyId)
      if (pinned) return { endpoint: pinned, pinned: true }
    }
    const global = endpoints.find((endpoint) => endpoint.id === activeId)
    return { endpoint: global ?? endpoints[0], pinned: false }
  }, [endpoints, activeId, playlistProxyId])

  if (!open) return null

  const startEdit = (endpoint: ProxyEndpoint) => {
    setError(null)
    setDraft(toDraft(endpoint))
    // The label field is the first thing the user wants to touch.
    window.requestAnimationFrame(() => labelRef.current?.focus())
  }

  const startAdd = () => {
    setError(null)
    setDraft(emptyDraft())
    window.requestAnimationFrame(() => labelRef.current?.focus())
  }

  const cancelEdit = () => {
    setDraft(null)
    setError(null)
  }

  /**
   * Validates the draft and folds it into the endpoint list.
   *
   * A new endpoint gets a generated id, so two endpoints may share a label
   * without colliding.
   */
  const commitDraft = () => {
    if (!draft) return

    const label = draft.label.trim()
    const url = draft.url.trim()
    const description = draft.description.trim()

    if (!label) {
      setError('Give the endpoint a name.')
      return
    }

    if (!url) {
      setError('Enter the proxy URL.')
      return
    }

    const normalized = normalizeBase(url)
    if (!normalized) {
      setError('That is not a valid http(s) URL.')
      return
    }

    if (draft.id) {
      // Editing an existing endpoint: replace it in place.
      onEndpointsChange(
        endpoints.map((endpoint) =>
          endpoint.id === draft.id
            ? { ...endpoint, label, url: normalized, description }
            : endpoint,
        ),
      )
    } else {
      // Adding a new endpoint: append it and select it, so the user can see
      // it take effect straight away.
      const id = `proxy-${Date.now().toString(36)}`
      onEndpointsChange([...endpoints, { id, label, url: normalized, description }])
      onActiveChange(id)
    }

    setDraft(null)
    setError(null)
  }

  /**
   * Removes an endpoint.
   *
   * The last one cannot be removed — the app always needs at least one
   * endpoint to route through.
   */
  const removeEndpoint = (id: string) => {
    if (endpoints.length <= 1) return

    const remaining = endpoints.filter((endpoint) => endpoint.id !== id)
    onEndpointsChange(remaining)

    // The selection must not point at a endpoint that no longer exists.
    if (activeId === id) onActiveChange(remaining[0].id)
    if (playlistProxyId === id) onPlaylistProxyChange(null)
    if (draft?.id === id) setDraft(null)
  }

  /** The endpoint options shared by the playlist and endpoint pickers. */
  const endpointOptions = endpoints.map((endpoint) => (
    <option key={endpoint.id} value={endpoint.id}>
      {endpoint.label}
    </option>
  ))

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
        aria-labelledby="settings-dialog-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-ink-900 shadow-2xl"
      >
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-ink-900 px-5 py-4">
          <h2 id="settings-dialog-title" className="flex items-center gap-2 font-display text-lg text-white">
            <Network className="h-5 w-5 text-accent" />
            Settings
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="icon-btn">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="space-y-6 p-5">
          {/* ---------------------------------------------------------- */}
          {/* The active endpoint                                        */}
          {/* ---------------------------------------------------------- */}
          <section className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <span className="mb-2 block text-sm font-medium text-slate-200">Active proxy</span>
            <div
              role="radiogroup"
              aria-label="Active proxy endpoint"
              className="grid gap-1.5 sm:grid-cols-2"
            >
              {endpoints.map((endpoint) => {
                const selected = endpoint.id === activeId
                return (
                  <button
                    key={endpoint.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onActiveChange(endpoint.id)}
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors duration-200 ${
                      selected
                        ? 'border-accent/60 bg-accent/15 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/20 hover:bg-white/[0.07]'
                    }`}
                  >
                    <span className="mt-0.5 shrink-0">
                      {selected ? (
                        <Check className="h-4 w-4 text-accent" />
                      ) : (
                        <Server className="h-4 w-4 text-slate-500" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{endpoint.label}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                        {endpoint.url}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Requests are routed through the selected endpoint. The quick switcher in the top bar
              changes it without opening this dialog.
            </p>
          </section>

          {/* ---------------------------------------------------------- */}
          {/* The endpoint list                                          */}
          {/* ---------------------------------------------------------- */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-300">Proxy endpoints</span>
              <button
                type="button"
                onClick={startAdd}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors duration-200 hover:border-accent/50 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>

            <ul className="space-y-2">
              {endpoints.map((endpoint) => (
                <li
                  key={endpoint.id}
                  className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-slate-200">
                        {endpoint.label}
                      </span>
                      {endpoint.id === activeId && (
                        <span className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                          Active
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">{endpoint.url}</span>
                    {endpoint.description && (
                      <span className="mt-0.5 block truncate text-[11px] text-slate-600">
                        {endpoint.description}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => startEdit(endpoint)}
                    aria-label={`Edit ${endpoint.label}`}
                    className="icon-btn h-8 w-8 shrink-0"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeEndpoint(endpoint.id)}
                    aria-label={`Remove ${endpoint.label}`}
                    // The last endpoint cannot be removed — the app always
                    // needs somewhere to route through.
                    disabled={endpoints.length <= 1}
                    className="icon-btn h-8 w-8 shrink-0 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {/* ---------------------------------------------------------- */}
          {/* The add / edit form                                        */}
          {/* ---------------------------------------------------------- */}
          {draft && (
            <section className="rounded-lg border border-accent/30 bg-accent/5 p-3">
              <span className="mb-3 block text-sm font-medium text-white">
                {draft.id ? 'Edit endpoint' : 'New endpoint'}
              </span>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="proxy-label"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Name
                  </label>
                  <input
                    ref={labelRef}
                    id="proxy-label"
                    type="text"
                    placeholder="Cloud Proxy"
                    value={draft.label}
                    onChange={(event) => setDraft({ ...draft, label: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitDraft()
                    }}
                    className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="proxy-url" className="mb-1.5 block text-xs font-medium text-slate-300">
                    Proxy URL
                  </label>
                  <input
                    id="proxy-url"
                    type="url"
                    inputMode="url"
                    placeholder="https://example.workers.dev"
                    value={draft.url}
                    onChange={(event) => setDraft({ ...draft, url: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitDraft()
                    }}
                    className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
                  />
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                    The target is appended as a <code className="text-slate-400">?url=</code> query
                    parameter, so enter the proxy's root URL.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="proxy-description"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Note <span className="text-slate-500">(optional)</span>
                  </label>
                  <input
                    id="proxy-description"
                    type="text"
                    placeholder="Deployed Cloudflare Worker"
                    value={draft.description}
                    onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitDraft()
                    }}
                    className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
                  />
                </div>
              </div>

              {error && (
                <p role="alert" className="mt-3 text-xs font-medium text-rose-300">
                  {error}
                </p>
              )}

              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-300 transition-colors duration-200 hover:border-white/30 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={commitDraft}
                  className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95"
                >
                  {draft.id ? 'Save' : 'Add endpoint'}
                </button>
              </div>
            </section>
          )}

          {/* ---------------------------------------------------------- */}
          {/* The per-playlist assignment                                */}
          {/* ---------------------------------------------------------- */}
          <section>
            <span className="mb-2 block text-sm font-medium text-slate-300">
              Proxy for the current playlist
            </span>

            <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
              <label htmlFor="playlist-proxy" className="mb-1.5 block text-xs text-slate-400">
                {playlistResolution.endpoint
                  ? `Currently using ${playlistResolution.endpoint.label}`
                  : 'No endpoint configured'}
                {playlistResolution.pinned ? ' (pinned to this playlist)' : ' (the global selection)'}
              </label>
              <select
                id="playlist-proxy"
                value={playlistProxyId ?? ''}
                onChange={(event) => onPlaylistProxyChange(event.target.value || null)}
                className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white transition-colors duration-200 focus:border-accent/60 focus:outline-none"
              >
                <option value="">Use the active proxy ({endpoints.find((e) => e.id === activeId)?.label ?? 'none'})</option>
                {endpointOptions}
              </select>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                Pin this playlist to a specific endpoint — useful when one provider needs the cloud
                proxy and another only works through the local one.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

export default SettingsModal
