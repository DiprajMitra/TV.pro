import { useCallback, useEffect, useRef, useState } from 'react'
import { KeyRound, Loader2, Lock, ShieldAlert } from 'lucide-react'
import { checkAdminPassword, hasAdminPassword, signInAdmin } from '../../router'

interface AdminLoginProps {
  /** Called when the password is accepted. */
  onAuthenticated: () => void
}

export function AdminLogin({ onAuthenticated }: AdminLoginProps) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)

  // The input takes focus on mount, so the admin can type straight away.
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  /**
   * Checks the password and signs the admin in.
   *
   * The check itself is synchronous — there is nothing to wait for — but it is
   * wrapped in a short delay so a wrong password does not look like the form
   * ignored the keystroke.
   */
  const submit = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault()
      if (submitting) return

      if (!hasAdminPassword()) {
        setError(
          'No admin password is configured. Set VITE_ADMIN_PASSWORD in the environment and rebuild.',
        )
        return
      }

      if (!checkAdminPassword(password)) {
        setError('That password is not correct.')
        return
      }

      setSubmitting(true)
      setError(null)

      window.setTimeout(() => {
        setSubmitting(false)
        signInAdmin()
        onAuthenticated()
      }, 250)
    },
    [submitting, password, onAuthenticated],
  )

  const configured = hasAdminPassword()

  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-950 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-accent shadow-glow">
            <Lock className="h-6 w-6 text-white" />
          </div>
          <h1 className="mt-4 font-display text-2xl tracking-wide text-white">Admin access</h1>
          <p className="mt-1 text-sm text-slate-500">
            This area is restricted. Enter the administrator password to continue.
          </p>
        </div>

        <form
          onSubmit={submit}
          className="rounded-2xl border border-white/10 bg-ink-900/70 p-6 shadow-xl"
        >
          <label
            htmlFor="admin-password"
            className="block text-[10px] font-semibold uppercase tracking-widest text-slate-500"
          >
            Password
          </label>

          <div className="relative mt-2">
            <KeyRound
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              id="admin-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value)
                setError(null)
              }}
              placeholder="••••••••••"
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? 'admin-login-error' : undefined}
              className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-600 transition-colors duration-200 focus:border-accent/60 focus:outline-none"
            />
          </div>

          {error && (
            <p
              id="admin-login-error"
              role="alert"
              className="mt-3 flex items-start gap-2 text-xs text-rose-300"
            >
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          {!configured && (
            <p
              role="status"
              className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              No password is configured for this build. Set{' '}
              <code className="font-mono">VITE_ADMIN_PASSWORD</code> and rebuild.
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !configured}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking…
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" />
                Unlock dashboard
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-[11px] text-slate-600">
          The session ends when this tab is closed.
        </p>
      </div>
    </div>
  )
}

export default AdminLogin
