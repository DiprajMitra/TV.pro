import { useEffect, useState } from 'react'

/**
 * The browser's install prompt, once it has been offered.
 *
 * The `beforeinstallprompt` event is only fired by Chromium browsers, and
 * only when the app meets their installability criteria. Safari and Firefox
 * do not fire it at all — there, the app is installed from the browser's own
 * menu, and there is nothing for the app to offer.
 *
 * The event is captured as soon as it arrives and then held, because it may
 * fire long before the viewer is looking at the button — and an event that
 * was not cancelled cannot be replayed.
 */

/** The shape of the event Chromium fires. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export interface InstallPrompt {
  /** True when the browser has offered to install the app. */
  canInstall: boolean
  /** Asks the browser to show its install dialog. */
  install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
}

/**
 * Watches for the browser's install prompt.
 *
 * @returns Whether the app can be installed, and a function that triggers it.
 */
export function useInstallPrompt(): InstallPrompt {
  const [deferredEvent, setDeferredEvent] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      // Without this the browser shows its own mini-infobar, which is a worse
      // version of the button the app offers.
      event.preventDefault()
      setDeferredEvent(event as BeforeInstallPromptEvent)
    }

    const onInstalled = () => {
      // The app is installed — the button has nothing left to do.
      setDeferredEvent(null)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredEvent) return 'unavailable'

    await deferredEvent.prompt()
    const { outcome } = await deferredEvent.userChoice

    // The event cannot be used twice, so it is dropped either way.
    setDeferredEvent(null)

    return outcome
  }

  return { canInstall: deferredEvent !== null, install }
}
