import { addDays, dayKey, dayOffsetKey, shortWeekday } from './date'
import { isDue, isMastered, nextSchedule } from './srs'
import type {
  BookId,
  DayStats,
  Rating,
  StreakState,
  WordProgress,
} from './types'

export function progressKey(bookId: BookId, word: string): string {
  return `${bookId}:${word.trim().toLowerCase()}`
}

export function emptyDay(): DayStats {
  return { studied: 0, newWords: 0, reviewWords: 0, known: 0, hard: 0, again: 0, seconds: 0 }
}

export interface StudyWord {
  w: string
  bookId: BookId
  tr: string[]
  uk?: string
  us?: string
}

export interface RateResult {
  progress: WordProgress
  isNew: boolean
  isFirstToday: boolean
  nextHint: string
}

export interface RateWordInput {
  previous: WordProgress | undefined
  word: StudyWord
  rating: Rating
  now?: number
}

/** Pure state transition for one rating, so it can be tested and reused by the store. */
export function rateWord({ previous, word, rating, now = Date.now() }: RateWordInput): RateResult {
  const today = dayKey(new Date(now))
  const schedule = nextSchedule(previous?.level ?? 0, rating, now)
  const base: WordProgress =
    previous ??
    {
      w: word.w,
      bookId: word.bookId,
      tr: word.tr,
      uk: word.uk ?? '',
      us: word.us ?? '',
      level: 0,
      seen: 0,
      good: 0,
      hard: 0,
      again: 0,
      createdAt: now,
      lastSeenAt: 0,
      lastSeenDay: '',
      nextReviewAt: 0,
    }

  const progress: WordProgress = {
    ...base,
    w: word.w,
    bookId: word.bookId,
    tr: word.tr.length ? word.tr : base.tr,
    uk: word.uk || base.uk,
    us: word.us || base.us,
    seen: base.seen + 1,
    good: base.good + (rating === 'good' ? 1 : 0),
    hard: base.hard + (rating === 'hard' ? 1 : 0),
    again: base.again + (rating === 'again' ? 1 : 0),
    level: schedule.level,
    lastSeenAt: now,
    lastSeenDay: today,
    nextReviewAt: schedule.nextReviewAt,
  }

  return {
    progress,
    isNew: !previous || previous.seen === 0,
    isFirstToday: !previous || previous.lastSeenDay !== today,
    nextHint: schedule.hint,
  }
}

/** Unique words studied per day; repeats on the same day don't inflate the daily goal. */
export function addDayStudy(
  previous: DayStats | undefined,
  input: { isNew: boolean; isFirstToday: boolean; rating: Rating },
): DayStats {
  const day = { ...(previous ?? emptyDay()) }
  if (input.isFirstToday) {
    day.studied += 1
    if (input.isNew) day.newWords += 1
    else day.reviewWords += 1
  }
  if (input.rating === 'good') day.known += 1
  if (input.rating === 'hard') day.hard += 1
  if (input.rating === 'again') day.again += 1
  return day
}

export function touchStreak(previous: StreakState, today: string = dayKey()): StreakState {
  if (previous.lastActiveDay === today) {
    return { ...previous, current: Math.max(1, previous.current) }
  }
  const yesterday = dayKey(addDays(new Date(`${today}T12:00:00`), -1))
  const current = previous.lastActiveDay === yesterday ? previous.current + 1 : 1
  return {
    current,
    longest: Math.max(previous.longest, current),
    lastActiveDay: today,
  }
}

export function effectiveStreak(streak: StreakState, today: string = dayKey()): number {
  if (!streak.lastActiveDay) return 0
  if (streak.lastActiveDay === today) return streak.current
  const yesterday = dayKey(addDays(new Date(`${today}T12:00:00`), -1))
  if (streak.lastActiveDay === yesterday) return streak.current
  return 0
}

export function dueWords(progressMap: Record<string, WordProgress>, now: number = Date.now()): WordProgress[] {
  return Object.values(progressMap)
    .filter((word) => isDue(word, now))
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt)
}

export interface BookProgress {
  studied: number
  mastered: number
  due: number
}

export function summarizeBook(
  progressMap: Record<string, WordProgress>,
  bookId: BookId,
  now: number = Date.now(),
): BookProgress {
  let studied = 0
  let mastered = 0
  let due = 0
  for (const progress of Object.values(progressMap)) {
    if (progress.bookId !== bookId) continue
    if (progress.seen > 0) studied += 1
    if (isMastered(progress)) mastered += 1
    if (isDue(progress, now)) due += 1
  }
  return { studied, mastered, due }
}

export function totalProgress(
  progressMap: Record<string, WordProgress>,
  now: number = Date.now(),
): BookProgress {
  let studied = 0
  let mastered = 0
  let due = 0
  for (const progress of Object.values(progressMap)) {
    if (progress.seen > 0) studied += 1
    if (isMastered(progress)) mastered += 1
    if (isDue(progress, now)) due += 1
  }
  return { studied, mastered, due }
}

export interface WeekBar {
  key: string
  label: string
  count: number
  isToday: boolean
}

/** Last seven calendar days, oldest first. */
export function buildWeekBars(days: Record<string, DayStats>, now: number = Date.now()): WeekBar[] {
  const base = new Date(now)
  const today = dayKey(base)
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(base, index - 6)
    const key = dayKey(date)
    return {
      key,
      label: shortWeekday(date),
      count: days[key]?.studied ?? 0,
      isToday: key === today,
    }
  })
}

/** Demo-ish helpers exposed for deterministic tests. */
export function previousDayKey(today: string = dayKey()): string {
  return dayOffsetKey(-1, new Date(`${today}T12:00:00`))
}
