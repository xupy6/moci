import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useBookData } from '../hooks/useBookData'
import { useApp } from '../state/AppContext'
import { BOOK_IDS } from '../lib/types'
import type { BookId, BookPrefs, Order, Scope } from '../lib/types'
import { StudySession } from '../features/study/StudySession'
import { StudyTopBar } from '../features/study/StudyTopBar'
import { BOOK_NAME_FALLBACK } from '../features/study/study-utils'
import type { StudyMode } from '../features/study/types'
import '../styles/study.css'

interface ResolvedPlan {
  bookId: BookId
  scope: Scope
  order: Order
  mode: StudyMode
}

function resolvePlan(search: string, fallbackBook: BookId, prefs: Record<BookId, BookPrefs>): ResolvedPlan {
  const params = new URLSearchParams(search)
  const bookRaw = params.get('book')
  const bookId: BookId = (BOOK_IDS as readonly string[]).includes(bookRaw ?? '')
    ? (bookRaw as BookId)
    : fallbackBook
  const bookPrefs = prefs[bookId] ?? { scope: 'selected' as Scope, order: 'frequency' as Order }
  const scopeRaw = params.get('scope')
  const scope: Scope = scopeRaw === 'selected' || scopeRaw === 'all' ? scopeRaw : bookPrefs.scope
  const orderRaw = params.get('order')
  const order: Order =
    orderRaw === 'forward' || orderRaw === 'shuffle' || orderRaw === 'frequency'
      ? orderRaw
      : bookPrefs.order
  const mode: StudyMode = params.get('mode') === 'review' ? 'review' : 'new'
  return { bookId, scope, order, mode }
}

/**
 * Focused study session. URL is the source of truth:
 *   /study?book=kaoyan&scope=selected&order=frequency&mode=[new|review]
 * Invalid or missing params fall back to settings/prefs and are replaced into
 * the URL, so refresh/share always returns to the same plan.
 */
export function StudyPage() {
  const { settings, prefs, bookById, selectBook } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const [round, setRound] = useState(0)
  const selectionKeyRef = useRef('')

  const resolved = useMemo(
    () => resolvePlan(location.search, settings.selectedBookId, prefs),
    [location.search, prefs, settings.selectedBookId],
  )

  // Canonical URL: book / scope / order, plus mode=review when reviewing.
  useEffect(() => {
    const params = new URLSearchParams()
    params.set('book', resolved.bookId)
    params.set('scope', resolved.scope)
    params.set('order', resolved.order)
    if (resolved.mode === 'review') params.set('mode', 'review')
    const next = `/study?${params.toString()}`
    if (`${location.pathname}${location.search}` !== next) navigate(next, { replace: true })
  }, [location.pathname, location.search, navigate, resolved])

  // Entering a plan makes it the current plan and remembers it in prefs once.
  useEffect(() => {
    const key = `${resolved.mode}|${resolved.bookId}|${resolved.scope}|${resolved.order}`
    if (selectionKeyRef.current === key) return
    selectionKeyRef.current = key
    selectBook(resolved.bookId, { scope: resolved.scope, order: resolved.order })
  }, [resolved, selectBook])

  const reviewMode = resolved.mode === 'review'
  const { data, loading, error, retry } = useBookData(reviewMode ? undefined : resolved.bookId)

  // The hook updates its state in an effect when the book id changes; treat a
  // briefly-empty slot as loading so switching from review never flashes an
  // error screen for one frame.
  const waiting = loading || (!data && !error)
  const bookLabel = data?.name ?? bookById[resolved.bookId]?.name ?? BOOK_NAME_FALLBACK[resolved.bookId]
  const meta = reviewMode ? '全部词书' : `${bookLabel} · ${resolved.scope === 'selected' ? '精选' : '全部'}`
  const sessionKey = `${resolved.mode}|${resolved.bookId}|${resolved.scope}|${resolved.order}|${round}`

  const goBack = useCallback(() => {
    const state = window.history.state as { idx?: number } | null
    if (typeof state?.idx === 'number' && state.idx > 0) navigate(-1)
    else navigate('/')
  }, [navigate])

  const onRound = useCallback(() => setRound((value) => value + 1), [])

  return (
    <section className="study-page" data-testid="study-page" data-mode={resolved.mode}>
      {reviewMode ? (
        <StudySession
          key={sessionKey}
          mode="review"
          bookId={resolved.bookId}
          bookName={bookLabel}
          scope={resolved.scope}
          order={resolved.order}
          data={undefined}
          onRound={onRound}
          onBack={goBack}
        />
      ) : waiting ? (
        <>
          <StudyTopBar mode="new" meta={meta} onBack={goBack} />
          <div className="study-stage study-stage--state">
            <div className="loading-block" data-testid="study-loading">
              <span className="spinner spinner-lg" aria-hidden="true" />
              <span>正在翻开词书…</span>
            </div>
          </div>
        </>
      ) : error || !data ? (
        <>
          <StudyTopBar mode="new" meta={meta} onBack={goBack} />
          <div className="study-stage study-stage--state">
            <div className="study-state" data-testid="study-error" role="alert">
              <h1 className="study-state-title">这一页，暂时翻不开。</h1>
              <p className="study-state-copy">{error ?? '词书数据不完整，请稍后再试。'}</p>
              <div className="study-state-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid="study-retry"
                  onClick={retry}
                >
                  重试
                </button>
                <button type="button" className="btn btn-text" onClick={goBack}>
                  返回
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <StudySession
          key={sessionKey}
          mode="new"
          bookId={resolved.bookId}
          bookName={bookLabel}
          scope={resolved.scope}
          order={resolved.order}
          data={data}
          onRound={onRound}
          onBack={goBack}
        />
      )}
    </section>
  )
}
