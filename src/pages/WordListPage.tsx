import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowUp, CircleX, RotateCw, Search, SearchX, Sparkles, X } from 'lucide-react'
import { useAIWord } from '../features/ai/AIWordProvider'
import { MissingBook } from '../features/library/MissingBook'
import { isBookId, ORDER_HINT, parseOrder, parseScope } from '../features/library/bookOptions'
import { useBookData } from '../hooks/useBookData'
import { formatCount } from '../lib/date'
import { progressKey } from '../lib/progress'
import { buildStudyList, ORDER_LABEL } from '../lib/shuffle'
import { isMastered } from '../lib/srs'
import type { BookPrefs, Order, Scope, WordEntry } from '../lib/types'
import { useApp } from '../state/AppContext'
import '../styles/library.css'

const PAGE_SIZE = 60

function matchesQuery(word: WordEntry, needle: string): boolean {
  if (word.w.toLowerCase().includes(needle)) return true
  return word.tr.some((line) => line.toLowerCase().includes(needle))
}

function WordSkeletonRows() {
  return (
    <ul className="wl-skel-list" aria-hidden="true">
      {Array.from({ length: 8 }, (_, index) => (
        <li key={index} className="wl-skel-row">
          <span className="skeleton wl-skel-index" />
          <span className="wl-skel-copy">
            <span className="skeleton wl-skel-word" />
            <span className="skeleton wl-skel-meaning" />
          </span>
          <span className="skeleton wl-skel-ai" />
        </li>
      ))}
    </ul>
  )
}

