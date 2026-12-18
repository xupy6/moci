import { useCallback, useEffect, useState } from 'react'
import { getCachedBook, loadBook } from '../lib/books'
import type { BookData, BookId } from '../lib/types'

interface BookDataState {
  data: BookData | undefined
  loading: boolean
  error: string | null
  retry: () => void
}

/** Loads (and caches) one book's words. Safe to call from list/study pages. */
export function useBookData(bookId: BookId | undefined): BookDataState {
  const [data, setData] = useState<BookData | undefined>(() => (bookId ? getCachedBook(bookId) : undefined))
  const [loading, setLoading] = useState(() => Boolean(bookId && !getCachedBook(bookId)))
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!bookId) {
      setData(undefined)
      setLoading(false)
      setError(null)
      return
    }
    const cached = getCachedBook(bookId)
    if (cached) {
      setData(cached)
      setLoading(false)
      setError(null)
      return
    }
    let alive = true
    setLoading(true)
    setError(null)
    loadBook(bookId)
      .then((book) => {
        if (!alive) return
        setData(book)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setError(err instanceof Error ? err.message : '词书加载失败')
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [bookId, attempt])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  return {
    data: data?.id === bookId ? data : undefined,
    loading,
    error,
    retry,
  }
}
