import { useEffect, useRef } from 'react'
import { formatDuration } from './study-utils'
import type { StudySummaryAction, StudyTally } from './types'

interface StudySummaryProps {
  tally: StudyTally
  seconds: number
  actions: StudySummaryAction[]
}

/** End of a group: a short title, the numbers, the way out. */
export function StudySummary({ tally, seconds, actions }: StudySummaryProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div
      className="study-summary"
      data-testid="study-summary"
      data-known={tally.good}
      data-hard={tally.hard}
      data-again={tally.again}
      data-seconds={Math.round(seconds)}
    >
      <h1 className="study-summary-title" tabIndex={-1} ref={headingRef}>
        这一组，记完了。
      </h1>
      <div className="study-summary-stats" role="group" aria-label="本组统计">
        <div>
          <strong className="serif-num" data-testid="summary-known">
            {tally.good}
          </strong>
          <span>认识</span>
        </div>
        <div>
          <strong className="serif-num" data-testid="summary-hard">
            {tally.hard}
          </strong>
          <span>模糊</span>
        </div>
        <div>
          <strong className="serif-num" data-testid="summary-again-count">
            {tally.again}
          </strong>
          <span>不认识</span>
        </div>
      </div>
      <p className="study-summary-elapsed">
        <span>用时</span>
        <strong data-testid="summary-seconds">{formatDuration(seconds)}</strong>
      </p>
      <div className="study-summary-actions">
        {actions.map((action) => (
          <button
            key={action.testId}
            type="button"
            data-testid={action.testId}
            className={`btn ${
              action.variant === 'primary'
                ? 'btn-primary'
                : action.variant === 'secondary'
                  ? 'btn-secondary'
                  : 'btn-text'
            }`}
            onClick={action.onClick}
          >
            {action.icon}
            {action.label}
          </button>
        ))}
      </div>
    </div>
  )
}
