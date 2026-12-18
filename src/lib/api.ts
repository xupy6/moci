import type { AIStatus, AIWordRequest } from './types'

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/$/, '')

export class AIRequestError extends Error {
  code?: string
  status?: number

  constructor(message: string, options?: { code?: string; status?: number }) {
    super(message)
    this.name = 'AIRequestError'
    this.code = options?.code
    this.status = options?.status
  }
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`
}

const OFFLINE_STATUS: AIStatus = {
  configured: false,
  provider: 'offline',
  model: '',
  mode: 'server-proxy',
  reachable: false,
}

export async function fetchAIStatus(signal?: AbortSignal): Promise<AIStatus> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 4500)
  const abort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', abort, { once: true })
  }
  try {
    const response = await fetch(apiUrl('/api/ai/status'), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!response.ok) return OFFLINE_STATUS
    const data = (await response.json()) as Partial<AIStatus>
    return {
      configured: Boolean(data.configured),
      provider: typeof data.provider === 'string' ? data.provider : 'unknown',
      model: typeof data.model === 'string' ? data.model : '',
      mode: 'server-proxy',
      reachable: true,
    }
  } catch {
    return OFFLINE_STATUS
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

interface StreamHandlers {
  onDelta: (text: string) => void
  onDone?: () => void
}

/**
 * Reads the server's SSE stream:
 *   event: delta / data: {"text":"..."}
 *   event: done  / data: {}
 *   event: error / data: {"message":"..."}
 */
export async function streamAIWord(
  request: AIWordRequest,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response
  try {
    response = await fetch(apiUrl('/api/ai/word'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(request),
      signal,
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new AIRequestError('连不上 AI 服务，请检查网络，或稍后再试。', { code: 'network' })
  }

  if (!response.ok) {
    let message = response.status === 429 ? '问得有点快，稍等几秒再继续。' : 'AI 服务暂时不可用，请稍后再试。'
    let code: string | undefined
    try {
      const payload = (await response.json()) as { error?: string; message?: string; code?: string }
      message = payload.error || payload.message || message
      code = payload.code
    } catch {
      // keep generic message
    }
    throw new AIRequestError(message, { status: response.status, code })
  }

  if (!response.body) {
    throw new AIRequestError('这个浏览器不支持流式回答，请换用新版 Chrome / Safari。', { code: 'no-stream' })
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finished = false

  const processBlock = (block: string) => {
    if (!block.trim()) return
    let event = 'message'
    const dataLines: string[] = []
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    const raw = dataLines.join('\n')
    if (!raw) return
    if (raw === '[DONE]') {
      finished = true
      return
    }
    let payload: { text?: string; message?: string; code?: string; error?: string } = {}
    try {
      payload = JSON.parse(raw)
    } catch {
      // Some compatible gateways emit plain text data; treat it as a delta.
      if (event === 'delta') handlers.onDelta(raw)
      return
    }
    if (event === 'delta') {
      if (typeof payload.text === 'string') handlers.onDelta(payload.text)
    } else if (event === 'error') {
      throw new AIRequestError(payload.message || 'AI 回答中断了，请重试。', { code: payload.code })
    } else if (event === 'done') {
      finished = true
    }
  }

  try {
    while (!finished) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.search(/\r?\n\r?\n/)
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, '')
        processBlock(block)
        if (finished) break
        boundary = buffer.search(/\r?\n\r?\n/)
      }
    }
    if (!finished) {
      buffer += decoder.decode()
      if (buffer.trim()) processBlock(buffer)
    }
    if (finished) await reader.cancel().catch(() => undefined)
    handlers.onDone?.()
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    if ((error as Error).name === 'AbortError') throw error
    if (error instanceof AIRequestError) throw error
    throw new AIRequestError('回答中断了，点一下重试。', { code: 'stream' })
  }
}
