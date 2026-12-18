import { copyFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'public', 'legal')
mkdirSync(out, { recursive: true })
copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE.txt'))
copyFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(out, 'THIRD_PARTY_NOTICES.md'))
console.log('[moci] legal files synced to public/legal')
