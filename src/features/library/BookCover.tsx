import type { BookMeta } from '../../lib/types'

type CoverSize = 'xs' | 'sm' | 'lg' | 'feature'

interface BookCoverProps {
  book: Pick<BookMeta, 'id' | 'name' | 'code' | 'englishName'>
  index: number
  size?: CoverSize
  className?: string
}

/**
 * Pure-CSS book cover. Decorative: an adjacent heading/card always names the book.
 * The ink/paper colors follow --cover-bg/--cover-fg, so the cover flips in dark mode.
 */
export function BookCover({ book, index, size = 'sm', className = '' }: BookCoverProps) {
  const serial = String(index + 1).padStart(2, '0')
  return (
    <span
      className={`book-cover-wrap book-cover-wrap--${size} ${className}`.trim()}
      aria-hidden="true"
      data-book-cover={book.id}
    >
      <span className="book-cover">
        <span className="book-cover-top">
          <span className="book-cover-no">{serial}</span>
          <span className="book-cover-code">{book.code}</span>
        </span>
        <span className="book-cover-mid">
          <span className="book-cover-name">{book.name}</span>
          <span className="book-cover-en">{book.englishName}</span>
        </span>
        <span className="book-cover-foot">
          <span>Moci</span>
          <span className="book-cover-rule" />
          <span>Library</span>
        </span>
      </span>
    </span>
  )
}
