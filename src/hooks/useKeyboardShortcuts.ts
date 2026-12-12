import { useEffect } from 'react'
import type { RefObject } from 'react'

/** The player controls the shortcuts can drive. */
export interface PlayerControls {
  togglePlay: () => void
  toggleMute: () => void
  toggleFullscreen: () => void
}

interface UseKeyboardShortcutsOptions {
  /** Set to false to ignore every shortcut (e.g. while a dialog is open). */
  enabled: boolean
  /** The player's imperative handle. */
  playerRef: RefObject<PlayerControls | null>
  onNextChannel: () => void
  onPreviousChannel: () => void
  onToggleTheater: () => void
  onToggleHelp: () => void
}

/**
 * Whether the event target is somewhere the user is typing.
 *
 * Without this guard, typing "m" or a space in the channel search box would
 * toggle mute or pause playback.
 */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
}

/**
 * Binds global keyboard shortcuts for the player.
 *
 * The handler is attached to `document` rather than to the player so that
 * channel navigation and theater mode — which the App owns — can be driven
 * from the same place as play/pause.
 *
 * Modifier combinations are never intercepted: Ctrl+F, Cmd+T and friends
 * belong to the browser and the OS, and hijacking them is hostile.
 */
export function useKeyboardShortcuts({
  enabled,
  playerRef,
  onNextChannel,
  onPreviousChannel,
  onToggleTheater,
  onToggleHelp,
}: UseKeyboardShortcutsOptions) {
  useEffect(() => {
    if (!enabled) return

    const onKeyDown = (event: KeyboardEvent) => {
      // Browser and OS chords (Cmd+F, Ctrl+T) are never ours to take.
      if (event.ctrlKey || event.metaKey || event.altKey) return

      // The user is typing — leave the keyboard alone.
      if (isTypingTarget(event.target)) return

      const key = event.key.toLowerCase()

      // Holding an arrow would tear down and rebuild the stream on every
      // repeat, so channel navigation only responds to discrete presses.
      if (event.repeat && (key === 'arrowup' || key === 'arrowdown')) return

      switch (key) {
        case ' ':
        case 'spacebar':
          event.preventDefault()
          playerRef.current?.togglePlay()
          break
        case 'm':
          event.preventDefault()
          playerRef.current?.toggleMute()
          break
        case 'f':
          event.preventDefault()
          playerRef.current?.toggleFullscreen()
          break
        case 't':
          event.preventDefault()
          onToggleTheater()
          break
        case '?':
          event.preventDefault()
          onToggleHelp()
          break
        case 'arrowup':
          event.preventDefault()
          onPreviousChannel()
          break
        case 'arrowdown':
          event.preventDefault()
          onNextChannel()
          break
        default:
          break
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [
    enabled,
    playerRef,
    onNextChannel,
    onPreviousChannel,
    onToggleTheater,
    onToggleHelp,
  ])
}
