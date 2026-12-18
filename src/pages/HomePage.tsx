import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, Check, ChevronRight, CircleX, RotateCw } from 'lucide-react'
import { BrandMark } from '../components/BrandMark'
import { ProgressRing } from '../components/ProgressRing'
import { BookCover } from '../features/library/BookCover'
import { formatCount, formatDateCN, greeting } from '../lib/date'
import { ORDER_LABEL } from '../lib/shuffle'
import { useApp } from '../state/AppContext'
import '../styles/library.css'
import '../styles/home.css'

const WEEK_BAR_MAX = 62

function HomeTop({ dateLabel, today }: { dateLabel: string; today: string }) {
  return (
    <header className="home-top">
      <BrandMark size="sm" withName />
      <time className="home-date" dateTime={today}>
        {dateLabel}
      </time>
    </header>
  )
}

export function HomePage() {
  const {
    books,
    bookById,
    booksLoading,
    booksError,
    reloadBooks,
    settings,
    prefs,
    today,
    todayStudied,
    todayGoal,
    streak,
    week,
    dueCount,
    total,
    bookProgress,
    selectBook,
    now,
  } = useApp()

  const dateLabel = formatDateCN(new Date(`${today}T12:00:00`))
  const hello = greeting(new Date(now))

  if (booksLoading && books.length === 0) {
    return <HomeLoading dateLabel={dateLabel} today={today} />
  }
  if (booksError && books.length === 0) {
    return <HomeError dateLabel={dateLabel} today={today} onRetry={reloadBooks} />
  }

  const book = bookById[settings.selectedBookId] ?? books[0]
  if (!book) {
    return <HomeError dateLabel={dateLabel} today={today} onRetry={reloadBooks} />
  }

  const bookIndex = Math.max(
    0,
    books.findIndex((item) => item.id === book.id),
  )
  const pref = prefs[book.id]
  const scope = pref.scope
  const order = pref.order
  const progress = bookProgress[book.id]
  const done = todayStudied >= todayGoal
  const remaining = Math.max(0, todayGoal - todayStudied)
  const ctaLabel = done ? '再学一组' : todayStudied > 0 ? '继续' : '开始'
  const planTitle = done ? '今天记完了' : todayStudied > 0 ? `还剩 ${remaining} 个` : '今天还没开始'
  const studyHref = `/study?book=${book.id}&scope=${scope}&order=${order}`
  const scopeText = scope === 'selected' ? '精选' : '全部'
  const pct = book.counts.all > 0 ? Math.min(100, Math.round((progress.studied / book.counts.all) * 100)) : 0
  const weekTotal = week.reduce((sum, day) => sum + day.count, 0)
  const weekPeak = Math.max(todayGoal, ...week.map((day) => day.count), 1)
  const weekAria = weekTotal > 0 ? `最近七天共记 ${weekTotal} 个词` : '最近七天还没有记录'

  return (
    <section className="home">
      <HomeTop dateLabel={dateLabel} today={today} />

      <header className="home-hero">
        <h1 className="home-hero-title">
          <span className="home-hero-hello">{hello}，</span>
          <span className="home-hero-line">
            今天慢慢记 <em className="home-hero-num">{todayGoal}</em> 个词。
          </span>
        </h1>
        <p className="home-hero-sub">今天也慢慢来。</p>
      </header>

      <div className="home-grid">
        <div className="home-col">
          <section className="home-plan glass-strong" aria-labelledby="home-plan-title">
            <div className="home-plan-top">
              <span className="home-plan-label">今日</span>
              {done ? (
                <span className="home-plan-state">
                  <Check aria-hidden="true" />
                  完成
                </span>
              ) : null}
            </div>
            <div className="home-plan-body">
              <ProgressRing
                value={Math.min(todayStudied, todayGoal)}
                max={todayGoal}
                size={100}
                stroke={6}
                label={`今日已记 ${todayStudied} 个词，目标 ${todayGoal} 个`}
              >
                <span className="home-plan-ring-num serif-num">{todayStudied}</span>
                <span className="home-plan-ring-goal">/ {todayGoal}</span>
              </ProgressRing>
              <div className="home-plan-copy">
                <h2 id="home-plan-title" className="home-plan-title">
                  {planTitle}
                </h2>
                <div className="home-plan-book">
                  <BookCover book={book} index={bookIndex} size="xs" />
                  <div className="home-plan-book-copy">
                    <span className="home-plan-book-name">{book.name}</span>
                    <span className="home-plan-book-meta">
                      {scopeText} · {ORDER_LABEL[order]}
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <Link
              to={studyHref}
              className="btn btn-primary btn-lg btn-block home-plan-cta"
              data-testid="home-study-cta"
              onClick={() => selectBook(book.id, { scope, order })}
            >
              <span>{ctaLabel}</span>
              <span className="btn-arrow" aria-hidden="true">
                <ArrowRight />
              </span>
            </Link>
          </section>

          <section className="home-ledger" aria-label="学习概览">
            <Link
              to="/review"
              className="home-ledger-item home-ledger-item--link"
              data-testid="home-due-link"
              aria-label={`待复习 ${dueCount} 个词`}
            >
              <span className="home-ledger-num serif-num">{dueCount}</span>
              <span className="home-ledger-label">
                待复习
                <ChevronRight aria-hidden="true" />
              </span>
            </Link>
            <div className="home-ledger-item">
              <span className="home-ledger-num serif-num">{streak}</span>
              <span className="home-ledger-label">连续天数</span>
            </div>
            <div className="home-ledger-item">
              <span className="home-ledger-num serif-num">{formatCount(total.mastered)}</span>
              <span className="home-ledger-label">已掌握</span>
            </div>
          </section>
        </div>

        <div className="home-col home-col--side">
          <section className="home-week" aria-labelledby="home-week-title">
            <div className="home-week-head">
              <h2 id="home-week-title" className="home-section-title">
                这一周
              </h2>
              <span className="home-week-total">{weekTotal > 0 ? `共 ${weekTotal}` : '还没有记录'}</span>
            </div>
            <div className="home-week-chart" role="img" aria-label={weekAria}>
              {week.map((day) => {
                const barHeight = day.count > 0 ? Math.max(8, Math.round((day.count / weekPeak) * WEEK_BAR_MAX)) : 4
                return (
                  <div
                    key={day.key}
                    className={`home-week-day${day.isToday ? ' is-today' : ''}${day.count === 0 ? ' is-empty' : ''}`}
                    aria-hidden="true"
                  >
                    <span className="home-week-count">{day.count > 0 ? day.count : ''}</span>
                    <span className="home-week-track">
                      <span className="home-week-bar" style={{ height: `${barHeight}px` }} />
                    </span>
                    <span className="home-week-label">{day.label}</span>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="home-book" aria-labelledby="home-book-title">
            <div className="home-book-head">
              <h2 id="home-book-title" className="home-section-title">
                当前词书
              </h2>
              <Link
                to="/library"
                className="home-book-change"
                data-testid="home-change-book"
                aria-label="换一本词书"
              >
                换一本
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </div>
            <Link
              to={`/library/${book.id}`}
              className="home-book-main"
              data-testid="home-book-card"
            >
              <BookCover book={book} index={bookIndex} size="sm" />
              <span className="home-book-copy">
                <span className="home-book-name">
                  {book.fullName}
                  <ArrowUpRight aria-hidden="true" />
                </span>
                <span className="home-book-mode">
                  {scopeText} · {ORDER_LABEL[order]}
                </span>
                <span className="home-book-progress">
                  <span className="home-bar" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                  <span className="home-book-stats">
                    已学 {progress.studied} / {formatCount(book.counts.all)}
                  </span>
                </span>
              </span>
            </Link>
          </section>
        </div>
      </div>
    </section>
  )
}

function HomeLoading({ dateLabel, today }: { dateLabel: string; today: string }) {
  return (
    <section className="home" aria-busy="true">
      <HomeTop dateLabel={dateLabel} today={today} />
      <div className="home-hero home-hero--loading" aria-hidden="true">
        <span className="skeleton home-skel-kicker" />
        <span className="skeleton home-skel-title home-skel-title--a" />
        <span className="skeleton home-skel-title home-skel-title--b" />
        <span className="skeleton home-skel-sub" />
      </div>
      <div className="home-grid" aria-hidden="true">
        <div className="home-col">
          <div className="skeleton home-skel-plan" />
          <div className="skeleton home-skel-ledger" />
        </div>
        <div className="home-col home-col--side">
          <div className="skeleton home-skel-week" />
          <div className="skeleton home-skel-book" />
        </div>
      </div>
      <span className="sr-only" role="status">
        正在加载词库
      </span>
    </section>
  )
}

function HomeError({
  dateLabel,
  today,
  onRetry,
}: {
  dateLabel: string
  today: string
  onRetry: () => void
}) {
  return (
    <section className="home">
      <HomeTop dateLabel={dateLabel} today={today} />
      <div className="lib-state glass-strong home-state" role="alert">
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
