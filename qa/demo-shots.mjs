#!/usr/bin/env node
// Produce documentation screenshots from the built app with seeded progress.
// AI content is served by qa/demo-mock-ai.mjs (hand-written sample), not a real model.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'docs', 'screenshots')
fs.mkdirSync(OUT, { recursive: true })
const require = createRequire('/root/workspace/werewolf-ai/package.json')
const { chromium } = require('playwright-core')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const book = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'kaoyan.json'), 'utf8'))
const byWord = new Map(book.words.map((w) => [w.w, w]))

function dayKey(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}
const today = dayKey(0)
const now = Date.now()
const seedSpec = [
  ['abandon', 4, 9, 7, 1, 0, null],
  ['ability', 1, 4, 2, 1, 1, -90 * 60 * 1000],
  ['academic', 3, 6, 4, 1, 0, 3 * 86400000],
  ['approach', 4, 10, 8, 1, 0, -45 * 60 * 1000],
  ['available', 2, 5, 4, 0, 1, 86400000],
  ['benefit', 3, 7, 5, 1, 0, 2 * 86400000],
]

const words = {}
for (const [w, level, seen, good, hard, again, dueOffset] of seedSpec) {
  const entry = byWord.get(w)
  if (!entry) continue
  words[`kaoyan:${w.toLowerCase()}`] = {
    w,
    bookId: 'kaoyan',
    tr: entry.tr,
    uk: entry.uk || '',
    us: entry.us || '',
    level,
    seen,
    good,
    hard,
    again,
    createdAt: now - 14 * 86400000,
    lastSeenAt: now - 20 * 60 * 1000,
    lastSeenDay: today,
    nextReviewAt: dueOffset == null ? now + 7 * 86400000 : now + dueOffset,
  }
}

const prefs = {}
for (const id of ['gaokao', 'cet4', 'cet6', 'kaoyan', 'ielts']) prefs[id] = { scope: 'selected', order: 'frequency' }
const state = {
  version: 1,
  settings: { theme: 'light', dailyGoal: 20, autoSpeak: false, selectedBookId: 'kaoyan' },
  prefs,
  words,
  days: {
    [dayKey(0)]: { studied: 6, newWords: 4, reviewWords: 2, known: 4, hard: 1, again: 1, seconds: 420 },
    [dayKey(-1)]: { studied: 18, newWords: 12, reviewWords: 6, known: 13, hard: 3, again: 2, seconds: 900 },
    [dayKey(-2)]: { studied: 12, newWords: 8, reviewWords: 4, known: 9, hard: 2, again: 1, seconds: 600 },
    [dayKey(-4)]: { studied: 16, newWords: 10, reviewWords: 6, known: 12, hard: 3, again: 1, seconds: 780 },
    [dayKey(-5)]: { studied: 9, newWords: 6, reviewWords: 3, known: 7, hard: 1, again: 1, seconds: 420 },
  },
  streak: { current: 5, longest: 7, lastActiveDay: today },
}

// --- start local mock AI and a demo server ---
const children = []
function start(cmd, args, env) {
  const child = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'ignore' })
  children.push(child)
  return child
}
const MOCK_PORT = 8899
const APP_PORT = 8791
start(process.execPath, ['qa/demo-mock-ai.mjs'], { MOCK_PORT: String(MOCK_PORT) })
start(process.execPath, ['server/index.mjs'], {
  PORT: String(APP_PORT),
  AI_API_KEY: 'sk-demo-not-a-real-key',
  AI_BASE_URL: `http://127.0.0.1:${MOCK_PORT}/v1`,
  AI_MODEL: 'demo-model',
  AI_PROVIDER: 'Moci Demo',
})

async function waitFor(url) {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // retry
    }
    await sleep(150)
  }
  throw new Error(`server not ready: ${url}`)
}
await sleep(500)
await waitFor(`http://127.0.0.1:${APP_PORT}/api/health`)

const browser = await chromium.launch({
  executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux-arm64/chrome',
  args: ['--no-sandbox'],
})

