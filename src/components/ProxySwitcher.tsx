import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Network, Server } from 'lucide-react'
import type { ProxyEndpoint } from '../types'

interface ProxySwitcherProps {
  /** Every configured proxy endpoint, in display order. */
  endpoints: ProxyEndpoint[]
  /** The globally selected endpoint id. */
  activeId: string
  /**
   * The endpoint the current playlist is pinned to.
   *
   * When set, the switcher shows that endpoint as the effective one, since
   * it is the one the current streams actually go through.
   */
  playlistProxyId: string | null
  /** Selects the globally active endpoint. */
  onActiveChange: (id: string) => void
}

/**
 * A dropdown in the top bar for switching between proxy endpoints.
 *
 * The button shows the endpoint currently in use, so the viewer can see
 * where their traffic is going without opening the settings dialog. When the
 * current playlist is pinned to an endpoint, that one is shown instead of
 * the global selection, because it is the one actually in effect.
 */
export function ProxySwitcher({
  endpoints,
  activeId,
  playlistProxyId,
  onActiveChange,
}: ProxySwitcherProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  // Close the menu when the user clicks elsewhere or presses Escape.
  useEffect(() => {
    if (!open) return

    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const pinned = playlistProxyId
    ? endpoints.find((endpoint) => endpoint.id === playlistProxyId)
    : undefined
  const global = endpoints.find((endpoint) => endpoint.id === activeId)
  const effective = pinned ?? global ?? endpoints[0]

  if (!effective) return null

  const select = (id: string) => {
    onActiveChange(id)
    setOpen(false)
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Proxy endpoint: ${effective.label}. Click to change.`}
        title={`Proxy: ${effective.label}`}
        className="relative inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-200 transition-colors duration-200 hover:bg-white/10 hover:text-white"
      >
        <Network className="h-4 w-4 text-accent" />
        <span className="hidden max-w-[8rem] truncate sm:inline">{effective.label}</span>
        {/* The chevron is dropped on the narrowest screens, where the header
            is already crowded. */}
        <ChevronDown
          className={`hidden h-3.5 w-3.5 text-slate-500 transition-transform duration-200 sm:block ${open ? 'rotate-180' : ''}`}
        />
        {pinned && (
          <span
            className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-accent shadow-glow"
            aria-hidden="true"
          />
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Proxy endpoints"
          className="absolute right-0 top-11 z-40 w-60 overflow-hidden rounded-lg border border-white/10 bg-ink-900/95 py-1 shadow-xl backdrop-blur animate-fade-in"
        >
          <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Proxy endpoint
          </p>
          {endpoints.map((endpoint) => {
            const selected = endpoint.id === activeId
            return (
              <button
                key={endpoint.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => select(endpoint.id)}
                className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors duration-150 hover:bg-white/10"
              >
                <span className="mt-0.5 shrink-0">
                  {selected ? (
                    <Check className="h-4 w-4 text-accent" />
                  ) : (
                    <Server className="h-4 w-4 text-slate-500" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-medium ${selected ? 'text-accent' : 'text-slate-200'}`}>
                    {endpoint.label}
                    {endpoint.id === playlistProxyId && (
                      <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        pinned
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                    {endpoint.url}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default ProxySwitcher
