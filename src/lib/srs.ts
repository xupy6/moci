import type { Rating, WordProgress } from './types'

export const MIN_LEVEL = 0
export const MAX_LEVEL = 6
/** Review interval after reaching levels 1..6. */
export const GOOD_INTERVALS_DAYS = [1, 3, 7, 15, 30, 60] as const
export const AGAIN_DELAY_MS = 10 * 60 * 1000
export const HARD_DELAY_MS = 24 * 60 * 60 * 1000
export const MASTERED_LEVEL = 4

export interface NextSchedule {
  level: number
  nextReviewAt: number
  /** Human hint for the rating buttons, e.g. "10 分钟后再见". */
  hint: string
}

export function nextSchedule(previousLevel: number, rating: Rating, now: number = Date.now()): NextSchedule {
  const level = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(previousLevel || 0)))
  if (rating === 'again') {
    return { level: 0, nextReviewAt: now + AGAIN_DELAY_MS, hint: '10 分钟后' }
  }
  if (rating === 'hard') {
    const nextLevel = Math.max(1, Math.min(level, 3))
    return { level: nextLevel, nextReviewAt: now + HARD_DELAY_MS, hint: '明天' }
  }
  const nextLevel = Math.min(MAX_LEVEL, level + 1)
  const days = GOOD_INTERVALS_DAYS[nextLevel - 1] ?? 60
  return { level: nextLevel, nextReviewAt: now + days * 24 * 60 * 60 * 1000, hint: `${days} 天后` }
}

export function isMastered(progress: Pick<WordProgress, 'level'> | undefined): boolean {
  return Boolean(progress && progress.level >= MASTERED_LEVEL)
}

export function isDue(progress: Pick<WordProgress, 'nextReviewAt' | 'seen'>, now: number = Date.now()): boolean {
  return progress.seen > 0 && progress.nextReviewAt > 0 && progress.nextReviewAt <= now
}

export function levelLabel(level: number): string {
  if (level <= 0) return '刚认识'
  if (level === 1) return '有点印象'
  if (level === 2) return '渐渐熟悉'
  if (level === 3) return '记得住'
  if (level === 4) return '掌握'
  return '牢牢记住'
}
