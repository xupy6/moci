import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react'
import { ChevronLeft, RefreshCw, Send, Sparkles, Square, Volume2, X } from 'lucide-react'
import { AIRequestError, streamAIWord } from '../../lib/api'
import type { AIAction, AIStatus, AIWordRequest } from '../../lib/types'
import { speakWord, stopSpeaking } from '../study/speech'
import { AiMarkdown } from './ai-markdown'
import type { PickWord } from './ai-markdown'
import { AI_CHIPS } from './ai-utils'
import type { AIStackEntry } from './ai-types'
import './ai.css'

interface SheetMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  action?: AIAction
  question?: string
  pending?: boolean
  stopped?: boolean
  errorMessage?: string
}

interface LastRequest {
  action: AIAction
  question?: string
}

interface CachedConversation {
  messages: SheetMessage[]
  chip: AIAction | null
  draft: string
  lastRequest: LastRequest | null
}

/** A request that was cut off when the reader jumped to another word. */
function finalizeMessages(list: SheetMessage[]): SheetMessage[] {
  return list.map((message) =>
    message.role === 'assistant' && message.pending
      ? { ...message, pending: false, stopped: true }
      : message,
  )
}

interface LaunchOptions {
  action: AIAction
  question?: string
  userText?: string
  clear?: boolean
  selectedChip: AIAction | null
}

