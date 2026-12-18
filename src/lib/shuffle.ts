import type { BookId, Order, Scope, WordEntry } from './types'

/** cyrb53 string hash → 32-bit-ish unsigned int, used for deterministic shuffle. */
export function hashString(input: string): number {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffled<T>(items: T[], seed: number | string): T[] {
  const numericSeed = typeof seed === 'string' ? hashString(seed) : seed
  const random = mulberry32(numericSeed)
  const out = [...items]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function filterByScope(words: WordEntry[], scope: Scope): WordEntry[] {
  return scope === 'selected' ? words.filter((word) => word.core) : words
}

export function sortByOrder(words: WordEntry[], order: Order, seed: string): WordEntry[] {
  if (order === 'shuffle') return shuffled(words, seed)
  if (order === 'frequency') {
    return [...words].sort((a, b) => {
      const diff = (a.freq || Number.MAX_SAFE_INTEGER) - (b.freq || Number.MAX_SAFE_INTEGER)
      return diff !== 0 ? diff : a.w.localeCompare(b.w, 'en', { sensitivity: 'base' })
    })
  }
  return [...words].sort((a, b) => a.w.localeCompare(b.w, 'en', { sensitivity: 'base' }))
}

/** The single source of truth for 5 books × 2 scopes × 3 orders. */
export function buildStudyList(
  bookId: BookId,
  words: WordEntry[],
  scope: Scope,
  order: Order,
): WordEntry[] {
  const scoped = filterByScope(words, scope)
  return sortByOrder(scoped, order, `${bookId}:${scope}:${order}:moci-v1`)
}

export const ORDER_LABEL: Record<Order, string> = {
  forward: '正序',
  shuffle: '乱序',
  frequency: '频率',
}
