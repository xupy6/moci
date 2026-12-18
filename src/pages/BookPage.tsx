import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CircleX,
  Layers,
  RotateCw,
  Shuffle,
} from 'lucide-react'
import { BookCover } from '../features/library/BookCover'
import { MissingBook } from '../features/library/MissingBook'
import { SourceNote } from '../features/library/SourceNote'
import { isBookId, ORDER_HINT } from '../features/library/bookOptions'
import { formatCount } from '../lib/date'
import { ORDER_LABEL } from '../lib/shuffle'
import type { Order, Scope } from '../lib/types'
import { useApp } from '../state/AppContext'
import '../styles/library.css'

const ORDER_OPTIONS = [
  { value: 'forward' as const, Icon: ArrowDownAZ },
  { value: 'shuffle' as const, Icon: Shuffle },
  { value: 'frequency' as const, Icon: ArrowDownWideNarrow },
]

export function BookPage() {
  const { bookId } = useParams()
  const navigate = useNavigate()
  const {
    books,
    bookById,
    booksLoading,
    booksError,
    reloadBooks,
    settings,
    prefs,
    bookProgress,
    selectBook,
    setBookPref,
  } = useApp()

  const validId = isBookId(bookId) ? bookId : undefined
  const book = validId ? bookById[validId] : undefined

  if (!book) {
    if (booksLoading) return <BookLoading />
    if (booksError) return <BookLoadError onRetry={reloadBooks} />
    return <MissingBook kind="book" />
  }

  const index = Math.max(
    0,
    books.findIndex((item) => item.id === book.id),
  )
  const pref = prefs[book.id]
  const scope: Scope = pref.scope
  const order: Order = pref.order
  const all = book.counts.all
  const scopeCount = book.counts[scope]
  const progress = bookProgress[book.id]
  const isCurrent = settings.selectedBookId === book.id
  const pct = all > 0 ? Math.min(100, Math.round((progress.studied / all) * 100)) : 0
  const browseHref = `/library/${book.id}/words?scope=${scope}&order=${order}`

  const handleScope = (next: Scope) => {
    if (next !== scope) setBookPref(book.id, { scope: next })
  }

  const handleOrder = (next: Order) => {
    if (next !== order) setBookPref(book.id, { order: next })
  }

  const handleStart = () => {
    selectBook(book.id, { scope, order })
    navigate(`/study?book=${book.id}&scope=${scope}&order=${order}`)
  }

  return (
    <div className="book-page">
      <div className="book-top">
        <Link to="/library" className="lib-back" aria-label="返回词库">
          <ArrowLeft aria-hidden="true" />
          词库
        </Link>
        <span className="book-top-meta serif-num" aria-hidden="true">
          {String(index + 1).padStart(2, '0')} / {String(books.length).padStart(2, '0')}
        </span>
      </div>

      <div className="book-layout">
        <div className="book-main">
          <header className="book-hero">
            <div className="book-hero-main">
              <BookCover book={book} index={index} size="lg" />
              <div className="book-hero-copy">
                <p className="eyebrow">词书</p>
                <h1 className="book-title">{book.fullName}</h1>
                <div className="book-facts">
                  {isCurrent ? (
                    <span className="book-current" data-testid="book-current">
                      <span className="dot" aria-hidden="true" />
                      正在学
                    </span>
                  ) : null}
                  <span className="book-fact">
                    <span className="book-fact-label">精选</span>{' '}
                    <b className="serif-num">{formatCount(book.counts.selected)}</b>
                  </span>
                  <span className="book-fact">
                    <span className="book-fact-label">全部</span>{' '}
                    <b className="serif-num">{formatCount(all)}</b>
                  </span>
                </div>
              </div>
            </div>
          </header>

          <section className="book-progress" aria-label="本书进度">
            <div className="book-progress-head">
              <span className="book-progress-item">
                <span className="book-progress-label">已学</span>
                <b className="serif-num">{progress.studied}</b>
                <span className="book-progress-total">/ {formatCount(all)}</span>
              </span>
              <span className="book-progress-item">
                <span className="book-progress-label">已掌握</span>
                <b className="serif-num">{progress.mastered}</b>
              </span>
            </div>
            <div
              className="book-bar"
              role="progressbar"
              aria-label="本书学习进度"
              aria-valuemin={0}
              aria-valuemax={all}
              aria-valuenow={Math.min(progress.studied, all)}
            >
              <span style={{ width: `${pct}%` }} />
            </div>
          </section>
        </div>

        <aside className="book-config glass-strong" aria-label="学习设置">
          <div className="book-field" role="group" aria-labelledby="book-scope-label">
            <span id="book-scope-label" className="book-field-label">
              词量
            </span>
            <div className="book-options book-options--scope">
              <button
                type="button"
                className={`book-option${scope === 'selected' ? ' is-active' : ''}`}
                aria-pressed={scope === 'selected'}
                data-testid="scope-selected"
                onClick={() => handleScope('selected')}
              >
                <span className="book-option-icon" aria-hidden="true">
                  <Bookmark />
                </span>
                <span className="book-option-copy">
                  <span className="book-option-name">精选</span>
                  <span className="book-option-sub">{formatCount(book.counts.selected)} 词</span>
                </span>
              </button>
              <button
                type="button"
                className={`book-option${scope === 'all' ? ' is-active' : ''}`}
                aria-pressed={scope === 'all'}
                data-testid="scope-all"
                onClick={() => handleScope('all')}
              >
                <span className="book-option-icon" aria-hidden="true">
                  <Layers />
                </span>
                <span className="book-option-copy">
                  <span className="book-option-name">全部</span>
                  <span className="book-option-sub">{formatCount(all)} 词</span>
                </span>
              </button>
            </div>
          </div>

          <div className="book-field" role="group" aria-labelledby="book-order-label">
            <span id="book-order-label" className="book-field-label">
              顺序
            </span>
            <div className="book-options book-options--order">
              {ORDER_OPTIONS.map(({ value, Icon }) => (
                <button
                  key={value}
                  type="button"
                  className={`book-option${order === value ? ' is-active' : ''}`}
                  aria-pressed={order === value}
                  data-testid={`order-${value}`}
                  aria-label={`${ORDER_LABEL[value]}：${ORDER_HINT[value]}`}
                  onClick={() => handleOrder(value)}
                >
                  <span className="book-option-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="book-option-name">{ORDER_LABEL[value]}</span>
                  <span className="book-option-sub">{ORDER_HINT[value]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="book-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block book-start"
              data-testid="book-start"
              onClick={handleStart}
            >
              <span>开始</span>
              <span className="btn-arrow" aria-hidden="true">
                <ArrowRight />
              </span>
            </button>
            <Link to={browseHref} className="btn btn-outline btn-block book-browse" data-testid="book-browse">
              浏览
            </Link>
          </div>
          <span className="sr-only" data-testid="book-scope-count">
            {scopeCount} 词
          </span>
        </aside>
      </div>

      <footer className="book-foot">
        <SourceNote />
      </footer>
    </div>
  )
}

function BookTopBack() {
  return (
    <div className="book-top">
      <Link to="/library" className="lib-back" aria-label="返回词库">
        <ArrowLeft aria-hidden="true" />
        词库
      </Link>
    </div>
  )
}

function BookLoading() {
  return (
    <div className="book-page" aria-busy="true">
      <BookTopBack />
      <div className="book-layout" aria-hidden="true">
        <div className="book-main">
          <div className="book-hero">
            <div className="book-hero-main">
              <span className="skeleton book-skel-cover" />
              <div className="book-hero-copy">
                <span className="skeleton book-skel-kicker" />
                <span className="skeleton book-skel-title" />
                <span className="skeleton book-skel-facts" />
              </div>
            </div>
          </div>
          <span className="skeleton book-skel-progress" />
        </div>
        <span className="skeleton book-skel-config" />
      </div>
      <span className="sr-only" role="status">
        正在加载词书
      </span>
    </div>
  )
}

function BookLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="book-page">
      <BookTopBack />
      <div className="lib-state glass-strong" role="alert">
        <span className="lib-state-art" aria-hidden="true">
          <CircleX />
        </span>
        <h1 className="lib-state-title">词书没有加载出来</h1>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          重新加载
        </button>
      </div>
    </div>
  )
}
