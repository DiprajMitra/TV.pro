/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * The password that unlocks the admin dashboard at `/admin`.
   *
   * It is inlined into the bundle at build time, so it is a UI gate rather
   * than a secret. When it is absent the dashboard stays locked.
   */
  readonly VITE_ADMIN_PASSWORD?: string
  /**
   * The base URL of the worker that holds the shared store.
   *
   * When it is set, every visitor of the player reads the curated dataset
   * from that worker, so a list published in the dashboard reaches every
   * device. When it is absent, the endpoint configured in the dashboard is
   * used instead.
   */
  readonly VITE_ADMIN_SYNC_ENDPOINT?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
