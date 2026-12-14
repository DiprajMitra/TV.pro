import { Heart, Radio, X } from 'lucide-react'

interface CategoryPillsProps {
  /** The categories offered, in display order. */
  categories: string[]
  /** The category that is selected. Empty means "all of them". */
  active: string
  /** How many channels each category holds, keyed by category. */
  counts: Map<string, number>
  /** Whether the favourites-only filter is on. */
  showFavoritesOnly: boolean
  /** How many favourites the viewer has. */
  favoriteCount: number
  /** Called when a category is picked. */
  onSelect: (category: string) => void
  /** Called when the favourites filter is toggled. */
  onToggleFavorites: () => void
  /** Called when the filters are cleared. */
  onClear: () => void
}

/**
 * The horizontal category strip.
 *
 * The categories are pills rather than a dropdown because the whole point of
 * a sports app is that the viewer lands on the thing they came for in one
 * tap. The strip scrolls horizontally when it does not fit, which is what
 * happens on a phone.
 */
export function CategoryPills({
  categories,
  active,
  counts,
  showFavoritesOnly,
  favoriteCount,
  onSelect,
  onToggleFavorites,
  onClear,
}: CategoryPillsProps) {
  const hasFilter = active !== '' || showFavoritesOnly

  return (
    <div
      data-testid="category-pills"
      className="flex items-center gap-2 overflow-x-auto pb-1"
      style={{ scrollbarWidth: 'none' }}
    >
      {/* Favourites — first, because it is the viewer's own selection. */}
      <button
        type="button"
        onClick={onToggleFavorites}
        aria-pressed={showFavoritesOnly}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ${
          showFavoritesOnly
            ? 'bg-accent/20 text-accent-soft ring-1 ring-inset ring-accent/40'
            : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
        }`}
      >
        <Heart
          className={`h-3 w-3 ${showFavoritesOnly ? 'fill-accent text-accent' : ''}`}
        />
        Favorites
        {favoriteCount > 0 && (
          <span className="text-[10px] opacity-60">{favoriteCount}</span>
        )}
      </button>

      {/* The categories. */}
      {categories.map((category) => {
        const count = counts.get(category) ?? 0
        const isActive = active === category

        return (
          <button
            key={category}
            type="button"
            onClick={() => onSelect(category)}
            aria-pressed={isActive}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ${
              isActive
                ? 'bg-accent/20 text-accent-soft ring-1 ring-inset ring-accent/40'
                : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            {category === 'Featured / Live Matches' && (
              <Radio className="h-3 w-3" aria-hidden="true" />
            )}
            {category}
            <span className="text-[10px] opacity-60">{count}</span>
          </button>
        )
      })}

      {/* Clear — only when there is something to clear. */}
      {hasFilter && (
        <button
          type="button"
          onClick={onClear}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors duration-200 hover:text-white"
        >
          <X className="h-3 w-3" />
          Clear
        </button>
      )}
    </div>
  )
}

export default CategoryPills
