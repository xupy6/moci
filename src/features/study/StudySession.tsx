import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BookOpen,
  Brain,
  CalendarClock,
  Check,
  House,
  LibraryBig,
  RotateCcw,
  Volume2,
} from 'lucide-react'
import { useApp } from '../../state/AppContext'
import { useAIWord } from '../ai/AIWordProvider'
import { formatRelativeDay } from '../../lib/date'
import { progressKey } from '../../lib/progress'
import { buildStudyList } from '../../lib/shuffle'
import { nextSchedule } from '../../lib/srs'
import type { BookData, BookId, Order, Rating, Scope } from '../../lib/types'
import { StudySummary } from './StudySummary'
import { StudyTopBar } from './StudyTopBar'
import { WordCard } from './WordCard'
import { canAutoSpeak, speakWord, stopSpeaking } from './speech'
import { BOOK_NAME_FALLBACK, fitWordSize, isTypingTarget, nextReviewTime } from './study-utils'
import type { StudyItem, StudyMode, StudySummaryAction, StudyTally } from './types'
import { useViewportWidth } from './useViewportWidth'

interface StudySessionProps {
  mode: StudyMode
  bookId: BookId
  bookName: string
  scope: Scope
  order: Order
  data?: BookData
  onRound: () => void
  onBack: () => void
}

/** Rating hints are tiny ("10 分钟后" → "10 分钟"). */
function shortHint(hint: string): string {
  return hint.endsWith('后') ? hint.slice(0, -1) : hint
}

/**
 * One frozen study session.
 * The queue is created exactly once when this component mounts; the parent
 * remounts it (via key) when the URL plan, round or mode changes. Rating a
 * word therefore updates progressMap without ever rebuilding the queue.
 */
