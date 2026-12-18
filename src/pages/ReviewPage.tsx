import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Sparkles } from 'lucide-react'
import { useApp } from '../state/AppContext'
import { useAIWord } from '../features/ai/AIWordProvider'
import { formatRelativeDay } from '../lib/date'
import { progressKey } from '../lib/progress'
import { nextReviewTime } from '../features/study/study-utils'
import type { WordProgress } from '../lib/types'
import '../styles/review.css'

const PREVIEW_LIMIT = 5

function slugWord(word: string): string {
  const slug = word.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug || 'word'
}

/**
 * Review hub. It stays quiet: title, the due number, one way in, and the next
 * few words. Every preview word can be asked to the AI without leaving the page.
 */
export function ReviewPage() {
  const { dueWords, dueCount, now, progressMap, bookById } = useApp()
  const { openWord } = useAIWord()

  const preview = dueWords.slice(0, PREVIEW_LIMIT)
  const nextAt = useMemo(() => nextReviewTime(progressMap, now), [progressMap, now])
  const empty = dueCount === 0

  const openAI = (progress: WordProgress) => {
    openWord({
      word: progress.w,
      bookId: progress.bookId,
      bookName: bookById[progress.bookId]?.name,
      trans: progress.tr,
      uk: progress.uk,
      us: progress.us,
    })
  }

  return (
    <section
      className={`review-page${empty ? ' review-page--empty' : ''}`}
      data-testid="review-page"
    >
      <div className="review-hero">
        <h1 className="review-title">
          趁还记得，
          <br />
          再见一面。
        </h1>

        <div className="review-count-row">
          <div
            className="review-count-block"
            role="group"
            aria-label={`待复习 ${dueCount} 个词`}
          >
            <span className="review-count-num" data-testid="review-due-count">
              {dueCount}
            </span>
            <span className="review-count-copy">待复习</span>
          </div>

          {empty ? (
            <div className="review-empty" data-testid="review-empty">
              <p className="review-next" data-testid="review-next">
                {nextAt !== null ? (
                  <>
                    下一批 <strong>{formatRelativeDay(nextAt, now)}</strong>
                  </>
                ) : (
                  '还没有安排复习'
                )}
              </p>
              <div className="review-empty-actions">
                <Link className="btn btn-primary" to="/study" data-testid="review-study-new">
                  去学新词
                </Link>
                <Link className="btn btn-secondary" to="/" data-testid="review-home">
                  回首页
                </Link>
              </div>
            </div>
          ) : (
            <Link
              className="btn btn-primary btn-lg review-start"
              to="/study?mode=review"
              data-testid="review-start"
            >
              开始复习
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {!empty && (
        <aside className="review-preview" aria-label="下一批到期词">
          <div className="review-preview-head">
            <span className="review-preview-label">下一批</span>
          </div>
          <ul className="review-list">
            {preview.map((progress) => {
              const slug = slugWord(progress.w)
              const bookName = bookById[progress.bookId]?.name
              return (
                <li className="review-row" key={progressKey(progress.bookId, progress.w)}>
                  <Link
                    className="review-row-main"
                    to="/study?mode=review"
                    data-testid={`review-word-${slug}`}
                  >
                    <span className="review-row-word">{progress.w}</span>
                    <span className="review-row-def">{progress.tr.join('；')}</span>
                    {bookName && <span className="review-row-book">{bookName}</span>}
                  </Link>
                  <button
                    type="button"
                    className="review-row-ai"
                    data-testid={`review-ai-${slug}`}
                    aria-label={`问 AI：${progress.w}`}
                    onClick={() => openAI(progress)}
                  >
                    <Sparkles aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
          {dueCount > preview.length && (
            <Link className="review-more" to="/study?mode=review" data-testid="review-more">
              还有 {dueCount - preview.length} 个
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
        </aside>
      )}
    </section>
  )
}
