import type { Ref } from 'react'
import { ChevronDown } from 'lucide-react'
import type { StudyItem } from './types'

interface WordCardProps {
  item: StudyItem
  revealed: boolean
  onReveal: (viaKeyboard: boolean) => void
  revealRef?: Ref<HTMLButtonElement>
}

/** The paper card below the word. Hidden state is one big button; revealed is plain text. */
export function WordCard({ item, revealed, onReveal, revealRef }: WordCardProps) {
  if (!revealed) {
    return (
      <button
        ref={revealRef}
        type="button"
        className="study-card study-card--hidden"
        data-testid="reveal"
        aria-label={`显示 ${item.w} 的释义`}
        onClick={(event) => onReveal(event.detail === 0)}
      >
        <span className="study-reveal-pill">
          显示释义
          <ChevronDown aria-hidden="true" />
        </span>
      </button>
    )
  }

  return (
    <div
      className="study-card study-card--shown"
      data-testid="study-card-revealed"
      role="group"
      aria-label={`${item.w} 的释义`}
    >
      {item.tr.length > 0 ? (
        <ul className="study-defs">
          {item.tr.map((line, index) => (
            <li key={`${item.w}-${index}`}>{line}</li>
          ))}
        </ul>
      ) : (
        <p className="study-def-empty">暂无释义</p>
      )}
    </div>
  )
}
