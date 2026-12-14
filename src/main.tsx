import React from 'react'
import ReactDOM from 'react-dom/client'
import Root from './Root'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
)

/**
 * Registers the service worker.
 *
 * It is registered after the app has rendered, so the worker never competes
 * with the first paint for bandwidth — the app is usable before the worker
 * is even installed.
 *
 * A production build only. In development the service worker would serve a
 * stale bundle from the cache and every change would need a manual cache
 * purge to appear.
 */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // The app works perfectly well without it — it only makes the next
      // load faster. A failure here is not worth surfacing to the viewer.
    })
  })
}
