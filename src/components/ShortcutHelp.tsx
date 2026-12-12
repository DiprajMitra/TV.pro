import { useEffect, useRef } from 'react'
import { Keyboard, X } from 'lucide-react'

interface ShortcutHelpProps {
  open: boolean
  onClose: () => void
}

interface Shortcut {
  /** The key as it appears on the keyboard. */
  keys: string[]
  description: string
}

const SHORTCUTS: Shortcut[] = [
  { keys: ['Space'], description: 'Play or pause' },
  { keys: ['M'], description: 'Mute or unmute' },
  { keys: ['F'], description: 'Enter or exit fullscreen' },
  { keys: ['T'], description: 'Toggle theater mode' },
  { keys: ['↑'], description: 'Previous channel' },
  { keys: ['↓'], description: 'Next channel' },
  { keys: ['?'], description: 'Show this list' },
  { keys: ['Esc'], description: 'Close a dialog' },
]

/**
 * A cheat sheet for the keyboard shortcuts.
 *
 * Shortcuts are invisible until you know them, so the app needs a way to
 * surface them — a header button and the `?` key both open this.
 */
export function ShortcutHelp({ open, onClose }: ShortcutHelpProps) {
  const dialogRef = useRef<HTMLDivElement>(null)

  // Close on Escape and keep tab focus inside the dialog, mirroring the
  // playlist loader.
  useEffect(() => {
    if (!open) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
        return
      }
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
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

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
        aria-labelledby="shortcut-dialog-title"
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 id="shortcut-dialog-title" className="flex items-center gap-2 font-display text-lg text-white">
            <Keyboard className="h-5 w-5 text-accent" />
            Keyboard shortcuts
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="icon-btn">
            <X className="h-5 w-5" />
          </button>
        </header>

        <ul className="divide-y divide-white/5 p-2">
          {SHORTCUTS.map((shortcut) => (
            <li key={shortcut.description} className="flex items-center justify-between gap-4 px-3 py-2.5">
              <span className="text-sm text-slate-300">{shortcut.description}</span>
              <span className="flex shrink-0 items-center gap-1">
                {shortcut.keys.map((key) => (
                  <kbd
                    key={key}
                    className="min-w-7 rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-center font-sans text-[11px] font-semibold text-slate-200"
                  >
                    {key}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export default ShortcutHelp