async function makeContext(mobile) {
  const ctx = await browser.newContext(
    mobile
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN', colorScheme: 'light' }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, isMobile: false, hasTouch: false, locale: 'zh-CN', colorScheme: 'light' },
  )
  await ctx.addInitScript((seed) => {
    try {
      if (!localStorage.getItem('moci:state:v1')) localStorage.setItem('moci:state:v1', JSON.stringify(seed))
    } catch {
      // ignore
    }
  }, state)
  return ctx
}

async function shot(page, name) {
  await page.evaluate(() => document.fonts?.ready)
  await page.waitForTimeout(700)
  await page.screenshot({ path: path.join(OUT, name), fullPage: false })
  console.log('shot', name)
}

const base = `http://127.0.0.1:${APP_PORT}`

// ---------------- mobile ----------------
const mobile = await makeContext(true)
const p = await mobile.newPage()
await p.goto(`${base}/`, { waitUntil: 'networkidle' })
await p.waitForSelector('[data-testid="home-study-cta"]')
await shot(p, 'home-mobile.png')

await p.goto(`${base}/library`, { waitUntil: 'networkidle' })
await p.waitForSelector('[data-testid="book-card-kaoyan"]')
await shot(p, 'library-mobile.png')

await p.goto(`${base}/library/kaoyan`, { waitUntil: 'networkidle' })
await p.waitForSelector('[data-testid="book-start"]')
await shot(p, 'book-mobile.png')

await p.goto(`${base}/library/kaoyan/words?scope=selected&order=forward`, { waitUntil: 'networkidle' })
await p.waitForSelector('[data-testid="word-row"]')
await shot(p, 'wordlist-mobile.png')

await p.locator('[data-testid="wl-search"]').fill('abandon')
await p.waitForTimeout(450)
await p.locator('[data-testid="word-row"][data-word="abandon"] [data-testid="ai-word-btn"]').click()
await p.waitForSelector('[data-testid="ai-sheet"]')
await p.waitForFunction(
  () => {
    const el = document.querySelector('[data-testid="ai-stream"]')
    return Boolean(el) && el.getAttribute('data-streaming') !== 'true' && /放弃/.test(el.innerText)
  },
  null,
  { timeout: 15000 },
)
await p.waitForTimeout(350)
await shot(p, 'ai-mobile.png')
await p.keyboard.press('Escape')
await p.waitForTimeout(350)

await p.goto(`${base}/study?book=kaoyan&scope=selected&order=frequency`, { waitUntil: 'networkidle' })
await p.waitForSelector('[data-testid="study-word"]')
await shot(p, 'study-mobile.png')
const reveal = p.locator('[data-testid="reveal"]')
if ((await reveal.count()) > 0) await reveal.first().click()
await p.waitForSelector('[data-testid="rating-good"]')
await shot(p, 'study-revealed-mobile.png')

await p.goto(`${base}/profile`, { waitUntil: 'networkidle' })
await p.waitForSelector('.profile-page')
await shot(p, 'profile-mobile.png')
await mobile.close()

// ---------------- desktop ----------------
const desktop = await makeContext(false)
const d = await desktop.newPage()
await d.goto(`${base}/`, { waitUntil: 'networkidle' })
await d.waitForSelector('[data-testid="home-study-cta"]')
await shot(d, 'home-desktop.png')

await d.goto(`${base}/library/kaoyan/words?scope=selected&order=forward`, { waitUntil: 'networkidle' })
await d.waitForSelector('[data-testid="word-row"]')
await d.locator('[data-testid="wl-search"]').fill('abandon')
await d.waitForTimeout(450)
await d.locator('[data-testid="word-row"][data-word="abandon"] [data-testid="ai-word-btn"]').click()
await d.waitForSelector('[data-testid="ai-sheet"]')
await d.waitForFunction(
  () => {
    const el = document.querySelector('[data-testid="ai-stream"]')
    return Boolean(el) && el.getAttribute('data-streaming') !== 'true' && /放弃/.test(el.innerText)
  },
  null,
  { timeout: 15000 },
)
await d.waitForTimeout(450)
await shot(d, 'ai-desktop.png')
await desktop.close()

await browser.close()
for (const child of children) {
  try {
    child.kill('SIGTERM')
  } catch {
    // ignore
  }
}
console.log('done')
