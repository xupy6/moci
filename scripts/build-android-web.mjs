// Build the bundled web UI for the Capacitor Android shell.
// The native app talks to the local AI proxy (default 127.0.0.1:8787);
// set MOCI_NATIVE_API_BASE to point at a deployed backend before building.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
const apiBase = (process.env.MOCI_NATIVE_API_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '')
const env = { ...process.env, VITE_API_BASE_URL: apiBase }

function run(cmd, args) {
  const result = spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(process.execPath, ['scripts/sync-legal.mjs'])
run(npx, ['tsc', '--noEmit'])
run(npx, ['vite', 'build', '--outDir', 'dist-native', '--emptyOutDir'])
console.log(`[moci] Android web assets ready (API base: ${apiBase})`)
