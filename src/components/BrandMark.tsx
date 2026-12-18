interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg'
  withName?: boolean
  className?: string
}

/** The wordmark: a serif italic "m" tile, occasionally paired with 墨词 / MOCI. */
export function BrandMark({ size = 'md', withName = false, className = '' }: BrandMarkProps) {
  return (
    <span className={`brandmark brandmark-${size} ${className}`.trim()}>
      <span className="brandmark-tile" aria-hidden="true">
        m
      </span>
      {withName ? (
        <span className="brandmark-word">
          <span className="brandmark-cn">墨词</span>
          <span className="brandmark-en">MOCI</span>
        </span>
      ) : (
        <span className="sr-only">墨词 Moci</span>
      )}
    </span>
  )
}
