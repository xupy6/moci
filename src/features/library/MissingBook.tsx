import { Link } from 'react-router-dom'
import { ArrowLeft, BookX } from 'lucide-react'

interface MissingBookProps {
  kind?: 'book' | 'wordlist'
}

/** Shared empty state for /library/:id and /library/:id/words with an unknown book. */
export function MissingBook({ kind = 'book' }: MissingBookProps) {
  const isWordList = kind === 'wordlist'
  return (
    <section className="lib-state lib-state--missing" data-testid="missing-book" aria-labelledby="missing-book-title">
      <span className="lib-state-ghost serif-num" aria-hidden="true">
        404
      </span>
      <span className="lib-state-art" aria-hidden="true">
        <BookX />
      </span>
      <h1 id="missing-book-title" className="lib-state-title">
        {isWordList ? '这张词表不在这里' : '这本词书不在这里'}
      </h1>
      <Link className="btn btn-primary" to="/library">
        <ArrowLeft aria-hidden="true" />
        回词库
      </Link>
    </section>
  )
}
