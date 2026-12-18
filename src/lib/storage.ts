import { BOOK_IDS } from './types'
import type { BookId, BookPrefs, PersistedState, Settings, ThemeSetting } from './types'

export const STORAGE_KEY = 'moci:state:v1'
export const DAILY_GOALS = [10, 20, 30, 50, 80] as const

const THEMES: ThemeSetting[] = ['light', 'dark', 'system']

export function defaultPrefs(): Record<BookId, BookPrefs> {
  return BOOK_IDS.reduce(
    (acc, id) => {
      acc[id] = { scope: 'selected', order: 'frequency' }
      return acc
    },
    {} as Record<BookId, BookPrefs>,
  )
}

export function defaultSettings(): Settings {
  return { theme: 'system', dailyGoal: 20, autoSpeak: true, selectedBookId: 'kaoyan' }
}

export function createDefaultState(): PersistedState {
  return {
    version: 1,
    settings: defaultSettings(),
    prefs: defaultPrefs(),
    words: {},
    days: {},
    streak: { current: 0, longest: 0, lastActiveDay: null },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isBookId(value: unknown): value is BookId {
  return typeof value === 'string' && (BOOK_IDS as readonly string[]).includes(value)
}

/** Defensive merge: corrupt/old local data must never crash the app. */
export function sanitizeState(input: unknown): PersistedState {
  const fallback = createDefaultState()
  if (!isRecord(input)) return fallback

  const settingsInput = isRecord(input.settings) ? input.settings : {}
  const settings: Settings = {
    theme: THEMES.includes(settingsInput.theme as ThemeSetting)
      ? (settingsInput.theme as ThemeSetting)
      : fallback.settings.theme,
    dailyGoal:
      typeof settingsInput.dailyGoal === 'number' && Number.isFinite(settingsInput.dailyGoal)
        ? Math.min(200, Math.max(5, Math.round(settingsInput.dailyGoal)))
        : fallback.settings.dailyGoal,
    autoSpeak: typeof settingsInput.autoSpeak === 'boolean' ? settingsInput.autoSpeak : fallback.settings.autoSpeak,
    selectedBookId: isBookId(settingsInput.selectedBookId)
      ? settingsInput.selectedBookId
      : fallback.settings.selectedBookId,
  }

  const prefs: Record<BookId, BookPrefs> = defaultPrefs()
  if (isRecord(input.prefs)) {
    for (const id of BOOK_IDS) {
      const value = input.prefs[id]
      if (!isRecord(value)) continue
      prefs[id] = {
        scope: value.scope === 'all' || value.scope === 'selected' ? value.scope : 'selected',
        order:
          value.order === 'forward' || value.order === 'shuffle' || value.order === 'frequency'
            ? value.order
            : 'frequency',
      }
    }
  }

  const words: PersistedState['words'] = {}
  if (isRecord(input.words)) {
    for (const [key, value] of Object.entries(input.words)) {
      if (!isRecord(value)) continue
      if (typeof value.w !== 'string' || !isBookId(value.bookId)) continue
      const seen = Number(value.seen)
      if (!Number.isFinite(seen) || seen <= 0) continue
      const tr = Array.isArray(value.tr) ? value.tr.filter((line): line is string => typeof line === 'string') : []
      words[key] = {
        w: value.w,
        bookId: value.bookId,
        tr,
        uk: typeof value.uk === 'string' ? value.uk : '',
        us: typeof value.us === 'string' ? value.us : '',
        level: Number.isFinite(Number(value.level)) ? Math.max(0, Math.min(6, Math.round(Number(value.level)))) : 0,
        seen: Math.round(seen),
        good: Number.isFinite(Number(value.good)) ? Math.max(0, Math.round(Number(value.good))) : 0,
        hard: Number.isFinite(Number(value.hard)) ? Math.max(0, Math.round(Number(value.hard))) : 0,
        again: Number.isFinite(Number(value.again)) ? Math.max(0, Math.round(Number(value.again))) : 0,
        createdAt: Number.isFinite(Number(value.createdAt)) ? Number(value.createdAt) : Date.now(),
        lastSeenAt: Number.isFinite(Number(value.lastSeenAt)) ? Number(value.lastSeenAt) : 0,
        lastSeenDay: typeof value.lastSeenDay === 'string' ? value.lastSeenDay : '',
        nextReviewAt: Number.isFinite(Number(value.nextReviewAt)) ? Number(value.nextReviewAt) : 0,
      }
    }
  }

  const days: PersistedState['days'] = {}
  if (isRecord(input.days)) {
    for (const [key, value] of Object.entries(input.days)) {
      if (!isRecord(value)) continue
      days[key] = {
        studied: Number.isFinite(Number(value.studied)) ? Math.max(0, Math.round(Number(value.studied))) : 0,
        newWords: Number.isFinite(Number(value.newWords)) ? Math.max(0, Math.round(Number(value.newWords))) : 0,
        reviewWords: Number.isFinite(Number(value.reviewWords)) ? Math.max(0, Math.round(Number(value.reviewWords))) : 0,
        known: Number.isFinite(Number(value.known)) ? Math.max(0, Math.round(Number(value.known))) : 0,
        hard: Number.isFinite(Number(value.hard)) ? Math.max(0, Math.round(Number(value.hard))) : 0,
        again: Number.isFinite(Number(value.again)) ? Math.max(0, Math.round(Number(value.again))) : 0,
        seconds: Number.isFinite(Number(value.seconds)) ? Math.max(0, Math.round(Number(value.seconds))) : 0,
      }
    }
  }

  const streakInput = isRecord(input.streak) ? input.streak : {}
  const streak = {
    current:
      Number.isFinite(Number(streakInput.current)) && Number(streakInput.current) > 0
        ? Math.round(Number(streakInput.current))
        : 0,
    longest:
      Number.isFinite(Number(streakInput.longest)) && Number(streakInput.longest) > 0
        ? Math.round(Number(streakInput.longest))
        : 0,
    lastActiveDay: typeof streakInput.lastActiveDay === 'string' ? streakInput.lastActiveDay : null,
  }

  return { version: 1, settings, prefs, words, days, streak }
}

export function loadState(): PersistedState {
  if (typeof localStorage === 'undefined') return createDefaultState()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return createDefaultState()
    return sanitizeState(JSON.parse(raw))
  } catch {
    return createDefaultState()
  }
}

export function saveState(state: PersistedState): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Quota or private mode: the app keeps working for this session.
  }
}

export function clearStoredState(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}
