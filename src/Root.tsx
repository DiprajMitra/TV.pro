import { useCallback, useEffect, useMemo, useState } from 'react'
import App from './App'
import AdminDashboard from './components/admin/AdminDashboard'
import AdminLogin from './components/admin/AdminLogin'
import { ADMIN_PATH, isAdminSignedIn, usePath } from './router'
import { loadProxyEndpoints } from './utils/storage'

/**
 * The application root.
 *
 * Two routes, chosen by the pathname:
 *
 * - `/`       — the player
 * - `/admin`  — the admin dashboard, behind a password
 *
 * Nothing on the player screen links to the dashboard; the dashboard is
 * reached by typing the path.
 */
export function Root() {
  const path = usePath()
  const [signedIn, setSignedIn] = useState(() => isAdminSignedIn())

  /**
   * The proxy base the health card probes — the first configured endpoint.
   *
   * Read once: the dashboard does not change the endpoints, and reading
   * storage on every render would be wasteful.
   */
  const proxyBase = useMemo(() => loadProxyEndpoints()[0]?.url ?? '', [])

  const isAdmin = path === ADMIN_PATH || path.startsWith(`${ADMIN_PATH}/`)

  useEffect(() => {
    // A sign-out in another tab should sign this one out too.
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === 'tvpro.admin.session.v1') {
        setSignedIn(isAdminSignedIn())
      }
    }

    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  /** Called once the login screen has accepted the password. */
  const authenticated = useCallback(() => setSignedIn(true), [])

  if (!isAdmin) return <App />

  if (!signedIn) return <AdminLogin onAuthenticated={authenticated} />

  return <AdminDashboard proxyBase={proxyBase} onSignOut={() => setSignedIn(false)} />
}

export default Root
