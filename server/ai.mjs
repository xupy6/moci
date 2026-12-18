const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1'
const DEFAULT_MODEL = 'deepseek-chat'

export class AIUpstreamError extends Error {
  constructor(message, { status = 502, code = 'upstream_error' } = {}) {
    super(message)
    this.name = 'AIUpstreamError'
    this.status = status
    this.code = code
  }
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '')
}

function providerNameFromUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (host.includes('deepseek')) return 'DeepSeek'
    if (host.includes('openai')) return 'OpenAI'
    if (host.includes('anthropic')) return 'Anthropic'
    if (host.includes('openrouter')) return 'OpenRouter'
    if (host.includes('siliconflow')) return 'SiliconFlow'
    if (host.includes('dashscope')) return 'DashScope'
    if (host.includes('moonshot')) return 'Moonshot'
    if (host.includes('zhipu')) return 'Zhipu'
    return host
  } catch {
    return 'OpenAI-compatible'
  }
}

export function readAIConfig(env = process.env) {
  const apiKey = (env.AI_API_KEY || '').trim()
  const baseUrl = trimTrailingSlash((env.AI_BASE_URL || DEFAULT_BASE_URL).trim())
  const model = (env.AI_MODEL || DEFAULT_MODEL).trim()
  const maxTokens = Math.min(2000, Math.max(200, Number(env.AI_MAX_TOKENS) || 900))
  const temperatureRaw = Number(env.AI_TEMPERATURE)
  const temperature = Number.isFinite(temperatureRaw) ? Math.min(1.2, Math.max(0, temperatureRaw)) : 0.45
  const timeoutMs = Math.min(120000, Math.max(5000, Number(env.AI_TIMEOUT_MS) || 45000))
  const provider = (env.AI_PROVIDER || providerNameFromUrl(baseUrl)).trim()

  return {
    configured: Boolean(apiKey),
    apiKey,
    baseUrl,
    model,
    provider,
    maxTokens,
    temperature,
    timeoutMs,
  }
}

/** Safe to send to the browser: never includes the key or upstream URL. */
export function publicAIConfig(config) {
  return {
    configured: Boolean(config.configured),
    provider: config.provider,
    model: config.model,
    mode: 'server-proxy',
  }
}

function upstreamUrl(baseUrl) {
  if (/\/chat\/completions$/.test(baseUrl)) return baseUrl
  return `${baseUrl}/chat/completions`
}

function friendlyUpstreamError(status) {
  if (status === 401 || status === 403) {
    return {
      message: 'AI 服务鉴权失败，请检查服务端的 AI_API_KEY 与 AI_BASE_URL。',
      code: 'ai_auth_failed',
    }
  }
  if (status === 402) {
    return { message: 'AI 服务账户余额不足，请检查服务商账户。', code: 'ai_quota' }
  }
  if (status === 404) {
    return {
      message: 'AI 服务地址或模型名不正确，请检查 AI_BASE_URL / AI_MODEL。',
      code: 'ai_not_found',
    }
  }
  if (status === 429) {
    return { message: 'AI 服务有点忙，请稍等几秒再问一次。', code: 'ai_rate_limited' }
  }
  if (status === 400 || status === 422) {
    return { message: 'AI 请求参数有误，请稍后重试或联系维护者。', code: 'ai_bad_request' }
  }
  return { message: 'AI 服务暂时不可用，请稍后再试。', code: 'ai_upstream_error' }
}

function extractDelta(payload) {
  if (!payload || typeof payload !== 'object') return ''
  const choice = Array.isArray(payload.choices) ? payload.choices[0] : null
  if (!choice) return ''
  if (typeof choice.delta?.content === 'string') return choice.delta.content
  if (typeof choice.message?.content === 'string') return choice.message.content
  if (typeof choice.text === 'string') return choice.text
  return ''
}

/**
 * Streams plain text deltas from an OpenAI-compatible chat completions API.
 * @param {ReturnType<typeof readAIConfig>} config
 * @param {{role: string, content: string}[]} messages
 * @param {{signal?: AbortSignal}} [options]
 */