export function StudySession({
  mode,
  bookId,
  bookName,
  scope,
  order,
  data,
  onRound,
  onBack,
}: StudySessionProps) {
  const navigate = useNavigate()
  const { progressMap, dueWords, dueCount, rateWord, settings, bookById, now, addStudySeconds } =
    useApp()
  const { openWord, isOpen: aiOpen } = useAIWord()
  const viewportWidth = useViewportWidth()

  const [queue] = useState<StudyItem[]>(() => {
    if (mode === 'review') {
      return dueWords.slice(0, 50).map((progress) => ({
        w: progress.w,
        bookId: progress.bookId,
        tr: progress.tr,
        uk: progress.uk,
        us: progress.us,
      }))
    }
    if (!data) return []
    return buildStudyList(data.id, data.words, scope, order)
      .filter((word) => !progressMap[progressKey(bookId, word.w)])
      .slice(0, settings.dailyGoal)
      .map((word) => ({
        w: word.w,
        bookId,
        tr: word.tr,
        uk: word.uk ?? '',
        us: word.us ?? '',
      }))
  })

  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [tally, setTally] = useState<StudyTally>({ good: 0, hard: 0, again: 0 })
  const [finished, setFinished] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const startAtRef = useRef(Date.now())
  const secondsSavedRef = useRef(false)
  const focusAfterRef = useRef<'rating' | 'reveal' | null>(null)
  const ratingAgainRef = useRef<HTMLButtonElement>(null)
  const revealRef = useRef<HTMLButtonElement>(null)

  const total = queue.length
  const empty = total === 0
  const active = !empty && !finished && index < total
  const item = active ? queue[index] : undefined

  const previousLevel = item ? (progressMap[progressKey(item.bookId, item.w)]?.level ?? 0) : 0
  const againHint = shortHint(nextSchedule(previousLevel, 'again').hint)
  const hardHint = shortHint(nextSchedule(previousLevel, 'hard').hint)
  const goodHint = shortHint(nextSchedule(previousLevel, 'good').hint)

  const nextAt = useMemo(() => nextReviewTime(progressMap, now), [progressMap, now])

  const itemBookName = item
    ? (bookById[item.bookId]?.name ?? (item.bookId === bookId ? bookName : BOOK_NAME_FALLBACK[item.bookId]))
    : bookName

  const askAI = useCallback(() => {
    if (!item) return
    openWord({
      word: item.w,
      bookId: item.bookId,
      bookName: itemBookName,
      trans: item.tr,
      uk: item.uk,
      us: item.us,
    })
  }, [item, itemBookName, openWord])

  const reveal = useCallback(
    (viaKeyboard: boolean) => {
      if (finished || revealed) return
      if (viaKeyboard) focusAfterRef.current = 'rating'
      setRevealed(true)
    },
    [finished, revealed],
  )

  const handleRate = useCallback(
    (rating: Rating, viaKeyboard: boolean) => {
      if (!item || finished || !revealed) return
      rateWord({
        word: { w: item.w, bookId: item.bookId, tr: item.tr, uk: item.uk, us: item.us },
        rating,
      })
      setTally((previous) => ({ ...previous, [rating]: previous[rating] + 1 }))
      const nextIndex = index + 1
      if (nextIndex >= total) {
        focusAfterRef.current = null
        setElapsed(Math.max(0, Math.round((Date.now() - startAtRef.current) / 1000)))
        setIndex(nextIndex)
        setFinished(true)
        return
      }
      focusAfterRef.current = viaKeyboard ? 'reveal' : null
      setIndex(nextIndex)
      setRevealed(false)
    },
    [finished, index, item, rateWord, revealed, total],
  )

  // Focus follows keyboard actions: reveal → rating → next reveal.
  useEffect(() => {
    const intent = focusAfterRef.current
    if (!intent) return
    if (intent === 'rating' && revealed && !finished) {
      focusAfterRef.current = null
      ratingAgainRef.current?.focus({ preventScroll: true })
    } else if (intent === 'reveal' && !revealed && !finished && item) {
      focusAfterRef.current = null
      revealRef.current?.focus({ preventScroll: true })
    }
  }, [finished, index, item, revealed])

  // Space reveals; 1/2/3 rate; never while typing or while the AI sheet is open.
  useEffect(() => {
    if (!active || aiOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (isTypingTarget(event.target)) return
      if (event.key === ' ' || event.code === 'Space') {
        if (revealed) return
        const target = event.target instanceof HTMLElement ? event.target : null
        if (target?.closest('button, a, summary, [role="button"], [contenteditable="true"]')) return
        event.preventDefault()
        // No focus jump here: moving focus to a rating button while the Space
        // key is still down could activate it on keyup. 1/2/3 work regardless.
        reveal(false)
        return
      }
      if (revealed && (event.key === '1' || event.key === '2' || event.key === '3')) {
        event.preventDefault()
        handleRate(event.key === '1' ? 'again' : event.key === '2' ? 'hard' : 'good', true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, aiOpen, handleRate, reveal, revealed])

  // Auto pronunciation: attempt quietly after the word appears. Browsers that
  // require a gesture simply stay silent.
  useEffect(() => {
    if (!item || !settings.autoSpeak || !canAutoSpeak()) return
    const timer = window.setTimeout(() => speakWord(item.w, item.us ? 'us' : 'uk'), 160)
    return () => {
      window.clearTimeout(timer)
      stopSpeaking()
    }
  }, [item, settings.autoSpeak])

  useEffect(() => {
    if (aiOpen) stopSpeaking()
  }, [aiOpen])

  // Count the session once, when the summary appears (StrictMode-safe).
  useEffect(() => {
    if (!finished || secondsSavedRef.current) return
    secondsSavedRef.current = true
    addStudySeconds(elapsed)
  }, [addStudySeconds, elapsed, finished])

  const remainingNew = useMemo(() => {
    if (mode !== 'new' || !data || !finished) return 0
    return buildStudyList(data.id, data.words, scope, order).reduce(
      (count, word) => count + (progressMap[progressKey(bookId, word.w)] ? 0 : 1),
      0,
    )
  }, [bookId, data, finished, mode, order, progressMap, scope])

  const goHome = useCallback(() => navigate('/'), [navigate])
  const goReview = useCallback(() => navigate('/review'), [navigate])
  const goLibrary = useCallback(() => navigate('/library'), [navigate])
  const goStudyNew = useCallback(
    () => navigate(`/study?book=${bookId}&scope=${scope}&order=${order}`),
    [bookId, navigate, order, scope],
  )

  const summaryActions = useMemo<StudySummaryAction[]>(() => {
    const actions: StudySummaryAction[] = []
    if (mode === 'new') {
      if (remainingNew > 0) {
        actions.push({
          label: '再学一组',
          testId: 'summary-again',
          variant: 'primary',
          icon: <RotateCcw aria-hidden="true" />,
          onClick: onRound,
        })
        if (dueCount > 0) {
          actions.push({
            label: `去复习 · ${dueCount}`,
            testId: 'summary-review',
            variant: 'secondary',
            icon: <Brain aria-hidden="true" />,
            onClick: goReview,
          })
        }
      } else if (dueCount > 0) {
        actions.push({
          label: `去复习 · ${dueCount}`,
          testId: 'summary-review',
          variant: 'primary',
          icon: <Brain aria-hidden="true" />,
          onClick: goReview,
        })
        actions.push({
          label: '换一本',
          testId: 'summary-library',
          variant: 'secondary',
          icon: <LibraryBig aria-hidden="true" />,
          onClick: goLibrary,
        })
      } else {
        actions.push({
          label: '换一本',
          testId: 'summary-library',
          variant: 'primary',
          icon: <LibraryBig aria-hidden="true" />,
          onClick: goLibrary,
        })
      }
    } else if (dueCount > 0) {
      actions.push({
        label: '再复习一组',
        testId: 'summary-again',
        variant: 'primary',
        icon: <RotateCcw aria-hidden="true" />,
        onClick: onRound,
      })
    } else {
      actions.push({
        label: '去学新词',
        testId: 'summary-study-new',
        variant: 'primary',
        icon: <BookOpen aria-hidden="true" />,
        onClick: goStudyNew,
      })
    }
    actions.push({
      label: '回首页',
      testId: 'summary-home',
      variant: 'text',
      icon: <House aria-hidden="true" />,
      onClick: goHome,
    })
    return actions
  }, [dueCount, goHome, goLibrary, goReview, goStudyNew, mode, onRound, remainingNew])

  const meta = mode === 'review' ? '全部词书' : `${bookName} · ${scope === 'selected' ? '精选' : '全部'}`

  return (
    <>
      <StudyTopBar
        mode={mode}
        meta={meta}
        onBack={onBack}
        onAskAI={active ? askAI : undefined}
        progress={
          active
            ? { current: index + 1, total }
            : finished
              ? { current: total, total }
              : undefined
        }
      />

      {empty ? (
        <div className="study-stage study-stage--state">
          {mode === 'review' ? (
            <div className="study-state" data-testid="study-empty" data-mode="review">
              <span className="study-state-mark" aria-hidden="true">
                <CalendarClock />
              </span>
              <h1 className="study-state-title">现在没有到期的词。</h1>
              {nextAt !== null && (
                <p className="study-state-next">
                  下一批 <strong>{formatRelativeDay(nextAt, now)}</strong>
                </p>
              )}
              <div className="study-state-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid="study-empty-study-new"
                  onClick={goStudyNew}
                >
                  <BookOpen aria-hidden="true" />
                  去学新词
                </button>
                <button
                  type="button"
                  className="btn btn-text"
                  data-testid="study-empty-home"
                  onClick={goHome}
                >
                  <House aria-hidden="true" />
                  回首页
                </button>
              </div>
            </div>
          ) : (
            <div className="study-state" data-testid="study-empty" data-mode="new">
              <span className="study-state-mark" aria-hidden="true">
                <Check />
              </span>
              <h1 className="study-state-title">这一本的新词，都见过了。</h1>
              <div className="study-state-actions">
                {dueCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    data-testid="study-empty-review"
                    onClick={goReview}
                  >
                    <Brain aria-hidden="true" />
                    去复习 · {dueCount}
                  </button>
                )}
                <button
                  type="button"
                  className={`btn ${dueCount > 0 ? 'btn-secondary' : 'btn-primary'}`}
                  data-testid="study-empty-library"
                  onClick={goLibrary}
                >
                  <LibraryBig aria-hidden="true" />
                  换一本
                </button>
                <button
                  type="button"
                  className="btn btn-text"
                  data-testid="study-empty-home"
                  onClick={goHome}
                >
                  <House aria-hidden="true" />
                  回首页
                </button>
              </div>
            </div>
          )}
        </div>
      ) : finished ? (
        <div className="study-stage study-stage--state">
          <StudySummary tally={tally} seconds={elapsed} actions={summaryActions} />
        </div>
      ) : item ? (
        <div className="study-stage">
          <div className="study-word-area">
            <h1
              className="study-word"
              data-testid="study-word"
              lang="en"
              style={{ fontSize: `${fitWordSize(item.w, viewportWidth)}px` }}
            >
              {item.w}
            </h1>
            <div className="study-phonetics" role="group" aria-label="发音">
              {item.uk && (
                <button
                  type="button"
                  className="study-phonetic"
                  data-testid="study-speak-uk"
                  aria-label={`朗读 ${item.w}，英式发音`}
                  onClick={() => speakWord(item.w, 'uk')}
                >
                  <span className="study-phonetic-accent">UK</span>
                  <span className="study-phonetic-ipa">/{item.uk}/</span>
                  <Volume2 aria-hidden="true" />
                </button>
              )}
              {item.us && (
                <button
                  type="button"
                  className="study-phonetic"
                  data-testid="study-speak-us"
                  aria-label={`朗读 ${item.w}，美式发音`}
                  onClick={() => speakWord(item.w, 'us')}
                >
                  <span className="study-phonetic-accent">US</span>
                  <span className="study-phonetic-ipa">/{item.us}/</span>
                  <Volume2 aria-hidden="true" />
                </button>
              )}
              {!item.uk && !item.us && (
                <button
                  type="button"
                  className="study-phonetic"
                  data-testid="study-speak-us"
                  aria-label={`朗读 ${item.w}`}
                  onClick={() => speakWord(item.w, 'us')}
                >
                  <Volume2 aria-hidden="true" />
                  <span>朗读</span>
                </button>
              )}
            </div>
          </div>

          <WordCard item={item} revealed={revealed} onReveal={reveal} revealRef={revealRef} />

          <div className="study-actions">
            {revealed && (
              <div className="study-rating" role="group" aria-label="这个单词，你认识吗？">
                <button
                  ref={ratingAgainRef}
                  type="button"
                  className="study-rate study-rate--again"
                  data-testid="rating-again"
                  aria-label={`不认识，${againHint}`}
                  onClick={(event) => handleRate('again', event.detail === 0)}
                >
                  <span className="study-rate-label">不认识</span>
                  <span className="study-rate-hint">{againHint}</span>
                </button>
                <button
                  type="button"
                  className="study-rate study-rate--hard"
                  data-testid="rating-hard"
                  aria-label={`模糊，${hardHint}`}
                  onClick={(event) => handleRate('hard', event.detail === 0)}
                >
                  <span className="study-rate-label">模糊</span>
                  <span className="study-rate-hint">{hardHint}</span>
                </button>
                <button
                  type="button"
                  className="study-rate study-rate--good"
                  data-testid="rating-good"
                  aria-label={`认识，${goodHint}`}
                  onClick={(event) => handleRate('good', event.detail === 0)}
                >
                  <span className="study-rate-label">认识</span>
                  <span className="study-rate-hint">{goodHint}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  )
}
