export const BOOK_IDS = ['gaokao', 'cet4', 'cet6', 'kaoyan', 'ielts'] as const

export type BookId = (typeof BOOK_IDS)[number]
export type Scope = 'selected' | 'all'
export type Order = 'forward' | 'shuffle' | 'frequency'
export type ThemeSetting = 'light' | 'dark' | 'system'
export type Rating = 'again' | 'hard' | 'good'

export interface BookSource {
  file?: string
  name: string
  url?: string
  note?: string
}

export interface BookMeta {
  id: BookId
  name: string
  fullName: string
  englishName: string
  code: string
  tagline: string
  description: string
  counts: { selected: number; all: number }
  selectedLabel: string
  selectedRule: string
  sources: BookSource[]
}

export interface FrequencySource {
  name: string
  url?: string
  license?: string
  note?: string
}

export interface BooksManifest {
  version: number
  generatedAt: string
  frequencySource?: FrequencySource
  books: BookMeta[]
}

export interface WordEntry {
  w: string
  uk?: string
  us?: string
  tr: string[]
  core: boolean
  freq: number
}

export interface BookData {
  id: BookId
  name: string
  generatedAt?: string
  words: WordEntry[]
}

export interface BookPrefs {
  scope: Scope
  order: Order
}

export interface Settings {
  theme: ThemeSetting
  dailyGoal: number
  autoSpeak: boolean
  selectedBookId: BookId
}

/** Persistent progress for one word in one book. Meta is stored so review/AI work offline. */
export interface WordProgress {
  w: string
  bookId: BookId
  tr: string[]
  uk: string
  us: string
  level: number
  seen: number
  good: number
  hard: number
  again: number
  createdAt: number
  lastSeenAt: number
  lastSeenDay: string
  nextReviewAt: number
}

export interface DayStats {
  studied: number
  newWords: number
  reviewWords: number
  known: number
  hard: number
  again: number
  seconds: number
}

export interface StreakState {
  current: number
  longest: number
  lastActiveDay: string | null
}

export interface PersistedState {
  version: 1
  settings: Settings
  prefs: Record<BookId, BookPrefs>
  words: Record<string, WordProgress>
  days: Record<string, DayStats>
  streak: StreakState
}

export type AIAction =
  | 'explain'
  | 'translate'
  | 'roots'
  | 'examples'
  | 'confuse'
  | 'exam'
  | 'memory'
  | 'ask'

export interface AIStatus {
  configured: boolean
  provider: string
  model: string
  mode: 'server-proxy'
  reachable?: boolean
}

export interface AIWordTarget {
  word: string
  bookId?: BookId
  bookName?: string
  trans?: string[]
  uk?: string
  us?: string
  /** Skip automatic "explain" request; used when only local lookup is available. */
  autoAsk?: boolean
}

export interface AIWordRequest {
  word: string
  action: AIAction
  question?: string
  bookId?: BookId
  bookName?: string
  definition?: string[]
  context?: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  action?: AIAction
  question?: string
  pending?: boolean
  error?: boolean
}

export interface AIErrorShape {
  message: string
  code?: string
}