export async function* streamChatCompletion(config, messages, options = {}) {
  if (!config.configured) {
    throw new AIUpstreamError('AI 尚未启用：服务端没有配置 AI_API_KEY。', {
      status: 503,
      code: 'ai_not_configured',
    })
  }

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) controller.abort()
    else options.signal.addEventListener('abort', onAbort, { once: true })
  }
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, config.timeoutMs)

  let response
  try {
    response = await fetch(upstreamUrl(config.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        stream: true,
        temperature: config.temperature,
        max_tokens: config.maxTokens,
      }),
      signal: controller.signal,
    })
  } catch (error) {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
    if (controller.signal.aborted && !options.signal?.aborted) {
      throw new AIUpstreamError('AI 思考超时了，请稍后再试。', { status: 504, code: 'ai_timeout' })
    }
    if (options.signal?.aborted) throw error
    throw new AIUpstreamError('连不上 AI 服务，请检查服务器网络。', {
      status: 502,
      code: 'ai_unreachable',
    })
  }

  try {
    if (!response.ok) {
      let detail = ''
      try {
        detail = await response.text()
      } catch {
        // ignore
      }
      // Log only status + a bounded snippet; never log the key.
      console.error(
        `[moci:ai] upstream ${response.status}: ${detail.replace(/\s+/g, ' ').slice(0, 240)}`,
      )
      const friendly = friendlyUpstreamError(response.status)
      throw new AIUpstreamError(friendly.message, {
        status: response.status === 429 ? 429 : 502,
        code: friendly.code,
      })
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase()
    if (!contentType.includes('text/event-stream')) {
      // Some gateways ignore stream:true and return one JSON body.
      const text = await response.text()
      let payload
      try {
        payload = JSON.parse(text)
      } catch {
        throw new AIUpstreamError('AI 返回了无法识别的内容。', { code: 'ai_bad_payload' })
      }
      if (payload?.error) {
        throw new AIUpstreamError('AI 服务返回了错误，请稍后再试。', { code: 'ai_upstream_error' })
      }
      const delta = extractDelta(payload)
      if (delta) yield delta
      return
    }

    if (!response.body) {
      throw new AIUpstreamError('AI 服务没有返回内容。', { code: 'ai_empty' })
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let finished = false

    try {
      while (!finished) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let boundary = buffer.search(/\r?\n\r?\n/)
        while (boundary !== -1) {
          const block = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, '')
          const dataLines = block
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
          if (dataLines.length === 0) {
            boundary = buffer.search(/\r?\n\r?\n/)
            continue
          }
          const raw = dataLines.join('\n').trim()
          if (raw === '[DONE]') {
            finished = true
            break
          }
          let payload
          try {
            payload = JSON.parse(raw)
          } catch {
            boundary = buffer.search(/\r?\n\r?\n/)
            continue
          }
          if (payload?.error) {
            throw new AIUpstreamError('AI 服务返回了错误，请稍后再试。', {
              code: 'ai_upstream_error',
            })
          }
          const delta = extractDelta(payload)
          if (delta) yield delta
          boundary = buffer.search(/\r?\n\r?\n/)
        }
      }
      if (!finished) {
        buffer += decoder.decode()
        const tail = buffer.trim()
        if (tail) {
          for (const line of tail.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue
            const raw = line.slice(5).trim()
            if (!raw || raw === '[DONE]') continue
            try {
              const payload = JSON.parse(raw)
              const delta = extractDelta(payload)
              if (delta) yield delta
            } catch {
              // Ignore a truncated final fragment.
            }
          }
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined)
    }
  } catch (error) {
    if (error instanceof AIUpstreamError) throw error
    if (options.signal?.aborted) throw error
    if (timedOut) {
      throw new AIUpstreamError('AI 思考超时了，请稍后再试。', { status: 504, code: 'ai_timeout' })
    }
    throw new AIUpstreamError('AI 回答中断了，请稍后重试。', { status: 502, code: 'ai_stream_error' })
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
  }
}
