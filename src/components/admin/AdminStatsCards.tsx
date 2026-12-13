import { useEffect, useState } from 'react'
import {
  Activity,
  ExternalLink,
  ListVideo,
  Loader2,
  Radio,
  Tv as TvIcon,
} from 'lucide-react'

interface AdminStatsCardsProps {
  /** How many playlists are published. */
  activePlaylistCount: number
  /** How many playlists exist in total, published or not. */
  totalPlaylistCount: number
  /** How many hand-added streams are published. */
  channelCount: number
  /** How many hand-added streams exist in total, published or not. */
  totalChannelCount: number
  /** The proxy base the health check probes. */
  proxyBase: string
}

type HealthState = 'checking' | 'online' | 'offline'

/**
 * The top row of statistic cards.
 *
 * The proxy health card probes the worker with a HEAD-ish request. A worker
 * that is asleep answers slowly the first time, so the probe is given a
 * generous budget and a failure is reported as "offline" rather than as an
 * error — the admin wants a yes/no answer.
 */
export function AdminStatsCards({
  activePlaylistCount,
  totalPlaylistCount,
  channelCount,
  totalChannelCount,
  proxyBase,
}: AdminStatsCardsProps) {
  const [health, setHealth] = useState<HealthState>('checking')
  const [latency, setLatency] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false

    const probe = async () => {
      setHealth('checking')
      const started = Date.now()

      try {
        // The worker answers 400 for a request without a `url` parameter —
        // that is enough to prove it is alive, so no upstream is contacted.
        const response = await fetch(`${proxyBase.replace(/\/+$/, '')}/?url=`, {
          method: 'GET',
          cache: 'no-store',
        })
        if (cancelled) return

        setLatency(Date.now() - started)
        // 400 means "I am here, but you did not give me a target".
        setHealth(response.status < 500 ? 'online' : 'offline')
      } catch {
        if (!cancelled) setHealth('offline')
      }
    }

    void probe()

    return () => {
      cancelled = true
    }
  }, [proxyBase])

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        icon={<ListVideo className="h-4 w-4" />}
        label="Active playlists"
        value={activePlaylistCount}
        detail={
          totalPlaylistCount === activePlaylistCount
            ? 'all published'
            : `${totalPlaylistCount - activePlaylistCount} hidden`
        }
        testId="stat-playlists"
      />

      <StatCard
        icon={<Radio className="h-4 w-4" />}
        label="Custom channels"
        value={channelCount}
        detail={
          totalChannelCount === channelCount
            ? 'all published'
            : `${totalChannelCount - channelCount} hidden`
        }
        testId="stat-channels"
      />

      <div
        className="rounded-xl border border-white/10 bg-ink-900/60 p-4"
        data-testid="stat-proxy-health"
      >
        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
          <Activity className="h-3.5 w-3.5" />
          Proxy health
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${
              health === 'online'
                ? 'bg-emerald-500'
                : health === 'offline'
                  ? 'bg-rose-500'
                  : 'animate-pulse bg-slate-500'
            }`}
          />
          <span className="text-lg font-semibold text-white">
            {health === 'online' ? 'Online' : health === 'offline' ? 'Offline' : 'Checking…'}
          </span>
          {health === 'checking' && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" />}
        </div>

        <p className="mt-1 truncate font-mono text-[11px] text-slate-500" title={proxyBase}>
          {proxyBase}
        </p>
        {latency !== null && health === 'online' && (
          <p className="mt-0.5 text-[11px] text-slate-600">{latency}ms</p>
        )}
      </div>

      <div className="rounded-xl border border-white/10 bg-ink-900/60 p-4">
        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
          <TvIcon className="h-3.5 w-3.5" />
          Player
        </div>

        <a
          href="/"
          target="_blank"
          rel="noreferrer"
          data-testid="open-live-player"
          className="mt-2 inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white shadow-glow transition-all duration-200 hover:bg-accent-hover active:scale-95"
        >
          Open live player
          <ExternalLink className="h-3.5 w-3.5" />
        </a>

        <p className="mt-1.5 text-[11px] text-slate-600">Opens in a new tab</p>
      </div>
    </div>
  )
}

interface StatCardProps {
  icon: React.ReactNode
  label: string
  value: number
  detail: string
  testId: string
}

function StatCard({ icon, label, value, detail, testId }: StatCardProps) {
  return (
    <div className="rounded-xl border border-white/10 bg-ink-900/60 p-4" data-testid={testId}>
      <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
        <span className="text-accent">{icon}</span>
        {label}
      </div>
      <p className="mt-2 text-2xl font-semibold text-white">{value}</p>
      <p className="mt-0.5 text-[11px] text-slate-600">{detail}</p>
    </div>
  )
}

export default AdminStatsCards
