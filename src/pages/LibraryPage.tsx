import { Link } from 'react-router-dom'
import { ArrowUpRight, CircleX, RotateCw } from 'lucide-react'
import { BookCover } from '../features/library/BookCover'
import { SourceNote } from '../features/library/SourceNote'
import { formatCount } from '../lib/date'
import { useApp } from '../state/AppContext'
import '../styles/library.css'

export function LibraryPage() {
  const { books, booksLoading, booksError, reloadBooks, settings, bookProgress, total } = useApp()

  if (books.length === 0 && booksLoading) return <LibraryLoading />
  if (books.length === 0) return <LibraryError onRetry={reloadBooks} />

  return (
    <section className="lib-page">
      <header className="lib-head">
        <div className="lib-head-copy">
          <p className="eyebrow">Library</p>
          <h1 className="lib-title">{books.length === 5 ? '五本词书' : '词书'}</h1>
          <p className="lib-meta">已学 {formatCount(total.studied)}</p>
        </div>
        <span className="lib-head-num serif-num" aria-hidden="true">
          {String(books.length).padStart(2, '0')}
        </span>
      </header>

      {booksError ? (
        <div className="lib-refresh" role="status">
          <span>刷新失败</span>
          <button type="button" className="lib-refresh-btn" onClick={reloadBooks}>
            <RotateCw aria-hidden="true" />
            重试
          </button>
        </div>
      ) : null}

      <div className="lib-bento">
        {books.map((book, index) => {
          const progress = bookProgress[book.id]
          const isCurrent = settings.selectedBookId === book.id
          const all = book.counts.all
          const pct = all > 0 ? Math.min(100, Math.round((progress.studied / all) * 100)) : 0
          const isFeature = index === 0
          return (
            <Link
              key={book.id}
              to={`/library/${book.id}`}
              className={`lib-card${isFeature ? ' lib-card--feature' : ''}${isCurrent ? ' is-current' : ''}`}
              data-testid={`book-card-${book.id}`}
            >
              <div className="lib-card-cover">
                <BookCover book={book} index={index} size={isFeature ? 'feature' : 'sm'} />
              </div>
              <div className="lib-card-body">
                <div className="lib-card-top">
                  <h2 className="lib-card-name">{book.name}</h2>
                  {isCurrent ? (
                    <span className="lib-card-current" data-testid="book-current">
                      正在学
                    </span>
                  ) : null}
                  <span className="lib-card-arrow" aria-hidden="true">
                    <ArrowUpRight />
                  </span>
                </div>
                <div className="lib-card-counts">
                  <span className="lib-card-count">
                    <span className="lib-card-count-label">精选</span>{' '}
                    <b className="serif-num">{formatCount(book.counts.selected)}</b>
                  </span>
                  <span className="lib-card-count">
                    <span className="lib-card-count-label">全部</span>{' '}
                    <b className="serif-num">{formatCount(all)}</b>
                  </span>
                </div>
                <div className="lib-card-progress">
                  <span className="lib-bar" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                  <span className="lib-card-progress-row">
                    <span>已学 {progress.studied}</span>
                    <span>已掌握 {progress.mastered}</span>
                  </span>
                </div>
                <span className="sr-only">查看词书</span>
              </div>
            </Link>
          )
        })}
      </div>

      <footer className="lib-foot">
        <SourceNote />
      </footer>
    </section>
  )
}

function LibraryLoading() {
  return (
    <section className="lib-page" aria-busy="true">
      <header className="lib-head">
        <div className="lib-head-copy" aria-hidden="true">
          <span className="skeleton lib-skel-kicker" />
          <span className="skeleton lib-skel-title" />
          <span className="skeleton lib-skel-meta" />
        </div>
      </header>
      <div className="lib-bento" aria-hidden="true">
        <div className="skeleton lib-skel-card lib-skel-card--feature" />
        <div className="skeleton lib-skel-card" />
        <div className="skeleton lib-skel-card" />
        <div className="skeleton lib-skel-card" />
        <div className="skeleton lib-skel-card" />
      </div>
      <span className="sr-only" role="status">
        正在加载词库
      </span>
    </section>
  )
}

function LibraryError({ onRetry }: { onRetry: () => void }) {
  return (
    <section className="lib-page">
      <div className="lib-state glass-strong" role="alert">
        <span className="lib-state-art" aria-hidden="true">
          <CircleX />
        </span>
        <h1 className="lib-state-title">词库没有加载出来</h1>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          重新加载
        </button>
      </div>
    </section>
  )
}