export function WordListPage() {
  const { bookId } = useParams()
  const { bookById, booksLoading, booksError, reloadBooks, prefs, progressMap, setBookPref } = useApp()
  const { openWord } = useAIWord()
  const [searchParams, setSearchParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)

  const validId = isBookId(bookId) ? bookId : undefined
  const book = validId ? bookById[validId] : undefined
  const pref = validId ? prefs[validId] : undefined
  const scope: Scope = parseScope(searchParams.get('scope'), pref?.scope ?? 'selected')
  const order: Order = parseOrder(searchParams.get('order'), pref?.order ?? 'frequency')
  const { data, loading, error, retry } = useBookData(validId)

  // Keep stored prefs in step with shareable deep links (?scope=&order=).
  useEffect(() => {
    if (!book) return
    const current = prefs[book.id]
    if (current.scope !== scope || current.order !== order) {
      setBookPref(book.id, { scope, order })
    }
  }, [book, prefs, scope, order, setBookPref])

  const studyList = useMemo(() => {
    if (!data || !book) return []
    return buildStudyList(book.id, data.words, scope, order)
  }, [data, book, scope, order])

  const needle = query.trim().toLowerCase()
  const filtered = useMemo(
    () => (needle ? studyList.filter((word) => matchesQuery(word, needle)) : studyList),
    [studyList, needle],
  )

  const positionByWord = useMemo(() => {
    const map = new Map<string, number>()
    studyList.forEach((word, index) => map.set(word.w.toLowerCase(), index + 1))
    return map
  }, [studyList])

  // Batch rendering: 60 rows at a time. The derived count resets instantly when
  // the query, scope or order changes; the stored key is reconciled in an effect.
  const filterKey = `${book?.id ?? ''}|${scope}|${order}|${needle}`
  const [visibleState, setVisibleState] = useState({ key: filterKey, count: PAGE_SIZE })
  const visibleCount = visibleState.key === filterKey ? visibleState.count : PAGE_SIZE
  const visibleWords = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])
  const hasMore = visibleCount < filtered.length

  useEffect(() => {
    setVisibleState((prev) => (prev.key === filterKey ? prev : { key: filterKey, count: PAGE_SIZE }))
  }, [filterKey])

  const loadMore = useCallback(() => {
    setVisibleState((prev) => {
      const base = prev.key === filterKey ? prev.count : PAGE_SIZE
      return { key: filterKey, count: Math.min(base + PAGE_SIZE, filtered.length) }
    })
  }, [filterKey, filtered.length])

  useEffect(() => {
    if (!hasMore) return
    const node = sentinelRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore()
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, loadMore, visibleCount])

  const applyPrefs = useCallback(
    (patch: Partial<BookPrefs>) => {
      if (!book) return
      const nextScope = patch.scope ?? scope
      const nextOrder = patch.order ?? order
      setBookPref(book.id, { scope: nextScope, order: nextOrder })
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.set('scope', nextScope)
          next.set('order', nextOrder)
          return next
        },
        { replace: true },
      )
    },
    [book, scope, order, setBookPref, setSearchParams],
  )

  if (!book) {
    if (booksLoading) return <WordListShellLoading />
    if (booksError) return <WordListShellError onRetry={reloadBooks} />
    return <MissingBook kind="wordlist" />
  }

  const countText = error
    ? '加载失败'
    : loading || !data
      ? '正在加载…'
      : needle
        ? `找到 ${formatCount(filtered.length)} 个词`
        : `共 ${formatCount(studyList.length)} 个词`

  const clearSearch = () => {
    setQuery('')
    inputRef.current?.focus()
  }

  const searchAll = () => {
    applyPrefs({ scope: 'all' })
    inputRef.current?.focus()
  }

  const handleOpen = (word: WordEntry) => {
    openWord({
      word: word.w,
      bookId: book.id,
      bookName: book.fullName,
      trans: word.tr,
      uk: word.uk,
      us: word.us,
    })
  }

  const scrollToTop = () => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
  }

  return (
    <div className="wl-page">
      <div className="wl-top">
        <Link to={`/library/${book.id}`} className="lib-back" aria-label={`返回 ${book.fullName}`} data-testid="wl-back">
          <ArrowLeft aria-hidden="true" />
          词书
        </Link>
        <span className="wl-top-meta serif-num" aria-hidden="true">
          {book.code}
        </span>
      </div>

      <header className="wl-head">
        <div className="wl-head-copy">
          <p className="eyebrow">Word List</p>
          <h1 className="wl-title">{book.name}词表</h1>
          <p className="wl-sub" data-testid="wl-count">
            {countText}
          </p>
        </div>
      </header>

      <div className="wl-tools">
        <div className="wl-search" role="search">
          <Search aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            className="wl-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索单词或释义"
            aria-label="搜索单词或释义"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            data-testid="wl-search"
          />
          {query ? (
            <button
              type="button"
              className="wl-search-clear"
              aria-label="清空搜索"
              data-testid="wl-clear"
              onClick={clearSearch}
            >
              <X aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="wl-filters">
          <div className="segmented wl-seg" role="group" aria-label="词量">
            <button
              type="button"
              aria-pressed={scope === 'selected'}
              data-testid="wl-scope-selected"
              onClick={() => applyPrefs({ scope: 'selected' })}
            >
              精选 <span className="wl-seg-count">{formatCount(book.counts.selected)}</span>
            </button>
            <button
              type="button"
              aria-pressed={scope === 'all'}
              data-testid="wl-scope-all"
              onClick={() => applyPrefs({ scope: 'all' })}
            >
              全部 <span className="wl-seg-count">{formatCount(book.counts.all)}</span>
            </button>
          </div>
          <div className="segmented wl-seg" role="group" aria-label="顺序">
            {(['forward', 'shuffle', 'frequency'] as Order[]).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={order === value}
                aria-label={`${ORDER_LABEL[value]}，${ORDER_HINT[value]}`}
                data-testid={`wl-order-${value}`}
                onClick={() => applyPrefs({ order: value })}
              >
                {ORDER_LABEL[value]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error ? (
        <div className="wl-sheet">
          <div className="wl-empty" role="alert">
            <span className="wl-empty-icon" aria-hidden="true">
              <CircleX />
            </span>
            <h2 className="wl-empty-title">加载失败</h2>
            <div className="wl-empty-actions">
              <button type="button" className="btn btn-primary" data-testid="wl-retry" onClick={retry}>
                <RotateCw aria-hidden="true" />
                重试
              </button>
            </div>
          </div>
        </div>
      ) : loading || !data ? (
        <div className="wl-sheet" aria-busy="true">
          <WordSkeletonRows />
          <span className="sr-only" role="status">
            正在加载词表
          </span>
        </div>
      ) : (
        <div className="wl-sheet">
          {filtered.length === 0 ? (
            <div className="wl-empty" data-testid="wl-empty">
              <span className="wl-empty-icon" aria-hidden="true">
                <SearchX />
              </span>
              <h2 className="wl-empty-title">{needle ? `没有找到「${query.trim()}」` : '这里还没有词'}</h2>
              <div className="wl-empty-actions">
                {needle && scope === 'selected' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    data-testid="wl-search-all"
                    onClick={searchAll}
                  >
                    在全部词中搜索
                  </button>
                ) : null}
                {query ? (
                  <button type="button" className="btn btn-text" onClick={clearSearch}>
                    清空
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <ul className="wl-list" aria-label={`${book.fullName}词表`}>
                {visibleWords.map((word) => {
                  const position = positionByWord.get(word.w.toLowerCase()) ?? 1
                  const progress = progressMap[progressKey(book.id, word.w)]
                  const learned = Boolean(progress && progress.seen > 0)
                  const mastered = isMastered(progress)
                  const phonetic = word.uk || word.us
                  const meaning = word.tr.join('；')
                  return (
                    <li key={word.w} className="wl-row" data-testid="word-row" data-word={word.w}>
                      <button
                        type="button"
                        className="wl-row-main"
                        data-testid="word-open"
                        onClick={() => handleOpen(word)}
                      >
                        <span className="wl-index serif-num" aria-hidden="true" data-testid="word-index">
                          {String(position).padStart(3, '0')}
                        </span>
                        <span className="wl-row-copy">
                          <span className="wl-word-line">
                            <span className="wl-word">{word.w}</span>
                            {phonetic ? <span className="wl-phon">/{phonetic}/</span> : null}
                          </span>
                          <span className="wl-meaning-line">
                            <span className="wl-meaning" title={meaning}>
                              {meaning}
                            </span>
                            {mastered ? (
                              <span className="wl-mark wl-mark--mastered">已掌握</span>
                            ) : learned ? (
                              <span className="wl-mark">已学</span>
                            ) : null}
                          </span>
                        </span>
                        <span className="sr-only">，打开 AI 助手</span>
                      </button>
                      <button
                        type="button"
                        className="wl-ai"
                        data-testid="ai-word-btn"
                        aria-label={`问 AI：${word.w}`}
                        onClick={() => handleOpen(word)}
                      >
                        <Sparkles aria-hidden="true" />
                      </button>
                    </li>
                  )
                })}
              </ul>

              {hasMore ? (
                <>
                  <div ref={sentinelRef} className="wl-sentinel" aria-hidden="true" />
                  <div className="wl-more-wrap">
                    <button type="button" className="wl-more" data-testid="wl-more" onClick={loadMore}>
                      加载更多
                    </button>
                  </div>
                </>
              ) : (
                <div className="wl-end">
                  <span className="wl-end-text">到底了</span>
                  <button type="button" className="wl-top-btn" onClick={scrollToTop}>
                    <ArrowUp aria-hidden="true" />
                    回到顶部
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function WordListShellLoading() {
  return (
    <div className="wl-page" aria-busy="true">
      <div className="wl-top">
        <Link to="/library" className="lib-back" aria-label="返回词库">
          <ArrowLeft aria-hidden="true" />
          词库
        </Link>
      </div>
      <header className="wl-head" aria-hidden="true">
        <div className="wl-head-copy">
          <span className="skeleton wl-skel-kicker" />
          <span className="skeleton wl-skel-title" />
        </div>
      </header>
      <div className="skeleton wl-skel-tools" aria-hidden="true" />
      <div className="wl-sheet" aria-hidden="true">
        <WordSkeletonRows />
      </div>
      <span className="sr-only" role="status">
        正在加载词表
      </span>
    </div>
  )
}

function WordListShellError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="wl-page">
      <div className="wl-top">
        <Link to="/library" className="lib-back" aria-label="返回词库">
          <ArrowLeft aria-hidden="true" />
          词库
        </Link>
      </div>
      <div className="lib-state glass-strong" role="alert">
        <span className="lib-state-art" aria-hidden="true">
          <CircleX />
        </span>
        <h1 className="lib-state-title">词表没有加载出来</h1>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          重新加载
        </button>
      </div>
    </div>
  )
}
