import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { fetchAIStatus } from '../../lib/api'
import { lookupCachedWord } from '../../lib/books'
import type { AIStatus, AIWordTarget, BookId } from '../../lib/types'
import { useApp } from '../../state/AppContext'
import { BOOK_NAME_FALLBACK } from '../study/study-utils'
import { AIWordSheet } from './AIWordSheet'
import type { AIStackEntry } from './ai-types'

/**
 * Owner: frontend-ai.
 * Public contract used by all pages:
 *   const { openWord } = useAIWord()
 *   openWord({ word: 'abandon', bookId: 'kaoyan', trans: [...], uk, us })
 * The provider renders the global assistant sheet and keeps a stack of words
 * that were clicked inside answers, so the user can go back one word.
 */
interface AIWordContextValue {
  openWord: (target: AIWordTarget) => void
  close: () => void
  isOpen: boolean
  current: AIWordTarget | null
}

const AIWordContext = createContext<AIWordContextValue | null>(null)

let entrySequence = 0

const OFFLINE_STATUS: AIStatus = {
  configured: false,
  provider: 'offline',
  model: '',
  mode: 'server-proxy',
  reachable: false,
}

export function AIWordProvider({ children }: { children: ReactNode }) {
  const { bookById, settings } = useApp()
  const [stack, setStack] = useState<AIStackEntry[]>([])
  const stackRef = useRef<AIStackEntry[]>([])
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const [status, setStatus] = useState<AIStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const statusRunRef = useRef(0)
  const statusBootRef = useRef(false)

  const checkStatus = useCallback(async () => {
    const run = ++statusRunRef.current
    setChecking(true)
    try {
      const result = await fetchAIStatus()
      if (run !== statusRunRef.current) return
      setStatus(result)
    } catch {
      if (run !== statusRunRef.current) return
      setStatus(OFFLINE_STATUS)
    } finally {
      if (run === statusRunRef.current) setChecking(false)
    }
  }, [])

  // One status check at boot, even when StrictMode double-runs the effect.
  useEffect(() => {
    if (statusBootRef.current) return
    statusBootRef.current = true
    void checkStatus()
  }, [checkStatus])

  const commitStack = useCallback((next: AIStackEntry[]) => {
    stackRef.current = next
    setStack(next)
  }, [])

  const resolveTarget = useCallback(
    (input: AIWordTarget, fallbackBookId?: BookId): AIStackEntry => {
      const word = input.word.trim()
      const hasTrans = Array.isArray(input.trans) && input.trans.length > 0
      const needsLookup = !hasTrans || !input.uk || !input.us || !input.bookId
      const found = needsLookup ? lookupCachedWord(word, input.bookId ?? fallbackBookId) : undefined
      const bookId: BookId = found?.bookId ?? input.bookId ?? fallbackBookId ?? settings.selectedBookId
      const trans = hasTrans ? (input.trans as string[]) : (found?.entry.tr ?? [])
      const uk = input.uk || found?.entry.uk || ''
      const us = input.us || found?.entry.us || ''
      const displayWord = found?.entry.w ?? word
      const bookName = input.bookName ?? bookById[bookId]?.name ?? BOOK_NAME_FALLBACK[bookId]
      entrySequence += 1
      return {
        id: `ai-word-${entrySequence}`,
        word: displayWord,
        bookId,
        bookName,
        trans,
        uk,
        us,
        autoAsk: input.autoAsk !== false,
      }
    },
    [bookById, settings.selectedBookId],
  )

  const openWord = useCallback(
    (target: AIWordTarget) => {
      const entry = resolveTarget(target)
      if (stackRef.current.length === 0) {
        const active = typeof document !== 'undefined' ? document.activeElement : null
        returnFocusRef.current = active instanceof HTMLElement ? active : null
        wasOpenRef.current = true
      }
      commitStack([entry])
    },
    [commitStack, resolveTarget],
  )

  /** Used by clickable words inside AI answers. */
  const pushWord = useCallback(
    (raw: string) => {
      const current = stackRef.current[stackRef.current.length - 1]
      if (!current) return
      const word = raw.trim()
      if (!word || word.toLowerCase() === current.word.toLowerCase()) return
      const entry = resolveTarget({ word }, current.bookId)
      commitStack([...stackRef.current, entry])
    },
    [commitStack, resolveTarget],
  )

  const popWord = useCallback(() => {
    const current = stackRef.current
    if (current.length <= 1) return
    commitStack(current.slice(0, -1))
  }, [commitStack])

  const close = useCallback(() => {
    if (stackRef.current.length === 0) return
    commitStack([])
  }, [commitStack])

  // Restore focus after React has removed the dialog. Doing it in a layout
  // effect avoids the race where the dialog unmounts after an rAF and focus
  // falls back to <body>.
  useLayoutEffect(() => {
    if (stack.length > 0 || !wasOpenRef.current) return
    wasOpenRef.current = false
    const target = returnFocusRef.current
    returnFocusRef.current = null
    if (target && target.isConnected) target.focus({ preventScroll: true })
  }, [stack.length])

  const top = stack.length > 0 ? stack[stack.length - 1] : null

  const current = useMemo<AIWordTarget | null>(() => {
    if (!top) return null
    return {
      word: top.word,
      bookId: top.bookId,
      bookName: top.bookName,
      trans: top.trans,
      uk: top.uk,
      us: top.us,
      autoAsk: top.autoAsk,
    }
  }, [top])

  const value = useMemo<AIWordContextValue>(
    () => ({ openWord, close, isOpen: stack.length > 0, current }),
    [openWord, close, stack.length, current],
  )

  return (
    <AIWordContext.Provider value={value}>
      {children}
      {top && (
        <AIWordSheet
          entry={top}
          stackDepth={stack.length}
          status={status}
          checking={checking}
          onRecheck={checkStatus}
          onClose={close}
          onBack={popWord}
          onPickWord={pushWord}
        />
      )}
    </AIWordContext.Provider>
  )
}

export function useAIWord(): AIWordContextValue {
  const value = useContext(AIWordContext)
  if (!value) throw new Error('useAIWord 必须在 AIWordProvider 内使用')
  return value
}
