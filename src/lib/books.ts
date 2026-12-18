import type { BookData, BookId, BooksManifest, WordEntry } from './types'

const BASE = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`

function dataUrl(filename: string): string {
  return `${BASE}data/${filename}`
}

let manifestPromise: Promise<BooksManifest> | null = null
const bookPromises = new Map<BookId, Promise<BookData>>()
const bookCache = new Map<BookId, BookData>()
const wordMaps = new Map<BookId, Map<string, WordEntry>>()

export function clearLoadErrors(): void {
  manifestPromise = null
  bookPromises.clear()
}

export function loadManifest(): Promise<BooksManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch(dataUrl('books.json'), { cache: 'no-cache' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`词库清单请求失败（${response.status}）`)
        const data = (await response.json()) as BooksManifest
        if (!data || !Array.isArray(data.books) || data.books.length === 0) {
          throw new Error('词库清单格式不正确')
        }
        return data
      })
      .catch((error: unknown) => {
        manifestPromise = null
        throw error
      })
  }
  return manifestPromise
}

export function loadBook(bookId: BookId): Promise<BookData> {
  const cached = bookCache.get(bookId)
  if (cached) return Promise.resolve(cached)
  let pending = bookPromises.get(bookId)
  if (!pending) {
    pending = fetch(dataUrl(`${bookId}.json`), { cache: 'no-cache' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`词书加载失败（${response.status}）`)
        const data = (await response.json()) as BookData
        if (!data || !Array.isArray(data.words)) throw new Error('词书数据格式不正确')
        bookCache.set(bookId, data)
        wordMaps.set(
          bookId,
          new Map(data.words.map((word) => [word.w.trim().toLowerCase(), word])),
        )
        return data
      })
      .catch((error: unknown) => {
        bookPromises.delete(bookId)
        throw error
      })
    bookPromises.set(bookId, pending)
  }
  return pending
}

export function preloadBook(bookId: BookId): void {
  void loadBook(bookId).catch(() => {
    // Home can still render; study/word list pages surface load errors.
  })
}

export function getCachedBook(bookId: BookId): BookData | undefined {
  return bookCache.get(bookId)
}

export function getCachedWord(bookId: BookId, word: string): WordEntry | undefined {
  return wordMaps.get(bookId)?.get(word.trim().toLowerCase())
}

/** Used by clickable words in AI answers: prefer the current book, then any loaded book. */
export function lookupCachedWord(
  word: string,
  preferredBookId?: BookId,
): { entry: WordEntry; bookId: BookId } | undefined {
  const needle = word.trim().toLowerCase()
  if (!needle) return undefined
  if (preferredBookId) {
    const entry = wordMaps.get(preferredBookId)?.get(needle)
    if (entry) return { entry, bookId: preferredBookId }
  }
  for (const [bookId, map] of wordMaps) {
    const entry = map.get(needle)
    if (entry) return { entry, bookId }
  }
  return undefined
}
