#!/usr/bin/env node
// Tiny OpenAI-compatible mock used only to produce demo screenshots of the AI panel.
// It is NOT part of the app. The answer text below is hand-written sample content.
import http from 'node:http'

const PORT = Number(process.env.MOCK_PORT) || 8899

const ABANDON = `**放弃；抛弃**。语气比 give up 正式，常指被迫或彻底地放下某个计划、希望或信念。

### 常见搭配
- **abandon** a plan：放弃计划
- **abandon** hope：放弃希望

### 例句
They had to **abandon** the plan because of the storm. 因为暴风雨，他们不得不放弃这个计划。

### 记忆
a + band + on：乐队（band）散了，计划也就被放弃了。`

function contentFor(user, action) {
  const word = /目标单词：(.+)/.exec(user)?.[1]?.trim() || 'word'
  if (action === 'translate') {
    return `**${word}**\n\n- v. 放弃；抛弃\n- v. 遗弃；离弃\n\n最常用搭配：**${word}** a plan。`
  }
  if (word.toLowerCase() === 'abandon') return ABANDON
  return `**${word}**：先抓住它在例句里的意思，再记一个高频搭配。\n\n### 高频搭配\n- **${word}** 的常见用法\n\n### 例句\nThis is a sample sentence with **${word}**. 这是一句包含 ${word} 的示例。`
}

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(payload))
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }
  let raw = ''
  req.on('data', (chunk) => {
    raw += chunk
  })
  req.on('end', () => {
    if (!req.url?.endsWith('/chat/completions')) return json(res, 404, { error: 'not found' })
    let body = {}
    try {
      body = JSON.parse(raw || '{}')
    } catch {
      return json(res, 400, { error: 'bad json' })
    }
    const messages = Array.isArray(body.messages) ? body.messages : []
    const user = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n')
    const action = /（([a-z]+)）/.exec(user)?.[1] || 'explain'
    const text = contentFor(user, action)
    if (!body.stream) {
      return json(res, 200, {
        id: 'mock',
        choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      })
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    })
    const pieces = text.match(/[\s\S]{1,14}/g) || [text]
    let i = 0
    const timer = setInterval(() => {
      if (i >= pieces.length) {
        clearInterval(timer)
        res.write('data: [DONE]\n\n')
        res.end()
        return
      }
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: pieces[i] } }] })}\n\n`)
      i += 1
    }, 22)
    res.on('close', () => clearInterval(timer))
  })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[demo-mock-ai] http://127.0.0.1:${PORT}/v1`)
})
