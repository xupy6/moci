import type { ReactNode } from 'react'
import type { BookId } from '../../lib/types'

export type StudyMode = 'new' | 'review'

/** One frozen card in a study session. */
export interface StudyItem {
  w: string
  bookId: BookId
  tr: string[]
  uk: string
  us: string
}

export interface StudyTally {
  good: number
  hard: number
  again: number
}

export interface StudySummaryAction {
  label: string
  testId: string
  variant: 'primary' | 'secondary' | 'text'
  icon?: ReactNode
  onClick: () => void
}
