import { useState } from 'react'
import { Tv } from 'lucide-react'

interface ChannelLogoProps {
  src: string
  name: string
  className?: string
}

/**
 * Channel artwork with a graceful fallback: if the logo fails to load
 * (broken URL, CORS, 404) we render a neutral TV glyph instead.
 */
export function ChannelLogo({ src, name, className = 'h-9 w-9' }: ChannelLogoProps) {
  const [failed, setFailed] = useState(false)

  if (!src || failed) {
    return (
      <div
        className={`flex ${className} shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-ink-700 to-ink-800 text-slate-300 ring-1 ring-inset ring-white/10`}
        aria-hidden="true"
      >
        <Tv className="h-[60%] w-[60%]" strokeWidth={1.75} />
      </div>
    )
  }

  return (
    <div className={`${className} shrink-0 overflow-hidden rounded-md bg-white/5 ring-1 ring-inset ring-white/10`}>
      <img
        src={src}
        alt={`${name} logo`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain p-0.5"
      />
    </div>
  )
}

export default ChannelLogo
