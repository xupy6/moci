import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { createApp } from './app.mjs'
import { readAIConfig } from './ai.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

// Server-side only. Keys never reach the browser: the client talks to /api/ai/*.
dotenv.config({ path: path.join(ROOT, '.env') })
dotenv.config({ path: path.join(ROOT, '.env.local'), override: true })

const aiConfig = readAIConfig()
const port = Number(process.env.PORT) || 8787
const host = process.env.HOST || '127.0.0.1'
const app = createApp({ aiConfig })

const server = app.listen(port, host, () => {
  console.log(`[moci] 墨词已启动: http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`)
  if (aiConfig.configured) {
    console.log(`[moci] AI: ${aiConfig.provider} / ${aiConfig.model}（API Key 仅保存在服务端）`)
  } else {
    console.log('[moci] AI: 未配置 AI_API_KEY，当前为离线词典模式；在 .env 中配置后重启即可启用。')
  }
})

server.on('error', (error) => {
  if (error?.code === 'EADDRINUSE') {
    console.error(`[moci] 端口 ${port} 已被占用，请换一个 PORT 或关闭占用进程。`)
  } else {
    console.error('[moci] 启动失败:', error?.message || error)
  }
  process.exitCode = 1
})

function shutdown() {
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1500).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
