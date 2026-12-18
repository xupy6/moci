import { ArrowLeft, Sparkles } from 'lucide-react'
import type { StudyMode } from './types'

interface StudyTopBarProps {
  mode: StudyMode
  meta: string
  onBack: () => void
  onAskAI?: () => void
  progress?: { current: number; total: number }
}

export function StudyTopBar({ mode, meta, onBack, onAskAI, progress }: StudyTopBarProps) {
  const isReview = mode === 'review'
  const current = progress ? Math.min(progress.current, progress.total) : 0
  const percent =
    progress && progress.total > 0
      ? Math.max(0, Math.min(100, Math.round((current / progress.total) * 100)))
      : 0

  return (
    <header className="study-top">
      <div className="study-top-row">
        <button
          type="button"
          className="study-icon-btn"
          data-testid="study-back"
          aria-label="关闭学习，返回上一页"
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" />
        </button>
        <div className="study-top-meta">
          <span className={`study-mode-tag${isReview ? ' is-review' : ''}`} data-testid="study-mode">
            {isReview ? '复习' : '新词'}
          </span>
          <span className="study-top-book" title={meta}>
            {meta}
          </span>
        </div>
        {onAskAI && (
          <button
            type="button"
            className="study-ai-btn"
            data-testid="ai-open"
            aria-label={`AI 讲解：${meta}`}
            onClick={onAskAI}
          >
            <Sparkles aria-hidden="true" />
            <span>AI</span>
          </button>
        )}
      </div>
      {progress && (
        <div className="study-progress-row">
          <div
            className="study-progress"
            role="progressbar"
            aria-label={isReview ? '复习进度' : '学习进度'}
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={current}
            data-testid="study-progress"
          >
            <span className="study-progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <span className="study-counter" data-testid="study-counter">
            {current} / {progress.total}
          </span>
        </div>
      )}
    </header>
  )
}
