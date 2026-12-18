import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { loadManifest, preloadBook } from '../lib/books'
import { dayKey } from '../lib/date'
import {
  addDayStudy,
  buildWeekBars,
  dueWords as computeDueWords,
  effectiveStreak,
  emptyDay,
  progressKey,
  rateWord as applyRating,
  summarizeBook,
  totalProgress,
  touchStreak,
  type BookProgress,
  type StudyWord,
  type WeekBar,
} from '../lib/progress'
import { createDefaultState, loadState, sanitizeState, saveState } from '../lib/storage'
import type {
  BookId,
  BookMeta,
  BookPrefs,
  BooksManifest,
  DayStats,
  PersistedState,
  Rating,
  Settings,
  WordProgress,
} from '../lib/types'
import { BOOK_IDS } from '../lib/types'

interface RateInput {
  word: StudyWord
  rating: Rating
}

interface ImportResult {
  ok: boolean
  message?: string
}

interface AppContextValue {
  manifest: BooksManifest | null
  books: BookMeta[]
  bookById: Partial<Record<BookId, BookMeta>>
  booksLoading: boolean
  booksError: string | null
  reloadBooks: () => void

  settings: Settings
  prefs: Record<BookId, BookPrefs>
  progressMap: Record<string, WordProgress>
  days: Record<string, DayStats>
  now: number
  today: string
  resolvedTheme: 'light' | 'dark'
  todayStats: DayStats
  todayStudied: number
  todayGoal: number
  streak: number
  week: WeekBar[]
  dueWords: WordProgress[]
  dueCount: number
  total: BookProgress
  bookProgress: Record<BookId, BookProgress>