export interface AIWordSheetProps {
  entry: AIStackEntry
  stackDepth: number
  status: AIStatus | null
  checking: boolean
  onRecheck: () => void | Promise<void>
  onClose: () => void
  onBack: () => void
  onPickWord: (word: string) => void
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * The global AI assistant sheet. It stays honest in both modes:
 *  - server configured + reachable  → streaming chat
 *  - server configured off / down   → local dictionary + a short status, no fake request
 */
export function AIWordSheet({
  entry,
  stackDepth,
  status,
  checking,
  onRecheck,
  onClose,
  onBack,
  onPickWord,
}: AIWordSheetProps) {
  const [messages, setMessages] = useState<SheetMessage[]>([])
  const [chip, setChip] = useState<AIAction | null>('explain')
  const [draft, setDraft] = useState('')
  const [streaming, setStreaming] = useState(false)

  const panelRef = useRef<HTMLElement>(null)
  const threadRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const streamIdRef = useRef(0)
  const stopRequestedRef = useRef(false)
  const messageSeqRef = useRef(0)
  const lastRequestRef = useRef<LastRequest | null>(null)
  const autoSentRef = useRef<string | null>(null)
  const lastTargetRef = useRef<string | null>(null)
  const cacheRef = useRef<Map<string, CachedConversation>>(new Map())
  const stickRef = useRef(true)
  const unmountTimerRef = useRef<number | null>(null)

  const baseId = useId()
  const titleId = `${baseId}-title`
  const hintId = `${baseId}-hint`

  const checkingView = checking || status === null
  const reachable = status?.reachable === true
  const ready = Boolean(!checking && status?.configured && reachable)
  const unreachable = Boolean(status && status.reachable !== true)
  const statusKind: 'checking' | 'connected' | 'unreachable' | 'offline' = checkingView
    ? 'checking'
    : ready
      ? 'connected'
      : unreachable
        ? 'unreachable'
        : 'offline'
  const statusText =
    statusKind === 'checking'
      ? '检测中…'
      : statusKind === 'connected'
        ? 'AI 在线'
        : statusKind === 'unreachable'
          ? '未连接'
          : '离线词典'
  const statusTitle =
    statusKind === 'connected' && status
      ? `${status.provider}${status.model ? ` / ${status.model}` : ''}`
      : statusKind === 'unreachable'
        ? '无法连接 AI 服务'
        : statusKind === 'offline'
          ? '服务端未配置 AI'
          : undefined

  let lastAssistant: SheetMessage | undefined
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'assistant') {
      lastAssistant = messages[index]
      break
    }
  }
  const liveText = checkingView
    ? '正在检测 AI 服务'
    : !ready
      ? unreachable
        ? 'AI 服务未连接'
        : '离线词典'
      : streaming
        ? 'AI 正在回答'
        : lastAssistant?.errorMessage
          ? '回答失败，可以重试'
          : lastAssistant?.stopped
            ? '已停止生成'
            : lastAssistant
              ? '回答完成'
              : ''

  const killActive = useCallback(() => {
    streamIdRef.current += 1
    const controller = controllerRef.current
    controllerRef.current = null
    controller?.abort()
  }, [])

  const handleClose = useCallback(() => {
    killActive()
    stopSpeaking()
    onClose()
  }, [killActive, onClose])

  const handleBack = useCallback(() => {
    stopSpeaking()
    onBack()
  }, [onBack])

  const handlePickWord = useCallback<PickWord>(
    (raw) => {
      const word = raw.trim()
      if (!word || word.toLowerCase() === entry.word.toLowerCase()) return
      // The target-change effect aborts any in-flight answer, so an ignored
      // click (same canonical word) never leaves a pending request behind.
      onPickWord(word)
    },
    [entry.word, onPickWord],
  )

  const launch = useCallback(
    (options: LaunchOptions) => {
      if (!ready) return
      const { action, question, userText, clear = false, selectedChip } = options
      if (action === 'ask' && !question) return
      killActive()
      stopRequestedRef.current = false
      const myId = ++streamIdRef.current
      const controller = new AbortController()
      controllerRef.current = controller
      const assistantId = `a-${++messageSeqRef.current}`
      const userMessage: SheetMessage | null =
        action === 'ask' && userText
          ? { id: `u-${++messageSeqRef.current}`, role: 'user', content: userText }
          : null
      const assistantMessage: SheetMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        action,
        question: action === 'ask' ? question : undefined,
        pending: true,
      }
      setStreaming(true)
      setChip(selectedChip)
      lastRequestRef.current = { action, question: action === 'ask' ? question : undefined }
      setMessages((previous) => {
        const base = clear ? [] : previous
        return userMessage ? [...base, userMessage, assistantMessage] : [...base, assistantMessage]
      })
      stickRef.current = true

      const request: AIWordRequest = {
        word: entry.word,
        action,
        question: action === 'ask' ? question : undefined,
        bookId: entry.bookId,
        bookName: entry.bookName,
        definition: entry.trans.length > 0 ? entry.trans : undefined,
      }

      void (async () => {
        try {
          await streamAIWord(
            request,
            {
              onDelta: (text) => {
                if (streamIdRef.current !== myId) return
                setMessages((previous) =>
                  previous.map((message) =>
                    message.id === assistantId
                      ? { ...message, content: message.content + text }
                      : message,
                  ),
                )
              },
            },
            controller.signal,
          )
          if (streamIdRef.current !== myId) return
          setMessages((previous) =>
            previous.map((message) => {
              if (message.id !== assistantId) return message
              if (!message.content.trim()) {
                return { ...message, pending: false, errorMessage: '没有收到回答，重试一次。' }
              }
              return { ...message, pending: false }
            }),
          )
        } catch (error) {
          if (streamIdRef.current !== myId) return
          const aborted = controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')
          if (aborted) {
            if (stopRequestedRef.current) {
              setMessages((previous) =>
                previous.map((message) =>
                  message.id === assistantId ? { ...message, pending: false, stopped: true } : message,
                ),
              )
            }
            return
          }
          const text = error instanceof AIRequestError ? error.message : '回答中断了，重试一次。'
          setMessages((previous) =>
            previous.map((message) =>
              message.id === assistantId ? { ...message, pending: false, errorMessage: text } : message,
            ),
          )
        } finally {
          if (streamIdRef.current === myId) {
            controllerRef.current = null
            setStreaming(false)
          }
        }
      })()
    },
    [entry, killActive, ready],
  )

  const handleAction = useCallback(
    (action: AIAction) => {
      if (action === 'ask') return
      launch({ action, selectedChip: action, clear: true })
    },
    [launch],
  )

  const handleSend = useCallback(() => {
    if (!ready || streaming) return
    const question = draft.trim()
    if (!question) return
    setDraft('')
    launch({ action: 'ask', question, userText: question, selectedChip: null })
  }, [draft, launch, ready, streaming])

  const handleInputKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key !== 'Enter' || event.shiftKey) return
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      event.preventDefault()
      if (streaming) return
      handleSend()
    },
    [handleSend, streaming],
  )

  const handleStop = useCallback(() => {
    stopRequestedRef.current = true
    controllerRef.current?.abort()
  }, [])

  const retryLast = useCallback(() => {
    const last = lastRequestRef.current
    if (!last || !ready) return
    if (last.action === 'ask') {
      if (!last.question) return
      setMessages((previous) => {
        let end = previous.length
        while (end > 0 && previous[end - 1].role === 'assistant') end -= 1
        return previous.slice(0, end)
      })
      launch({ action: 'ask', question: last.question, selectedChip: null })
    } else {
      launch({ action: last.action, selectedChip: last.action, clear: true })
    }
  }, [launch, ready])

  const handleScroll = useCallback(() => {
    const el = threadRef.current
    if (!el) return
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 56
  }, [])

  const handleBackdrop = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) handleClose()
  }

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') return
    const panel = panelRef.current
    if (!panel) return
    const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (node) => node.getClientRects().length > 0,
    )
    if (nodes.length === 0) {
      event.preventDefault()
      panel.focus()
      return
    }
    const first = nodes[0]
    const last = nodes[nodes.length - 1]
    const active = document.activeElement
    if (event.shiftKey) {
      if (active === first || active === panel || !panel.contains(active)) {
        event.preventDefault()
        last.focus()
      }
    } else if (active === last || !panel.contains(active)) {
      event.preventDefault()
      first.focus()
    }
  }

  // Lock the page behind the sheet and restore whatever was there before.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  // Abort on real unmount, but survive StrictMode's simulated unmount/remount.
  useEffect(() => {
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current)
      unmountTimerRef.current = null
    }
    return () => {
      unmountTimerRef.current = window.setTimeout(() => {
        unmountTimerRef.current = null
        killActive()
        stopSpeaking()
      }, 0)
    }
  }, [killActive])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      handleClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [handleClose])

  // New word: keep the old word's conversation in a small per-stack cache.
  // Going back restores it without sending another explain request.
  useEffect(() => {
    if (lastTargetRef.current === entry.id) return
    const previousId = lastTargetRef.current
    if (previousId) {
      cacheRef.current.set(previousId, {
        messages: finalizeMessages(messages),
        chip,
        draft,
        lastRequest: lastRequestRef.current,
      })
    }
    lastTargetRef.current = entry.id
    killActive()
    stopSpeaking()
    stopRequestedRef.current = false
    lastRequestRef.current = null
    setStreaming(false)
    stickRef.current = true

    const cached = cacheRef.current.get(entry.id)
    if (cached) {
      // Returning to a word that was already asked about: show the old thread,
      // never re-request automatically.
      const restored = finalizeMessages(cached.messages)
      autoSentRef.current = entry.id
      lastRequestRef.current = cached.lastRequest ?? null
      setMessages(restored)
      setChip(cached.chip)
      setDraft(cached.draft)
      window.requestAnimationFrame(() => {
        const el = threadRef.current
        if (el) el.scrollTop = restored.length > 0 ? el.scrollHeight : 0
      })
    } else {
      autoSentRef.current = null
      setMessages([])
      setChip('explain')
      setDraft('')
      window.requestAnimationFrame(() => {
        const el = threadRef.current
        if (el) el.scrollTop = 0
      })
    }

    const panel = panelRef.current
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
  }, [entry.id, killActive])

  // Auto explain once per word when the assistant is actually available.
  useEffect(() => {
    if (!ready || entry.autoAsk === false) return
    if (autoSentRef.current === entry.id) return
    autoSentRef.current = entry.id
    launch({ action: 'explain', selectedChip: 'explain', clear: true })
  }, [ready, entry.id, entry.autoAsk, launch])

  // Follow the stream, unless the reader has scrolled up.
  useEffect(() => {
    if (!stickRef.current || messages.length === 0) return
    const el = threadRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  // Grow the composer with the draft, up to a few lines.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`
  }, [draft])

  return (
    <div className="ai-overlay" data-testid="ai-backdrop" onMouseDown={handleBackdrop}>
      <section
        className="ai-sheet"
        data-testid="ai-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        ref={panelRef}
        onKeyDown={handlePanelKeyDown}
      >
        <div className="ai-grabber" aria-hidden="true" />

        <header className="ai-head">
          <div className="ai-head-top">
            <div className="ai-brand">
              <Sparkles aria-hidden="true" />
              <h2 className="ai-title" id={titleId}>
                AI 助教
              </h2>
            </div>
            <div className="ai-head-actions">
              {stackDepth > 1 && (
                <button
                  type="button"
                  className="ai-icon-btn"
                  data-testid="ai-back"
                  aria-label="返回上一个词"
                  onClick={handleBack}
                >
                  <ChevronLeft aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="ai-icon-btn"
                data-testid="ai-close"
                aria-label="关闭 AI 助教"
                onClick={handleClose}
              >
                <X aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="ai-status-row">
            <span
              className={`ai-status ai-status--${statusKind}`}
              data-testid="ai-status"
              data-status={statusKind}
              title={statusTitle}
              aria-label={statusTitle ? `${statusText} · ${statusTitle}` : statusText}
            >
              <span className="ai-status-dot" aria-hidden="true" />
              {statusText}
            </span>
            {!ready && !checkingView && (
              <button
                type="button"
                className="ai-recheck"
                data-testid="ai-recheck"
                onClick={() => void onRecheck()}
                disabled={checking}
              >
                <RefreshCw aria-hidden="true" />
                重新检测
              </button>
            )}
          </div>

          <div className="ai-word-row">
            <h3 className="ai-headword" data-testid="ai-word" lang="en">
              {entry.word}
            </h3>
            <button
              type="button"
              className="ai-icon-btn ai-speak"
              aria-label={`朗读 ${entry.word}`}
              onClick={() => speakWord(entry.word, entry.us ? 'us' : 'uk')}
            >
              <Volume2 aria-hidden="true" />
            </button>
          </div>

          {(entry.uk || entry.us) && (
            <p className="ai-phonetics">
              {entry.uk && (
                <span>
                  <span className="ai-phon">UK</span> /{entry.uk}/
                </span>
              )}
              {entry.us && (
                <span>
                  <span className="ai-phon">US</span> /{entry.us}/
                </span>
              )}
            </p>
          )}

          <p
            className={`ai-def${entry.trans.length === 0 ? ' ai-def--empty' : ''}`}
            data-testid="ai-local-def"
          >
            {entry.trans.length > 0 ? entry.trans.join('；') : '本地词库未收录'}
          </p>
        </header>

        <div
          className="ai-thread"
          data-testid="ai-messages"
          ref={threadRef}
          onScroll={handleScroll}
          role="region"
          aria-label={`${entry.word} 的 AI 对话`}
        >
          {!ready && (
            <p
              className="ai-notice"
              data-testid={checkingView ? 'ai-checking' : 'ai-offline'}
              data-reason={statusKind}
            >
              {checkingView ? (
                <span className="spinner" aria-hidden="true" />
              ) : unreachable ? (
                '无法连接 AI 服务'
              ) : (
                '服务端未配置 AI'
              )}
            </p>
          )}

          {messages.map((message, index) => {
            const isLast = index === messages.length - 1
            if (message.role === 'user') {
              return (
                <div className="ai-msg ai-msg--user" data-testid="ai-user" key={message.id}>
                  <p className="ai-bubble">{message.content}</p>
                </div>
              )
            }
            const pending = Boolean(message.pending)
            return (
              <div className="ai-msg ai-msg--assistant" data-testid="ai-assistant" key={message.id}>
                <div
                  className={`ai-answer${pending ? ' is-pending' : ''}`}
                  data-testid={isLast ? 'ai-stream' : undefined}
                  data-streaming={pending ? 'true' : 'false'}
                  aria-busy={pending}
                >
                  {message.content ? <AiMarkdown content={message.content} onPickWord={handlePickWord} /> : null}
                  {pending && !message.content && (
                    <span className="ai-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                  {pending && message.content && (
                    <span className="ai-typing" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                  {message.stopped && <span className="ai-stopped">已停止</span>}
                  {message.errorMessage && (
                    <div className="ai-error" role="alert" data-testid="ai-error">
                      <span className="ai-error-text">{message.errorMessage}</span>
                      <button
                        type="button"
                        className="ai-retry"
                        data-testid="ai-retry"
                        onClick={retryLast}
                      >
                        重试
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {ready && (
          <footer className="ai-composer">
            <div className="ai-chips" role="group" aria-label="讲解方式">
              {AI_CHIPS.map((item) => (
                <button
                  key={item.action}
                  type="button"
                  className="ai-chip"
                  data-testid={`ai-action-${item.action}`}
                  aria-pressed={chip === item.action}
                  onClick={() => handleAction(item.action)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <form
              className="ai-input-row"
              onSubmit={(event) => {
                event.preventDefault()
                handleSend()
              }}
            >
              <textarea
                ref={inputRef}
                className="ai-input"
                data-testid="ai-ask-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleInputKeyDown}
                rows={1}
                maxLength={500}
                placeholder="问点什么…"
                aria-label="向 AI 助教提问"
                aria-describedby={hintId}
                enterKeyHint="send"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
              {streaming ? (
                <button
                  type="button"
                  className="ai-send ai-send--stop"
                  data-testid="ai-stop"
                  aria-label="停止生成"
                  title="停止生成"
                  onClick={handleStop}
                >
                  <Square aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="ai-send"
                  data-testid="ai-send"
                  aria-label="发送"
                  disabled={!draft.trim()}
                >
                  <Send aria-hidden="true" />
                </button>
              )}
            </form>
            <p className="ai-hint" id={hintId}>
              点词可继续问
            </p>
          </footer>
        )}

        <span className="sr-only" role="status" aria-live="polite">
          {liveText}
        </span>
      </section>
    </div>
  )
}
