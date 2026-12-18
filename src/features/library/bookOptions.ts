import { BOOK_IDS } from '../../lib/types'
import type { BookId, Order, Scope } from '../../lib/types'

/** Short labels only — option descriptions stay at 1–4 characters. */
export const ORDER_HINT: Record<Order, string> = {
  forward: 'A→Z',
  shuffle: '随机',
  frequency: '高频',
}

export function isBookId(value: string | undefined): value is BookId {
  return value !== undefined && (BOOK_IDS as readonly string[]).includes(value)
}

export function parseScope(value: string | null, fallback: Scope): Scope {
  return value === 'selected' || value === 'all' ? value : fallback
}

export function parseOrder(value: string | null, fallback: Order): Order {
  return value === 'forward' || value === 'shuffle' || value === 'frequency' ? value : fallback
}
