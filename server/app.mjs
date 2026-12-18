import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import compression from 'compression'
import {
  AIUpstreamError,
  publicAIConfig,
  readAIConfig,
  streamChatCompletion,
} from './ai.mjs'
import {
  ACTIONS,
  MAX_QUESTION_LENGTH,
  buildChatMessages,
  cleanText,
  normalizeWord,
} from './prompt.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const VERSION = '0.1.0'

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  next()
}

function validateAIRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: '请求格式不正确。', code: 'bad_request' }
  }
  const word = normalizeWord(body.word)
  if (!word) {
    return { error: '请提供一个有效的英文单词。', code: 'bad_word' }
  }
  const action = typeof body.action === 'string' ? body.action : 'explain'
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) {
    return { error: '不支持的讲解方式。', code: 'bad_action' }
  }
  const question = cleanText(body.question, MAX_QUESTION_LENGTH + 1)
  if (action === 'ask' && !question) {
    return { error: '想问什么呢？写下来再发送。', code: 'missing_question' }
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    return { error: `问题请控制在 ${MAX_QUESTION_LENGTH} 个字以内。`, code: 'question_too_long' }
  }
  return { word, action, question }
}

/**
 * @param {object} [options]
 * @param {ReturnType<typeof readAIConfig>} [options.aiConfig]
 * @param {string} [options.distDir]
 * @param {number} [options.rateLimitPerMin]
 * @param {boolean} [options.trustProxy]
 */
export function createApp(options = {}) {
  const aiConfig = options.aiConfig ?? readAIConfig()
  const distDir = options.distDir ?? path.join(ROOT, 'dist')
  const rateLimitPerMin = Math.max(
    1,
    Number(options.rateLimitPerMin ?? process.env.AI_RATE_LIMIT_PER_MIN) || 30,
  )

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', options.trustProxy ?? process.env.TRUST_PROXY === '1')
  app.use(securityHeaders)

  // The installed Android app loads bundled assets from Capacitor's local origin
  // and calls the API on 127.0.0.1; allow only known local/webview origins by default.
  const corsOrigins = new Set(
    (options.corsOrigins ?? process.env.CORS_ORIGIN ?? 'http://localhost,https://localhost,capacitor://localhost,http://127.0.0.1:8787')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  app.use((req, res, next) => {
    const origin = req.headers.origin
    if (origin && corsOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Max-Age', '600')
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    next()
  })

  /** @type {Map<string, number[]>} */
  const rateBuckets = new Map()
  function takeRateToken(ip) {
    const now = Date.now()
    const cutoff = now - 60_000
    let stamps = (rateBuckets.get(ip) ?? []).filter((stamp) => stamp > cutoff)
    if (stamps.length >= rateLimitPerMin) {
      rateBuckets.set(ip, stamps)
      return { ok: false, retryAfter: Math.max(1, Math.ceil((stamps[0] + 60_000 - now) / 1000)) }
    }
    stamps.push(now)
    rateBuckets.set(ip, stamps)
    if (rateBuckets.size > 2000) {
      for (const [key, value] of rateBuckets) {
        if (!value.some((stamp) => stamp > cutoff)) rateBuckets.delete(key)
      }
    }
    return { ok: true }
  }

  app.use('/api', express.json({ limit: '32kb' }))

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      name: 'moci',
      version: VERSION,
      aiConfigured: Boolean(aiConfig.configured),
      time: new Date().toISOString(),
    })
  })

  app.get('/api/ai/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json(publicAIConfig(aiConfig))
  })

  app.post('/api/ai/word', async (req, res) => {
    const startedAt = Date.now()
    const checked = validateAIRequest(req.body)
    if (checked.error) {
      res.status(400).json({ error: checked.error, code: checked.code })
      return
    }

    if (!aiConfig.configured) {
      res.status(503).json({
        error: 'AI 尚未启用：在服务端 .env 配置 AI_API_KEY 后，就能获得 AI 讲解。当前仍可查看词典释义。',
        code: 'ai_not_configured',
      })
      return
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown'
    const limit = takeRateToken(ip)
    if (!limit.ok) {
      res.setHeader('Retry-After', String(limit.retryAfter))
      res.status(429).json({
        error: `问得有点快，${limit.retryAfter} 秒后再继续。`,
        code: 'rate_limited',
      })
      return
    }

    const { word, action, question } = checked
    let messages
    try {
      messages = buildChatMessages({
        word,
        action,
        question,
        bookId: req.body.bookId,
        bookName: req.body.bookName,
        definition: req.body.definition,
        context: req.body.context,
      })
    } catch {
      res.status(400).json({ error: '请提供一个有效的英文单词。', code: 'bad_word' })
      return
    }

    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    if (typeof res.flushHeaders === 'function') res.flushHeaders()

    const abortController = new AbortController()
    let clientClosed = false
    const closeStream = () => {
      if (res.writableEnded) return
      clientClosed = true
      abortController.abort()
    }
    req.on('aborted', closeStream)
    res.on('close', closeStream)

    const send = (event, payload) => {
      if (clientClosed || res.writableEnded) return
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
    }

    send('meta', {
      provider: aiConfig.provider,
      model: aiConfig.model,
      action,
    })

    try {
      for await (const delta of streamChatCompletion(aiConfig, messages, {
        signal: abortController.signal,
      })) {
        if (clientClosed || res.writableEnded) break
        if (delta) send('delta', { text: delta })
      }
      if (!clientClosed && !res.writableEnded) {
        send('done', {})
        res.end()
      }
      console.log(
        `[moci:ai] ${action} ${aiConfig.provider}/${aiConfig.model} ${clientClosed ? 'aborted' : 'ok'} ${Date.now() - startedAt}ms`,
      )
    } catch (error) {
      if (clientClosed || res.writableEnded) return
      let message = 'AI 回答中断了，请稍后重试。'
      let code = 'ai_error'
      if (error instanceof AIUpstreamError) {
        message = error.message
        code = error.code
      }
      console.error(
        `[moci:ai] failed ${action} ${code} after ${Date.now() - startedAt}ms: ${String(error?.message || error).slice(0, 200)}`,
      )
      send('error', { message, code })
      res.end()
    }
  })

  app.use('/api', (req, res) => {
    res.status(404).json({ error: '接口不存在。', code: 'not_found' })
  })

  // Client-side validation errors from express.json land here only if no route handled them.
  app.use((error, req, res, next) => {
    if (!req.path.startsWith('/api')) return next(error)
    if (error?.type === 'entity.too.large') {
      res.status(413).json({ error: '请求内容太大了。', code: 'payload_too_large' })
      return
    }
    if (error?.type === 'entity.parse.failed') {
      res.status(400).json({ error: '请求不是有效的 JSON。', code: 'bad_json' })
      return
    }
    res.status(500).json({ error: '服务器开小差了，请稍后再试。', code: 'server_error' })
  })

  // API responses are finished above, so compression never buffers SSE.
  app.use(compression())

  if (fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache')
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
          }
        },
      }),
    )

    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      if (path.extname(req.path)) {
        res.status(404).type('text/plain').send('Not found')
        return
      }
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(path.join(distDir, 'index.html'))
    })
  } else {
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next()
      res
        .status(503)
        .type('text/plain; charset=utf-8')
        .send('墨词前端尚未构建。请先在项目根目录运行 npm run build，再执行 npm start。')
    })
  }

  return app
}