  setSettings: (patch: Partial<Settings>) => void
  setBookPref: (bookId: BookId, patch: Partial<BookPrefs>) => void
  selectBook: (bookId: BookId, prefs?: Partial<BookPrefs>) => void
  rateWord: (input: RateInput) => { progress: WordProgress; isNew: boolean; nextHint: string }
  addStudySeconds: (seconds: number) => void
  resetProgress: () => void
  exportState: () => string
  importState: (raw: string) => ImportResult
  getProgress: (bookId: BookId, word: string) => WordProgress | undefined
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistedState>(() => loadState())
  const stateRef = useRef(state)
  const [manifest, setManifest] = useState<BooksManifest | null>(null)
  const [booksLoading, setBooksLoading] = useState(true)
  const [booksError, setBooksError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [systemDark, setSystemDark] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  })

  const commit = useCallback((updater: (current: PersistedState) => PersistedState) => {
    const next = updater(stateRef.current)
    stateRef.current = next
    setState(next)
    // Learning progress should never be lost if the tab closes right after a rating.
    saveState(next)
  }, [])

  // Load the small manifest once; per-book payloads are loaded on demand.
  useEffect(() => {
    let cancelled = false
    setBooksLoading(true)
    setBooksError(null)
    loadManifest()
      .then((data) => {
        if (cancelled) return
        setManifest(data)
        setBooksLoading(false)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setBooksError(error instanceof Error ? error.message : '词库加载失败')
        setBooksLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadToken])

  const reloadBooks = useCallback(() => {
    setReloadToken((value) => value + 1)
  }, [])

  // Keep a one-minute tick so "today" and due counts roll over naturally.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  // Resolve theme (setting may be "system"), and keep the browser chrome in sync.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const resolvedTheme: 'light' | 'dark' =
    state.settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : state.settings.theme

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.dataset.theme = resolvedTheme
    document.documentElement.style.colorScheme = resolvedTheme
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', resolvedTheme === 'dark' ? '#0f0c09' : '#f3ede3')
    const body = document.body
    if (body) body.dataset.theme = resolvedTheme
  }, [resolvedTheme])

  // Warm the selected book so tapping words in AI answers can use local definitions.
  useEffect(() => {
    if (!manifest) return
    const selected = state.settings.selectedBookId
    if (manifest.books.some((book) => book.id === selected)) preloadBook(selected)
  }, [manifest, state.settings.selectedBookId])

  // If stored book id no longer exists, fall back to the first book in the manifest.
  useEffect(() => {
    if (!manifest) return
    if (manifest.books.some((book) => book.id === state.settings.selectedBookId)) return
    const first = manifest.books[0]
    if (first) {
      commit((current) => ({
        ...current,
        settings: { ...current.settings, selectedBookId: first.id },
      }))
    }
  }, [commit, manifest, state.settings.selectedBookId])

  const today = dayKey(new Date(now))
  const todayStats = state.days[today] ?? emptyDay()
  const todayStudied = todayStats.studied
  const todayGoal = state.settings.dailyGoal
  const streak = effectiveStreak(state.streak, today)
  const week = useMemo(() => buildWeekBars(state.days, now), [state.days, now])
  const dueList = useMemo(() => computeDueWords(state.words, now), [state.words, now])
  const total = useMemo(() => totalProgress(state.words, now), [state.words, now])
  const bookProgress = useMemo(() => {
    return BOOK_IDS.reduce(
      (acc, id) => {
        acc[id] = summarizeBook(state.words, id, now)
        return acc
      },
      {} as Record<BookId, BookProgress>,
    )
  }, [state.words, now])

  const bookById = useMemo(() => {
    const out: Partial<Record<BookId, BookMeta>> = {}
    for (const book of manifest?.books ?? []) out[book.id] = book
    return out
  }, [manifest])

  const setSettings = useCallback(
    (patch: Partial<Settings>) => {
      commit((current) => {
        const next: Settings = { ...current.settings, ...patch }
        if (next.dailyGoal < 5) next.dailyGoal = 5
        if (next.dailyGoal > 200) next.dailyGoal = 200
        if (!BOOK_IDS.includes(next.selectedBookId)) next.selectedBookId = current.settings.selectedBookId
        return { ...current, settings: next }
      })
    },
    [commit],
  )

  const setBookPref = useCallback(
    (bookId: BookId, patch: Partial<BookPrefs>) => {
      commit((current) => ({
        ...current,
        prefs: {
          ...current.prefs,
          [bookId]: { ...current.prefs[bookId], ...patch },
        },
      }))
    },
    [commit],
  )

  const selectBook = useCallback(
    (bookId: BookId, prefs?: Partial<BookPrefs>) => {
      commit((current) => ({
        ...current,
        settings: { ...current.settings, selectedBookId: bookId },
        prefs: prefs
          ? { ...current.prefs, [bookId]: { ...current.prefs[bookId], ...prefs } }
          : current.prefs,
      }))
    },
    [commit],
  )

  const rateWord = useCallback(
    (input: RateInput) => {
      const nowMs = Date.now()
      const key = progressKey(input.word.bookId, input.word.w)
      let outcome: { progress: WordProgress; isNew: boolean; nextHint: string } = {
        progress: {
          w: input.word.w,
          bookId: input.word.bookId,
          tr: input.word.tr,
          uk: input.word.uk ?? '',
          us: input.word.us ?? '',
          level: 0,
          seen: 0,
          good: 0,
          hard: 0,
          again: 0,
          createdAt: nowMs,
          lastSeenAt: 0,
          lastSeenDay: '',
          nextReviewAt: 0,
        },
        isNew: true,
        nextHint: '',
      }
      commit((current) => {
        const previous = current.words[key]
        const result = applyRating({ previous, word: input.word, rating: input.rating, now: nowMs })
        const todayKey = dayKey(new Date(nowMs))
        const dayStats = addDayStudy(current.days[todayKey], {
          isNew: result.isNew,
          isFirstToday: result.isFirstToday,
          rating: input.rating,
        })
        outcome = { progress: result.progress, isNew: result.isNew, nextHint: result.nextHint }
        return {
          ...current,
          words: { ...current.words, [key]: result.progress },
          days: { ...current.days, [todayKey]: dayStats },
          streak: touchStreak(current.streak, todayKey),
        }
      })
      setNow(nowMs)
      return outcome
    },
    [commit],
  )

  const addStudySeconds = useCallback(
    (seconds: number) => {
      if (!Number.isFinite(seconds) || seconds <= 0) return
      const nowMs = Date.now()
      const todayKey = dayKey(new Date(nowMs))
      commit((current) => {
        const day = current.days[todayKey] ?? emptyDay()
        return {
          ...current,
          days: {
            ...current.days,
            [todayKey]: { ...day, seconds: day.seconds + Math.round(Math.min(seconds, 3600)) },
          },
        }
      })
    },
    [commit],
  )

  const resetProgress = useCallback(() => {
    commit((current) => ({
      ...current,
      words: {},
      days: {},
      streak: { current: 0, longest: 0, lastActiveDay: null },
    }))
  }, [commit])

  const exportState = useCallback(() => JSON.stringify(stateRef.current, null, 2), [])

  const importState = useCallback(
    (raw: string): ImportResult => {
      try {
        const parsed: unknown = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || !('settings' in parsed) || !('words' in parsed)) {
          return { ok: false, message: '这不是墨词导出的备份文件。' }
        }
        const cleaned = sanitizeState(parsed)
        commit(() => cleaned)
        return { ok: true, message: '学习进度已恢复。' }
      } catch {
        return { ok: false, message: '文件不是有效的 JSON。' }
      }
    },
    [commit],
  )

  const getProgress = useCallback(
    (bookId: BookId, word: string) => stateRef.current.words[progressKey(bookId, word)],
    [],
  )

  const value = useMemo<AppContextValue>(
    () => ({
      manifest,
      books: manifest?.books ?? [],
      bookById,
      booksLoading,
      booksError,
      reloadBooks,
      settings: state.settings,
      prefs: state.prefs,
      progressMap: state.words,
      days: state.days,
      now,
      today,
      resolvedTheme,
      todayStats,
      todayStudied,
      todayGoal,
      streak,
      week,
      dueWords: dueList,
      dueCount: dueList.length,
      total,
      bookProgress,
      setSettings,
      setBookPref,
      selectBook,
      rateWord,
      addStudySeconds,
      resetProgress,
      exportState,
      importState,
      getProgress,
    }),
    [
      manifest,
      bookById,
      booksLoading,
      booksError,
      reloadBooks,
      state.settings,
      state.prefs,
      state.words,
      state.days,
      now,
      today,
      resolvedTheme,
      todayStats,
      todayStudied,
      todayGoal,
      streak,
      week,
      dueList,
      total,
      bookProgress,
      setSettings,
      setBookPref,
      selectBook,
      rateWord,
      addStudySeconds,
      resetProgress,
      exportState,
      importState,
      getProgress,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp 必须在 AppProvider 内使用')
  return value
}
