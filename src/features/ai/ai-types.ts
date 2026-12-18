import type { BookId } from '../../lib/types'

/** One word on the assistant's word stack. */
export interface AIStackEntry {
  id: string
  word: string
  bookId: BookId
  bookName: string
  trans: string[]
  uk: string
  us: string
  autoAsk: boolean
}
