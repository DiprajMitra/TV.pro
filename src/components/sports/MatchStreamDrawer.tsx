import { useEffect, useMemo } from 'react'
import { Radio, Server, Tv, X } from 'lucide-react'
import type { Channel } from '../../types'
import type { FeaturedMatchLink, SportsMatch } from '../../types/sports'
import { formatKickoffLong, channelCarries } from '../../utils/sportsFormat'
import { channelCompetition } from '../../utils/channelSort'
import { competitionForEspnSlug } from '../../utils/competitions'
import ChannelLogo from '../ChannelLogo'

interface MatchStreamDrawerProps {
  /** The match whose streams are being offered. Null when the drawer is closed. */
  match: SportsMatch | null
  /** The servers the admin attached to this match. */
  servers: FeaturedMatchLink[]
  /**
   * The sports channels the viewer can fall back to.
   *
   * These are shown when the admin has attached no servers to the match, or
   * when they asked for the whole lineup to appear on the cards.
   */
  fallbackChannels: Channel[]
  /** Whether the fallback channels are shown alongside the servers. */
  showAllChannels: boolean
  /** The id of the channel currently playing. */
  activeChannelId: string | null
  /** Called when a server is picked. */
  onSelectServer: (server: FeaturedMatchLink) => void
  /** Called when a fallback channel is picked. */
  onSelectChannel: (channel: Channel) => void
  /** Called when the drawer closes. */
  onClose: () => void
}

/**
 * The stream selector for one match.
 *
 * It opens over the player and offers the servers the admin attached to the
 * match — "Server 1 - HD", "Server 2 - BDIX" — and, beneath them, the whole
 * sports lineup so the viewer can always find something to watch.
 *
 * It is a drawer rather than a separate page because the match is being
 * watched from the hub: the viewer wants to pick a server and get back to
 * the cards, not to be taken somewhere else.
 */
export function MatchStreamDrawer({
  match,
  servers,
  fallbackChannels,
  showAllChannels,
  activeChannelId,
  onSelectServer,
  onSelectChannel,
  onClose,
}: MatchStreamDrawerProps) {
  // Escape closes the drawer, and the page behind it does not scroll.
  useEffect(() => {
    if (!match) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [match, onClose])

  /**
   * The channels shown beneath the servers.
   *
   * They are filtered by the match's own competition when the channels say
   * which competition they carry, so a Premier League match offers the
   * Premier League channels first — but every sports channel stays
   * available, because the tags are a guide rather than a rule.
   *
   * Both sides are compared on the canonical competition key rather than on
   * their text, so a channel the admin tagged "Premier League" and a match
   * the feed calls "English Premier League" are recognised as the same
   * competition.
   *
   * A channel counts as carrying the competition when the competition is
   * anywhere in its list, not only when it is the channel's own. The
   * Premier League in the Arab world is on beIN Sports 1, 2, 4 and 5 at
   * once, so a beIN Sports 2 channel is offered for a Premier League match
   * and for a La Liga match alike.
   */
  const channels = useMemo(() => {
    if (!match) return []

    const competition = competitionForEspnSlug(match.league.slug)
    const matching = fallbackChannels
      .filter((channel) => channelCarries(channel, competition))
      // The channel whose own competition this is comes before the ones that
      // merely carry it alongside another competition.
      .sort((a, b) => {
        const aOwn = channelCompetition(a) === competition ? 0 : 1
        const bOwn = channelCompetition(b) === competition ? 0 : 1

        if (aOwn !== bOwn) return aOwn - bOwn
        return a.name.localeCompare(b.name)
      })
    const rest = fallbackChannels.filter(
      (channel) => !channelCarries(channel, competition),
    )

    return [...matching, ...rest]
  }, [fallbackChannels, match])

  if (!match) return null

  const title = `${match.homeTeam.name} vs ${match.awayTeam.name}`

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Streams for ${title}`}
      data-testid="match-stream-drawer"
      onClick={(event) => {
        // A click on the backdrop closes the drawer; a click inside does not.
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-white/10 bg-ink-900 p-4 shadow-2xl sm:rounded-2xl sm:p-5">
        {/* Header */}
        <header className="mb-4 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {match.league.shortName} · {formatKickoffLong(match.kickoffTime)}
            </p>
            <h2 className="mt-0.5 truncate font-display text-lg tracking-wide text-white">
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close the stream selector"
            className="icon-btn shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {/* The servers attached to this match */}
        <section className="mb-4">
          <h3 className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            <Server className="h-3 w-3" />
            Match servers
          </h3>

          {servers.length === 0 ? (
            <p className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-slate-500">
              No servers have been attached to this match yet. Pick a sports channel below
              instead.
            </p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {servers.map((server) => (
                <li key={server.id}>
                  <button
                    type="button"
                    onClick={() => onSelectServer(server)}
                    data-testid="match-server-button"
                    aria-label={`Play ${server.label}`}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-ink-800/70 px-3 py-2.5 text-left transition-colors duration-200 hover:border-accent/50 hover:bg-ink-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent-soft">
                      <Radio className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-white">
                        {server.label}
                      </span>
                      <span className="block truncate font-mono text-[10px] text-slate-500">
                        {server.url}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* The sports lineup */}
        {showAllChannels && (
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              <Tv className="h-3 w-3" />
              Sports channels
              <span className="text-slate-600">{channels.length}</span>
            </h3>

            {channels.length === 0 ? (
              <p className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-slate-500">
                No sports channels have been published yet.
              </p>
            ) : (
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {channels.map((channel) => {
                  const isActive = channel.id === activeChannelId

                  return (
                    <li key={channel.id}>
                      <button
                        type="button"
                        onClick={() => onSelectChannel(channel)}
                        data-testid="match-channel-button"
                        aria-pressed={isActive}
                        className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                          isActive
                            ? 'border-accent/50 bg-accent/10'
                            : 'border-white/5 bg-white/[0.03] hover:border-white/15 hover:bg-white/[0.06]'
                        }`}
                      >
                        <ChannelLogo
                          src={channel.logo}
                          name={channel.name}
                          className="h-7 w-7 rounded-md"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-white">
                            {channel.name}
                          </span>
                          {channel.attributes['sports-league'] && (
                            <span className="block truncate text-[10px] text-slate-500">
                              {channel.attributes['sports-league']}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

export default MatchStreamDrawer
