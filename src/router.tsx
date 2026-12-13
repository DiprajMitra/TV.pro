/**
 * A very small path-based router.
 *
 * The app has exactly two routes — the player and the admin dashboard — so a
 * full routing library would be a dependency bought for one conditional. This
 * reads the pathname, listens for changes, and renders the matching screen.
 *
 * It also owns the admin session: the dashboard is gated on a password that
 * comes from the build-time environment, and the session lives in
 * `sessionStorage` so closing the tab signs the admin out.
 */

import { useEffect, useState } from 'react'

/** The path of the admin dashboard. */
export const ADMIN_PATH = '/admin'

/** The sessionStorage key holding the signed-in flag. */
const ADMIN_SESSION_KEY = 'tvpro.admin.session.v1'

/**
 * The password the admin dashboard is unlocked with.
 *
 * It comes from `VITE_ADMIN_PASSWORD`, which Vite inlines at build time. When
 * it is absent the dashboard stays locked — an unset variable must never
 * mean "no password required".
 */
export function adminPassword(): string {
  const value = import.meta.env.VITE_ADMIN_PASSWORD
  return typeof value === 'string' ? value : ''
}

/**
 * Whether an admin password has been configured at all.
 *
 * The dashboard shows a distinct message in this case, because "the password
 * is wrong" and "no password was ever set" need different fixes.
 */
export function hasAdminPassword(): boolean {
  return adminPassword().length > 0
}

/**
 * Whether this browser is currently signed in to the dashboard.
 *
 * The session is a flag, not the password itself — storing the password would
 * put the secret in a place any script on the page can read.
 */
export function isAdminSignedIn(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.sessionStorage.getItem(ADMIN_SESSION_KEY) === '1'
  } catch {
    return false
  }
}

/** Signs the admin in for this tab. */
export function signInAdmin(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, '1')
  } catch {
    // ignore
  }
}

/** Signs the admin out of this tab. */
export function signOutAdmin(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(ADMIN_SESSION_KEY)
  } catch {
    // ignore
  }
}

/**
 * Checks a password against the configured one.
 *
 * A constant-time comparison would be the textbook choice, but the value being
 * compared against is already public — it ships inside the JavaScript bundle —
 * so the comparison here protects nothing that the bundle has not already
 * given away. The real protection for a real deployment is a server-side
 * check; this is a UI gate.
 */
export function checkAdminPassword(candidate: string): boolean {
  const expected = adminPassword()
  if (!expected) return false
  return candidate === expected
}

/** The path the app is currently showing, without the query string. */
export function currentPath(): string {
  if (typeof window === 'undefined') return '/'
  return window.location.pathname
}

/**
 * Tracks the current path, updating it on every navigation.
 *
 * A `popstate` listener covers the back and forward buttons; a patched
 * `pushState` covers in-app navigation, because `pushState` fires no event of
 * its own.
 */
export function usePath(): string {
  const [path, setPath] = useState(currentPath)

  useEffect(() => {
    const update = () => setPath(currentPath())

    window.addEventListener('popstate', update)

    // `pushState` and `replaceState` are wrapped rather than replaced, so the
    // originals keep working — only an extra notification is added.
    const originalPush = window.history.pushState.bind(window.history)
    const originalReplace = window.history.replaceState.bind(window.history)

    window.history.pushState = (...args: Parameters<History['pushState']>) => {
      originalPush(...args)
      update()
    }
    window.history.replaceState = (...args: Parameters<History['replaceState']>) => {
      originalReplace(...args)
      update()
    }

    return () => {
      window.removeEventListener('popstate', update)
      window.history.pushState = originalPush
      window.history.replaceState = originalReplace
    }
  }, [])

  return path
}

/**
 * Navigates to a path without a full page load.
 *
 * An absolute URL is left to the browser — it may point at another origin, and
 * forcing it through the history API would break it.
 */
export function navigate(to: string): void {
  if (typeof window === 'undefined') return

  try {
    const target = new URL(to, window.location.origin)
    if (target.origin !== window.location.origin) {
      window.location.assign(target.toString())
      return
    }
    window.history.pushState({}, '', target.pathname + target.search + target.hash)
    window.dispatchEvent(new PopStateEvent('popstate'))
  } catch {
    window.location.assign(to)
  }
}
