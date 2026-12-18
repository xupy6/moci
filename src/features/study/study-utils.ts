import type { BookId, WordProgress } from '../../lib/types'

export const BOOK_NAME_FALLBACK: Record<BookId, string> = {
  gaokao: '高考',
  cet4: '四级',
  cet6: '六级',
  kaoyan: '考研',
  ielts: '雅思',
}

/** True when a keyboard event is aimed at a field or editable region. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  if (minutes <= 0) return `${rest} 秒`
  return rest > 0 ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`
}

/** Earliest future review in the whole progress map, or null when nothing is scheduled. */
export function nextReviewTime(progressMap: Record<string, WordProgress>, now: number): number | null {
  let next: number | null = null
  for (const progress of Object.values(progressMap)) {
    if (progress.nextReviewAt > now && (next === null || progress.nextReviewAt < next)) {
      next = progress.nextReviewAt
    }
  }
  return next
}

/**
 * Pick a font size for the hero word that fits on one line. The CSS still
 * allows wrapping as a safety net for unusually wide glyphs.
 */
export function fitWordSize(word: string, viewportWidth: number): number {
  const available = viewportWidth < 680 ? Math.max(220, viewportWidth - 40) : 640
  const max = viewportWidth < 680 ? 86 : 132
  let units = 0
  for (const char of word) {
    if (char === ' ') units += 0.28
    else if (/[A-Z]/.test(char)) units += 0.64
    else units += 0.56
  }
  if (units <= 0) return max
  return Math.max(22, Math.min(max, Math.floor(available / units)))
}
