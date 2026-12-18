import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

const children = []
let closing = false

function run(script) {
  const child = spawn(npm, ['run', script], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  })
  children.push(child)
  child.on('exit', (code) => {
    if (closing) return
    if (code && code !== 0) {
      closing = true
      for (const other of children) {
        if (other !== child && !other.killed) other.kill('SIGTERM')
      }
      process.exitCode = code
    }
  })
  return child
}

function stop() {
  if (closing) return
  closing = true
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM')
  }
  setTimeout(() => process.exit(0), 400).unref()
}

process.on('SIGINT', stop)
process.on('SIGTERM', stop)

run('dev:server')
run('dev:web')
